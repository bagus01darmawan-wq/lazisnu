import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../dist/app.js';
import { openSessionStore } from '../dist/session-store.js';

const token = () => randomBytes(32).toString('base64url');
const auth = (value) => ({ authorization: `Bearer ${value}` });
const path = '/v1/ops/metrics';

function value(body, metric, labels = {}) {
  const matcher = `lazisnu_wa_gateway_${metric}{environment="staging"${Object.entries(labels).map(([key, v]) => `,${key}="${v}"`).join('')}} `;
  const line = body.split('\n').find((line) => line.startsWith(matcher));
  return line === undefined ? undefined : Number(line.slice(matcher.length));
}

test('private metrics use encrypted state and expose only aggregate counts or branch/slot labels', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'gw16-metrics-')));
  const key = randomBytes(32);
  let store;
  let app;
  t.after(async () => {
    try { await app?.close(); }
    finally { await store?.close(); key.fill(0); await rm(root, { recursive: true, force: true }); }
  });
  store = await openSessionStore(root, key);
  const branch = randomUUID();
  const single = randomUUID();
  const sessionIds = [];
  for (let i = 1; i <= 3; i++) {
    const id = await store.create();
    const credentials = await store.loadCredentials(id);
    Object.assign(credentials, { registered: true, me: { id: `62000000000${i}@s.whatsapp.net` }, account: {} });
    await store.saveCredentials(id, credentials);
    sessionIds.push(id);
  }
  await store.setBranchMapping(branch, { primary: sessionIds[0], backup: sessionIds[1] });
  await store.setBranchMapping(single, { primary: sessionIds[2], backup: null });
  const created = Date.now() - 30_000;
  const requestId = randomUUID();
  await store.mutateQueue((jobs) => {
    jobs.push({ id: requestId, branch, kind: 'text', text: 'never-export-this', phone: '620000000009',
      status: 'queued', created, expires: created + 60_000, nextAt: 0, activeSession: null, activeCount: 0,
      attempts: [], visited: [], eventSignature: '', eventSeen: false });
  });
  const admin = token();
  const queueToken = token();
  const connected = new Set();
  let fenced = false;
  const manager = { close: async () => {}, isFenced: () => fenced, status: (id) => connected.has(id) ? 'connected' : 'disconnected' };
  app = createApp(store, admin, manager, undefined, { isRunning: () => true }, queueToken, 'staging');
  assert.equal((await app.inject({ url: path })).statusCode, 401);
  assert.equal((await app.inject({ url: path, headers: auth(queueToken) })).statusCode, 403);
  const read = () => app.inject({ url: path, headers: auth(admin) });
  const first = await read();
  assert.equal(first.statusCode, 200);
  assert.match(first.headers['content-type'], /^text\/plain/);
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.equal(value(first.body, 'branch_both_linked_offline', { branch }), 1);
  assert.equal(value(first.body, 'branch_both_linked_offline', { branch: single }), 0);
  assert.equal(value(first.body, 'slot_linked', { branch: single, slot: 'backup' }), 0);
  assert.equal(value(first.body, 'pending_jobs'), 1);
  assert.equal(value(first.body, 'queue_running'), 1);
  assert.ok(value(first.body, 'queue_oldest_pending_seconds') >= 30);
  assert.equal(value(first.body, 'queue_file_bytes'), (await stat(join(root, '.gateway-queue'))).size);
  for (const privateValue of [admin, queueToken, ...sessionIds, requestId, '620000000009', 'never-export-this']) {
    assert.ok(!first.body.includes(privateValue));
  }
  connected.add(sessionIds[1]);
  const recovered = await read();
  assert.equal(value(recovered.body, 'branch_connected', { branch }), 1);
  assert.equal(value(recovered.body, 'branch_both_linked_offline', { branch }), 0);
  fenced = true;
  const unavailable = await read();
  assert.equal(value(unavailable.body, 'sessions_observable'), 0);
  assert.ok(!unavailable.body.includes('branch='));
});

test('metrics require opt-in, fail closed without leaking details, and omit sessions if fenced during a read', async (t) => {
  const admin = token();
  const branch = randomUUID();
  let fenced = false;
  const store = { close: async () => {}, getQueueMonitoringSnapshot: async () => ({ summary: {}, fileBytes: 0, oldestPendingAt: null }),
    listMappedLinkedSessions: async () => { fenced = true; return [{ branch, slot: 'primary', id: randomUUID() }]; } };
  const off = createApp(store, admin);
  t.after(() => off.close());
  const opts = { url: path, headers: auth(admin) };
  assert.equal((await off.inject(opts)).statusCode, 404);
  const app = createApp(store, admin, { close: async () => {}, isFenced: () => fenced }, undefined, undefined, undefined, 'staging');
  t.after(() => app.close());
  const result = await app.inject(opts);
  assert.equal(result.statusCode, 200);
  assert.equal(value(result.body, 'sessions_observable'), 0);
  assert.ok(!result.body.includes(branch));
  store.getQueueMonitoringSnapshot = async () => { throw new Error('secret-data'); };
  const failure = await app.inject(opts);
  assert.equal(failure.statusCode, 503);
  assert.deepEqual(failure.json(), { error: 'unavailable' });
});

test('container exporter requests only the loopback endpoint and never emits failed responses', async (t) => {
  const admin = token();
  const series = 'lazisnu_wa_gateway_snapshot_timestamp_seconds{environment="staging"} 42\n';
  const requests = [];
  let redirect = false;
  const server = createServer((request, response) => {
    requests.push({ path: request.url, authorized: request.headers.authorization === `Bearer ${admin}` });
    if (redirect) {
      response.writeHead(302, { location: '/other' });
      response.end('never-output-this-response');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end(series);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const run = () => promisify(execFile)(process.execPath, [fileURLToPath(new URL('../dist/export-metrics.js', import.meta.url))], {
    env: { WA_GATEWAY_PORT: String(server.address().port), WA_GATEWAY_TOKEN: admin, WA_GATEWAY_MONITOR_ENV: 'staging' },
    timeout: 7_000,
  });
  assert.equal((await run()).stdout, series);
  redirect = true;
  await assert.rejects(run(), (error) => error.code === 1 && error.stdout === ''
    && error.stderr.trim() === 'Gateway metrics unavailable.');
  assert.deepEqual(requests, [{ path, authorized: true }, { path, authorized: true }]);
});
