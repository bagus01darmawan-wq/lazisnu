import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../dist/app.js';
import { openDashboardAccounts } from '../dist/dashboard-accounts.js';
import { openSessionStore } from '../dist/session-store.js';

// Only synthetic state on a private local filesystem. Never start an app
// listener, the queue runner, or a WhatsApp connection from a restored copy.
test('offline restore preserves mappings, accounts, queue and unresolved outcomes', async (t) => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'gw14-restore-')));
  const sessionKey = randomBytes(32);
  const dashboardKey = randomBytes(32);
  const wrongKey = randomBytes(32);
  const original = path.join(root, 'original');
  const restored = path.join(root, 'restored');
  const sessionsDir = path.join(original, 'sessions');
  const accountsDir = path.join(original, 'accounts');
  const stores = [];
  t.after(async () => {
    await Promise.allSettled(stores.map((store) => store.close()));
    for (const key of [sessionKey, dashboardKey, wrongKey]) key.fill(0);
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(sessionsDir, { recursive: true, mode: 0o700 });
  await mkdir(accountsDir, { recursive: true, mode: 0o700 });

  const sessions = await openSessionStore(sessionsDir, sessionKey);
  stores.push(sessions);
  const password = 'synthetic-password-ops-only-19';
  const accounts = await openDashboardAccounts(accountsDir, dashboardKey, { username: 'ops-test', password });
  stores.push(accounts);
  const branch = randomUUID();
  const otherBranch = randomUUID();
  const id = await sessions.create();
  const credentials = await sessions.loadCredentials(id);
  Object.assign(credentials, { registered: true, me: { id: '620000000001@s.whatsapp.net' }, account: {} });
  await sessions.saveCredentials(id, credentials);
  await sessions.setBranchMapping(branch, { primary: id, backup: null });
  const timestamp = Date.now();
  const payload = {
    phone: '620000000002', text: 'SYNTHETIC_QUEUE_FIXTURE_ONLY', kind: 'text', created: timestamp,
    expires: timestamp + 60_000, nextAt: 0, activeSession: null, activeCount: 0,
    visited: [], eventSignature: '', eventSeen: false,
  };
  const running = { id: randomUUID(), session: id, started: timestamp, result: 'running' };
  const unknown = { id: randomUUID(), session: id, started: timestamp, result: 'unknown', finished: timestamp };
  const confirmed = { ...unknown, id: randomUUID(), receipt: 'read', receiptAt: timestamp };
  const [pendingId, uncertainId, archivedId] = [randomUUID(), randomUUID(), randomUUID()];
  await sessions.mutateQueue((jobs, stops, archives) => {
    // otherBranch is not mapped; a directory-only inventory would miss it.
    jobs.push({ ...payload, id: pendingId, branch: otherBranch, status: 'sending', attempts: [running] });
    jobs.push({ ...payload, id: uncertainId, branch, status: 'unknown', attempts: [unknown] });
    stops[branch] = { [payload.phone]: { stopped: true, pending: false } };
    archives.push({ id: archivedId, branch, kind: 'text', status: 'submitted', created: timestamp,
      expires: timestamp + 60_000, attempts: [confirmed], archivedAt: timestamp, version: 1, acknowledgedVersion: 1 });
  });
  await accounts.close();
  await sessions.close();

  // Preserve the encrypted files and private modes, not the live lease inode.
  await cp(original, restored, { recursive: true, errorOnExist: true, force: false,
    filter: (entry) => path.basename(entry) !== '.gateway.lease' });
  const restoredSessionsDir = path.join(restored, 'sessions');
  const restoredAccountsDir = path.join(restored, 'accounts');
  assert.equal((await readFile(path.join(restoredSessionsDir, '.gateway-queue'), 'utf8')).includes(payload.text), false);
  assert.equal((await readFile(path.join(restoredAccountsDir, '.dashboard-accounts'), 'utf8')).includes(password), false);
  await assert.rejects(openSessionStore(restoredSessionsDir, wrongKey));
  await assert.rejects(openDashboardAccounts(restoredAccountsDir, wrongKey));

  const recovered = await openSessionStore(restoredSessionsDir, sessionKey);
  stores.push(recovered);
  const recoveredAccounts = await openDashboardAccounts(restoredAccountsDir, dashboardKey);
  stores.push(recoveredAccounts);
  assert.deepEqual(await recovered.getBranchMapping(branch), { primary: id, backup: null });
  assert.equal((await recovered.getLinkStatus(id)).structurally_linked, true);
  assert.equal((await recoveredAccounts.authenticate('ops-test', password)).role, 'admin');
  assert.deepEqual((await recovered.getQueue()).map(({ id, status }) => [id, status]), [[pendingId, 'sending'], [uncertainId, 'unknown']]);
  assert.equal((await recovered.getArchives())[0].id, archivedId);
  assert.equal((await recovered.getRecipientStop(branch, payload.phone)).stopped, true);

  const token = randomBytes(32).toString('base64url');
  const app = createApp(recovered, token);
  t.after(() => app.close());
  const response = await app.inject({ url: '/v1/ops/queue-summary', headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { live_jobs: 2, archived_jobs: 1, pending_jobs: 1,
    running_attempts: 1, unconfirmed_jobs: 1, pending_archive_handoffs: 0 });
  assert.equal(response.body.includes(payload.phone) || response.body.includes(pendingId), false);
  assert.deepEqual(await recovered.getQueueOperationsSummary(), response.json());
});

test('ops summary fails closed when encrypted state cannot be read', async (t) => {
  const token = randomBytes(32).toString('base64url');
  const store = { async getQueueOperationsSummary() { throw new Error('private diagnostic'); }, async close() {} };
  const app = createApp(store, token);
  t.after(() => app.close());
  const response = await app.inject({ url: '/v1/ops/queue-summary', headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { error: 'unavailable' });
});
