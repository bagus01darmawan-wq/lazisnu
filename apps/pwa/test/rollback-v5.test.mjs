import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import 'fake-indexeddb/auto';

const worker = await readFile(new URL('../src/service-worker.js', import.meta.url), 'utf8');
const origin = 'https://pwa.example.test';

function cacheHarness() {
  const names = new Map();
  const caches = {
    keys: async () => [...names.keys()],
    open: async name => {
      if (!names.has(name)) names.set(name, new Map());
      const files = names.get(name);
      const key = path => typeof path === 'string' ? new URL(path, origin).href : path.url;
      return {
        addAll: async paths => { for (const path of paths) files.set(key(path), name + ':' + key(path)); },
        match: async path => files.get(key(path)),
      };
    },
    match: async (path, opts) => (await caches.open(opts.cacheName)).match(path),
    delete: async name => names.delete(name),
  };
  return { caches, names };
}

function release(caches, revision) {
  const listeners = new Map();
  const asset = `/assets/${revision}.js`;
  const state = { claimed: 0, activated: 0 };
  class BrowserRequest extends Request {
    constructor(path, options) { super(new URL(path, origin), options); }
  }
  runInNewContext(worker, {
    CACHE: `lazisnu-shell-${revision}`, FILES: ['/', asset], caches, URL, Request: BrowserRequest,
    fetch: () => assert.fail('Expected offline cache hit'), self: {
      location: { origin }, clients: { claim: async () => { state.claimed++; } },
      skipWaiting: async () => { state.activated++; }, addEventListener: (type, handler) => listeners.set(type, handler),
    },
  });
  const emit = (type, fields = {}) => {
    const pending = [];
    listeners.get(type)({ ...fields, waitUntil: promise => pending.push(promise), respondWith: promise => pending.push(promise) });
    return Promise.all(pending);
  };
  return { state, asset, emit };
}

function dbVersion() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('lazisnu-pwa');
    open.onsuccess = () => { const db = open.result; resolve(db.version); db.close(); };
    open.onerror = () => reject(open.error);
  });
}

test('revisi worker naik dan rollback pada origin sama: antrean IndexedDB v5 empat jenis tetap utuh', async () => {
  // Each module instance opens the same IndexedDB as a separately loaded bundle.
  const { storage: old } = await import('../src/storage.ts?release-before');
  const { storage: next } = await import('../src/storage.ts?release-next');
  const { storage: rollback } = await import('../src/storage.ts?release-rollback');
  const account = 'rollback-test';
  const stamp = '2026-12-11T07:00:00.000Z';
  const common = { account, can_id: 'can', period: '2026-12', owner_name: 'Synthetic' };
  const collect = { ...common, assignment_id: 'collect', offline_id: 'collect-offline', collected_at: stamp,
    nominal: 2300, physical_condition: 'BAIK', state: 'queued', attempted: true };
  const visit = { ...common, assignment_id: 'visit', offline_id: 'visit-offline', visited_at: stamp,
    state: 'review', error: 'Perlu ditinjau', outcome: 'KOSONG' };
  const skip = { ...common, assignment_id: 'skip', operation_id: 'skip-op', created_at: stamp,
    assignment_updated_at: stamp, qr_code: 'LAZ-UJI-001', reason_code: 'OWNER_ABSENT', notes: '', state: 'queued' };
  const correction = { account, operation_id: 'correction-op', corrected_at: stamp, nominal: 2400,
    alasan_resubmit: 'fixture', state: 'review', error: 'Perlu ditinjau', source: {
      id: 'source', assignment_id: 'correction', owner_name: 'Synthetic', period: common.period,
      nominal: 2300, collected_at: stamp, submit_sequence: 1,
    } };
  await old.enqueue(collect);
  await old.enqueue(visit);
  await old.enqueue(skip);
  await old.enqueueCorrection(correction);
  assert.equal(await dbVersion(), 5);

  const { caches, names } = cacheHarness();
  // Other caches (and IndexedDB) are never pruned by shell activation.
  await caches.open('other-app-cache');
  await caches.open('lazisnu-shell-ancient');
  const before = release(caches, 'old');
  const after = release(caches, 'new');
  await before.emit('install');
  await before.emit('activate');
  await after.emit('install');
  assert.equal(after.state.activated, 0);
  await after.emit('message', { origin, source: { type: 'window' }, data: { type: 'ACTIVATE_PWA_UPDATE' } });
  assert.equal(after.state.activated, 1);
  await after.emit('activate');
  assert.equal(names.has('lazisnu-shell-ancient'), false);
  assert.equal(names.has('other-app-cache'), true);
  assert.ok(names.has('lazisnu-shell-old'));
  assert.deepEqual(await after.emit('fetch', { request: new Request(origin + before.asset) }), [`lazisnu-shell-old:${origin}${before.asset}`]);

  const assertQueues = async storage => {
    assert.equal(await dbVersion(), 5);
    assert.deepEqual(await storage.entries(account), [collect]);
    assert.deepEqual(await storage.visits(account), [visit]);
    assert.deepEqual(await storage.skips(account), [skip]);
    assert.deepEqual(await storage.corrections(account), [correction]);
  };
  await assertQueues(next);
  const restored = release(caches, 'old');
  await restored.emit('install');
  await restored.emit('message', { origin, source: { type: 'window' }, data: { type: 'ACTIVATE_PWA_UPDATE' } });
  await restored.emit('activate');
  assert.equal(restored.state.claimed, 1);
  assert.deepEqual(await restored.emit('fetch', { request: new Request(origin + restored.asset) }), [`lazisnu-shell-old:${origin}${restored.asset}`]);
  await assertQueues(rollback);
});
