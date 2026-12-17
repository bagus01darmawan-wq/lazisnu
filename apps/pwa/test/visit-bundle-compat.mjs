// Invoked by the backend PostgreSQL integration test with an isolated server.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import 'fake-indexeddb/auto';

const { oldSource, appUrl, token, stale, acknowledged, fresh } = JSON.parse(process.env.PWA_VISIT_COMPAT);
assert.equal(new URL(appUrl).hostname, '127.0.0.1');
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const directory = await mkdtemp(join(tmpdir(), 'pwa-visit-bundles-'));
const originalFetch = globalThis.fetch;
const observed = [];
let dropFreshAck = true;
globalThis.window = globalThis;
globalThis.fetch = async (path, options) => {
  assert.match(path, /^\/api\/cans\/[0-9a-f-]+\/visits$/);
  const payload = JSON.parse(options.body);
  const response = await originalFetch(appUrl + '/v1/mobile/' + path.slice('/api/'.length), {
    ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` },
  });
  observed.push({ payload, status: response.status });
  if (payload.offline_id === fresh.offline_id && response.status === 201 && dropFreshAck) {
    dropFreshAck = false;
    await response.text();
    throw new Error('ACK deliberately lost after real backend commit');
  }
  return response;
};

async function bundle(source, revision) {
  const outfile = join(directory, `${revision}.mjs`);
  await build({
    stdin: { contents: "export { api } from './api.ts'; export { storage } from './storage.ts';", resolveDir: source },
    bundle: true, platform: 'node', format: 'esm', outfile,
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const previous = await bundle(oldSource, '1922b49');
  const current = await bundle(fileURLToPath(new URL('../src', import.meta.url)), 'current');
  const legacy = entry => {
    const { assignment_updated_at, ...rest } = entry;
    return rest;
  };
  await previous.storage.enqueue(legacy(stale));
  await previous.storage.enqueue(legacy(acknowledged));
  await previous.api.sync(stale.account);
  await previous.api.sync(acknowledged.account);
  assert.deepEqual(observed.map(row => row.status), [409, 200]);
  assert.ok(observed.every(row => !('assignment_updated_at' in row.payload) && !('replay_only' in row.payload)));
  const [review] = await current.storage.visits(stale.account);
  assert.deepEqual(review, { ...legacy(stale), state: 'review', error: review.error });
  assert.ok(review.error);
  assert.equal((await current.storage.visits(acknowledged.account))[0].state, 'synced');

  await current.storage.enqueue(fresh);
  await assert.rejects(current.api.sync(fresh.account), /Koneksi/);
  assert.deepEqual(await previous.storage.visits(fresh.account), [fresh]);
  await current.api.sync(fresh.account);
  assert.equal((await previous.storage.visits(fresh.account))[0].state, 'synced');
  assert.deepEqual(await previous.storage.visits(stale.account), [review]);
  assert.deepEqual(observed.map(row => row.status), [409, 200, 201, 200]);
  assert.equal(observed[2].payload.assignment_updated_at, fresh.assignment_updated_at);
  assert.deepEqual(observed[2].payload, observed[3].payload);
  console.log('1922b49/new sync bundles, IndexedDB v5 and PostgreSQL compatibility verified');
} finally {
  globalThis.fetch = originalFetch;
  await rm(directory, { recursive: true, force: true });
}
