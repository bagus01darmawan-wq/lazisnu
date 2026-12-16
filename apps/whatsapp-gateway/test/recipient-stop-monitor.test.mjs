import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../dist/app.js';

const token = 'a'.repeat(43);
const branch = '11111111-1111-4111-8111-111111111111';
const otherBranch = '22222222-2222-4222-8222-222222222222';
const phone = '620000000000';
const url = `/v1/branches/${branch}/recipients/stopped`;

test('status berhenti dibatasi ranting, tanpa koneksi atau pengiriman WhatsApp', async () => {
  const store = {
    async getStops() {
      return {
        [branch]: { [phone]: { stopped: true, pending: false } },
        [otherBranch]: { '620000000001': { stopped: true, pending: false } },
      };
    },
    async close() {},
  };
  const app = createApp(store, token);
  try {
    const denied = await app.inject({ method: 'POST', url, payload: { phones: [phone] } });
    assert.equal(denied.statusCode, 401);

    const response = await app.inject({
      method: 'POST', url,
      headers: { authorization: `Bearer ${token}` },
      payload: { phones: [phone, '620000000001'] },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { stopped: [true, false] });
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.body.includes(phone), false);

    const invalid = await app.inject({
      method: 'POST', url,
      headers: { authorization: `Bearer ${token}` },
      payload: { phones: Array(101).fill(phone) },
    });
    assert.equal(invalid.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('kegagalan penyimpanan tidak ditampilkan sebagai penerima aktif', async () => {
  const app = createApp({
    async getStops() { throw new Error('gagal tiruan'); },
    async close() {},
  }, token);
  try {
    const response = await app.inject({
      method: 'POST', url,
      headers: { authorization: `Bearer ${token}` },
      payload: { phones: [phone] },
    });
    assert.equal(response.statusCode, 503);
  } finally {
    await app.close();
  }
});
