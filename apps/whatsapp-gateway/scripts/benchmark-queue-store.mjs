import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openSessionStore, QUEUE_MAX_BYTES } from '../dist/session-store.js';

// Local storage only. No existing store, env file, service, or transport input.
const SAMPLES = 30;
const WARMUP = 3;
const BRANCHES = 20;
// Match the current gateway text payload ceiling (UTF-8 bytes, ASCII fixture).
const TEXT_BYTES = 512;
const DAY_MS = 86_400_000;
const profiles = [
  { name: 'empty', jobs: 0, archives: 0, stops: 0 },
  { name: 'illustrative', jobs: 5_100, archives: 1_000, stops: 500 },
  { name: 'higher_history', jobs: 7_000, archives: 3_000, stops: 1_500 },
  { name: 'retry_heavy', jobs: 7_000, archives: 3_000, stops: 1_500, attempts_per_record: 4 },
];

const dummyPhone = (i) => `620${String(i).padStart(9, '0')}`;
const ms = (n) => Number(n.toFixed(2));

function fixtures(profile) {
  const now = Date.now();
  const branches = Array.from({ length: BRANCHES }, () => randomUUID());
  const senders = branches.map(() => [randomUUID(), randomUUID()]);
  // Model a busier branch, but do not create any connected or paired sessions.
  const branchIndex = (i) => (i % 5 === 0 ? 0 : 1 + (i % (BRANCHES - 1)));
  const text = 'SYNTHETIC_ONLY '.padEnd(TEXT_BYTES, 'x');
  function history(i, created, branch) {
    const sender = senders[branch];
    const count = profile.attempts_per_record ?? (i % 5 === 0 ? 2 : 1);
    const attempts = Array.from({ length: count }, (_, n) => {
      const last = n === count - 1;
      const started = created + 1_000 + n * 60_000;
      return {
        id: randomUUID(), session: sender[last && count > 1 ? 1 : 0], messageId: randomUUID(),
        started, finished: started + 300, result: last ? 'submitted' : 'unknown',
        ...(last ? { receipt: 'delivered', receiptAt: started + 1_000 } : {}),
      };
    });
    return {
      id: randomUUID(), branch: branches[branch], created, expires: created + DAY_MS,
      kind: 'text', status: 'submitted', attempts,
    };
  }
  const jobs = Array.from({ length: profile.jobs }, (_, i) => {
    const branch = branchIndex(i);
    const job = history(i, now - ((i % 60) + 1) * DAY_MS, branch);
    return {
      ...job, phone: dummyPhone(i), text, nextAt: 0, activeSession: job.attempts.at(-1).session,
      activeCount: 1, visited: [...new Set(job.attempts.slice(0, -1).map(({ session }) => session))],
      eventSignature: '', eventSeen: false,
    };
  });
  const archives = Array.from({ length: profile.archives }, (_, i) => ({
    ...history(i, now - ((i % 28) + 62) * DAY_MS, branchIndex(i)),
    archivedAt: now - (i % 28) * DAY_MS, version: 1, acknowledgedVersion: 1,
  }));
  const stops = {};
  for (let i = 0; i < profile.stops; i++) {
    const branch = branches[branchIndex(i)];
    (stops[branch] ??= {})[dummyPhone(i)] = { stopped: true, pending: false };
  }
  return { jobs, archives, stops };
}

async function measure(action) {
  const times = [];
  for (let i = 0; i < SAMPLES + WARMUP; i++) {
    const before = performance.now();
    await action();
    if (i >= WARMUP) times.push(performance.now() - before);
  }
  times.sort((a, b) => a - b);
  const quantile = (p) => ms(times[Math.ceil(p * times.length) - 1]);
  return { min_ms: quantile(0.01), p50_ms: quantile(0.50), p95_ms: quantile(0.95), max_ms: quantile(1) };
}

async function run(profile) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'gw15-store-bench-')));
  const key = randomBytes(32);
  let store;
  try {
    store = await openSessionStore(root, key);
    const data = fixtures(profile);
    await store.mutateQueue((jobs, stops, archives) => {
      for (const item of data.jobs) jobs.push(item);
      for (const item of data.archives) archives.push(item);
      Object.assign(stops, data.stops);
    });
    const summary = await store.getQueueOperationsSummary();
    assert.equal(summary.live_jobs, profile.jobs);
    assert.equal(summary.archived_jobs, profile.archives);
    assert.equal(summary.pending_jobs, 0);
    const { size } = await stat(join(root, '.gateway-queue'));
    const result = {
      ...profile, file_bytes: size, limit_percent: ms(100 * size / QUEUE_MAX_BYTES),
      ops_summary: await measure(() => store.getQueueOperationsSummary()),
      // Mirrors only the two store reads used by the gateway list, without filtering or HTTP.
      paired_reads: await measure(() => Promise.all([store.getQueue(), store.getArchives()])),
      // No semantic mutation. Times read/decrypt, encode/encrypt, fsync, and replace.
      rewrite: await measure(() => store.mutateQueue(() => undefined)),
    };
    assert.deepEqual(await store.getQueueOperationsSummary(), summary);
    return result;
  } finally {
    try { await store?.close(); }
    finally { key.fill(0); await rm(root, { recursive: true, force: true }); }
  }
}

console.log(JSON.stringify({
  scope: 'store-only', node: process.version, platform: process.platform, arch: process.arch,
  available_parallelism: availableParallelism(), samples: SAMPLES, warmup: WARMUP, branches: BRANCHES, text_bytes: TEXT_BYTES,
}));
for (const profile of profiles) console.log(JSON.stringify(await run(profile)));
