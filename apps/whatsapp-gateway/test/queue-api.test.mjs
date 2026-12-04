import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { createApp } from '../dist/app.js';

const token = randomBytes(32).toString('base64url');
const branchId = '00000000-0000-4000-8000-000000000001';

test('gateway menerima antrean notifikasi pemilik hanya untuk ranting terdaftar', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'gateway-queue-api-'));
  const key = randomBytes(32);
  const store = await openSessionStore(directory, key);
  const submissions = [];
  const branchDirectory = {
    async list() { return [{ id: branchId, name: 'Ranting Uji', code: 'UJI' }]; },
    async find(id) { return id === branchId ? { id, name: 'Ranting Uji', code: 'UJI' } : undefined; },
  };
  const queue = {
    async submit(branch, payload) {
      submissions.push({ branch, payload });
      return { id: payload.request_id, status: 'queued' };
    },
    async list() { return []; },
    async cancel() { return { status: 'cancelled' }; },
  };
  const app = createApp(store, token, undefined, branchDirectory, queue);
  t.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
    key.fill(0);
  });

  const payload = {
    request_id: '00000000-0000-4000-8000-000000000002',
    phone: '6281234567890',
    text: 'Tanda terima penjemputan uji',
    kind: 'text',
    expires_at: Date.now() + 60_000,
  };
  const url = `/v1/branches/${branchId}/jobs`;

  assert.equal((await app.inject({ method: 'POST', url, payload })).statusCode, 401);
  assert.equal((await app.inject({
    method: 'POST',
    url,
    headers: { authorization: `Bearer ${token}` },
    payload: { ...payload, unexpected: true },
  })).statusCode, 400);
  assert.equal((await app.inject({
    method: 'POST',
    url: '/v1/branches/00000000-0000-4000-8000-000000000099/jobs',
    headers: { authorization: `Bearer ${token}` },
    payload,
  })).statusCode, 404);

  const accepted = await app.inject({
    method: 'POST',
    url,
    headers: { authorization: `Bearer ${token}` },
    payload,
  });
  assert.equal(accepted.statusCode, 202);
  assert.deepEqual(accepted.json(), { id: payload.request_id, status: 'queued' });
  assert.deepEqual(submissions, [{ branch: branchId, payload }]);
});
