import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openSessionStore } from '../dist/session-store.js';
import { assertGatewayApiTokens, createApp } from '../dist/app.js';

const token = randomBytes(32).toString('base64url');
const queueToken = randomBytes(32).toString('base64url');
const queueHeaders = { authorization: `Bearer ${queueToken}` };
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
  const app = createApp(store, token, undefined, branchDirectory, queue, queueToken);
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
    headers: queueHeaders,
    payload: { ...payload, unexpected: true },
  })).statusCode, 400);
  assert.equal((await app.inject({
    method: 'POST',
    url: '/v1/branches/00000000-0000-4000-8000-000000000099/jobs',
    headers: queueHeaders,
    payload,
  })).statusCode, 404);

  const accepted = await app.inject({
    method: 'POST',
    url,
    headers: queueHeaders,
    payload,
  });
  assert.equal(accepted.statusCode, 202);
  assert.deepEqual(accepted.json(), { id: payload.request_id, status: 'queued' });
  assert.deepEqual(submissions, [{ branch: branchId, payload }]);

  const scopedOperations = [
    { method: 'GET', url: '/v1/status' },
    { method: 'GET', url },
    { method: 'POST', url: `${url}/${payload.request_id}/cancel` },
    { method: 'POST', url: `/v1/branches/${branchId}/recipients/stopped`, payload: { phones: [payload.phone] } },
  ];
  for (const operation of scopedOperations) {
    assert.equal((await app.inject({ ...operation, headers: queueHeaders })).statusCode, 200);
  }

  const adminOperations = [
    { method: 'GET', url: '/v1/branches' },
    { method: 'GET', url: '/v1/ops/queue-summary' },
    { method: 'POST', url: '/v1/sessions' },
    { method: 'GET', url: `/v1/branches/${branchId}/sessions` },
    { method: 'PUT', url: `/v1/branches/${branchId}/sessions` },
    { method: 'POST', url: `/v1/sessions/${payload.request_id}/pair-code` },
    { method: 'POST', url: `/v1/sessions/${payload.request_id}/connect` },
    { method: 'POST', url: `/v1/sessions/${payload.request_id}/retire` },
    { method: 'POST', url: `/v1/branches/${branchId}/messages` },
  ];
  for (const operation of adminOperations) {
    const response = await app.inject({ ...operation, headers: queueHeaders });
    assert.equal(response.statusCode, 403, operation.url);
  }
  assert.equal((await app.inject({ method: 'GET', url: '/v1/branches', headers: { authorization: `Bearer ${token}` } })).statusCode, 200);
});

test('token antrean opsional, tetapi tidak boleh kosong, invalid, atau sama dengan token lain', () => {
  assert.doesNotThrow(() => assertGatewayApiTokens(token));
  for (const candidate of ['', 'invalid', token]) {
    assert.throws(() => assertGatewayApiTokens(token, candidate), /Invalid gateway API token/);
  }
  assert.throws(() => assertGatewayApiTokens(token, queueToken, queueToken), /Invalid gateway API token/);
});
