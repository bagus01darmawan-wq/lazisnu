import Fastify from 'fastify';
import { randomBytes, randomUUID } from 'node:crypto';
import { createGatewayDirectoryRoutes } from '../whatsappGatewayDirectory';

jest.mock('../../config/env', () => ({ config: {} }));
jest.mock('../../config/database', () => ({ db: {} }));

const token = randomBytes(32).toString('base64url');
const branch = { id: '00000000-0000-4000-8000-000000000001', name: 'Ranting Dummy', code: 'DUMMY' };

async function setup(
  configured: string | undefined,
  listBranches = jest.fn().mockResolvedValue([branch]),
  isRecipientEligible?: jest.Mock,
  syncHistory?: jest.Mock,
) {
  const app = Fastify({ logger: false });
  await app.register(createGatewayDirectoryRoutes({ token: configured, listBranches, isRecipientEligible, syncHistory }), { prefix: '/v1/internal/whatsapp-gateway' });
  return { app, listBranches, isRecipientEligible, syncHistory };
}

describe('direktori ranting gateway internal', () => {
  test('nonaktif tanpa token khusus', async () => {
    const { app, listBranches } = await setup(undefined);
    const res = await app.inject({ method: 'GET', url: '/v1/internal/whatsapp-gateway/branches', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(503);
    expect(listBranches).not.toHaveBeenCalled();
    await app.close();
  });
  test('hanya loopback dan token khusus yang dapat membaca', async () => {
    const { app, listBranches } = await setup(token);
    const url = '/v1/internal/whatsapp-gateway/branches';
    const rejected = await app.inject({ method: 'GET', url, remoteAddress: '127.0.0.1', headers: { authorization: 'Bearer wrong' } });
    expect(rejected.statusCode).toBe(401);
    const external = await app.inject({ method: 'GET', url, remoteAddress: '10.0.0.10', headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': '127.0.0.1' } });
    expect(external.statusCode).toBe(404);
    expect(listBranches).not.toHaveBeenCalled();
    const ok = await app.inject({ method: 'GET', url, remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ branches: [branch] });
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.body).not.toContain(token);
    const write = await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` } });
    expect(write.statusCode).toBe(404);
    await app.close();
  });
  test('eligibility penerima (GW-09) hanya untuk loopback + token khusus dan memvalidasi body', async () => {
    const isRecipientEligible = jest.fn().mockResolvedValue(true);
    const { app } = await setup(token, jest.fn().mockResolvedValue([branch]), isRecipientEligible);
    const url = '/v1/internal/whatsapp-gateway/recipient-eligibility';
    const payload = { branch_id: branch.id, phone: '6281234567890' };

    const rejected = await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: 'Bearer wrong' }, payload });
    expect(rejected.statusCode).toBe(401);
    const external = await app.inject({ method: 'POST', url, remoteAddress: '10.0.0.10', headers: { authorization: `Bearer ${token}` }, payload });
    expect(external.statusCode).toBe(404);
    expect(isRecipientEligible).not.toHaveBeenCalled();

    for (const bad of [
      { ...payload, extra: true },
      { branch_id: 'bukan-uuid', phone: payload.phone },
      { branch_id: branch.id, phone: 'abc' },
      { branch_id: branch.id },
    ]) {
      const res = await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` }, payload: bad });
      expect(res.statusCode).toBe(400);
    }
    expect(isRecipientEligible).not.toHaveBeenCalled();

    const ok = await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` }, payload });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ eligible: true });
    expect(isRecipientEligible).toHaveBeenCalledWith(branch.id, '6281234567890');
    expect(ok.body).not.toContain(token);
    await app.close();
  });

  test('eligibility tanpa dependency gagal tertutup 503', async () => {
    const { app } = await setup(token);
    const res = await app.inject({
      method: 'POST',
      url: '/v1/internal/whatsapp-gateway/recipient-eligibility',
      remoteAddress: '127.0.0.1',
      headers: { authorization: `Bearer ${token}` },
      payload: { branch_id: branch.id, phone: '6281234567890' },
    });
    expect(res.statusCode).toBe(503);
    await app.close();
  });

  test('daftar yang melewati batas gagal tertutup, bukan daftar terpotong', async () => {
    const { app } = await setup(token, jest.fn().mockResolvedValue(Array.from({ length: 1001 }, () => branch)));
    const res = await app.inject({ method: 'GET', url: '/v1/internal/whatsapp-gateway/branches', remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(503);
    await app.close();
  });

  test('history-sync (GW-11) hanya menerima loopback + token khusus, memvalidasi snapshot, dan gagal tertutup 503', async () => {
    const jobId = '00000000-0000-4000-8000-000000000002';
    const attemptId = '00000000-0000-4000-8000-000000000003';
    const retainUntil = Date.parse('2027-03-09T00:00:00.000Z');
    const syncHistory = jest.fn().mockResolvedValue([{ id: jobId, branch_id: branch.id, version: 2, outcome: 'saved', retain_until: retainUntil }]);
    const { app } = await setup(token, jest.fn().mockResolvedValue([branch]), undefined, syncHistory);
    const url = '/v1/internal/whatsapp-gateway/history-sync';
    const item = {
      id: jobId,
      branch_id: branch.id,
      status: 'submitted',
      receipt: 'delivered',
      unknown: true,
      attempts: [{ id: attemptId, started: 100, result: 'unknown', late: 'submitted', receipt: 'delivered', receipt_at: 200 }],
      version: 2,
    };

    expect((await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: 'Bearer wrong' }, payload: { items: [item] } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url, remoteAddress: '10.0.0.10', headers: { authorization: `Bearer ${token}` }, payload: { items: [item] } })).statusCode).toBe(404);
    for (const badPayload of [
      {},
      { items: [] },
      { items: [item], extra: true },
      { items: [{ ...item, text: 'tidak boleh ada' }] },
      { items: [{ ...item, phone: '6281234567890' }] },
      { items: [{ ...item, status: 'queued' }] },
      { items: [{ ...item, version: 0 }] },
      { items: [item, item] },
    ]) {
      expect((await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` }, payload: badPayload })).statusCode).toBe(400);
    }
    expect(syncHistory).not.toHaveBeenCalled();

    const ok = await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` }, payload: { items: [item] } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ acked: [{ id: jobId, branch_id: branch.id, version: 2, outcome: 'saved', retain_until: retainUntil }] });
    expect(syncHistory).toHaveBeenCalledTimes(1);
    expect(syncHistory.mock.calls[0][0][0]).toMatchObject({
      id: jobId,
      branchId: branch.id,
      version: 2,
      snapshot: { status: 'delivered', hadUnknown: true, lateSubmitted: true },
    });

    syncHistory.mockRejectedValueOnce(new Error('db down'));
    const failed = await app.inject({ method: 'POST', url, remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` }, payload: { items: [item] } });
    expect(failed.statusCode).toBe(503);
    await app.close();
  });

  test('history-sync menerima satu riwayat besar yang masih dalam batas khusus', async () => {
    const syncHistory = jest.fn().mockResolvedValue([]);
    const { app } = await setup(token, jest.fn(), undefined, syncHistory);
    const attempts = Array.from({ length: 9000 }, () => ({
      id: randomUUID(), started: 1796790000000, finished: 1796790000001, result: 'unknown',
      late: 'submitted', late_at: 1796790000002, receipt: 'delivered', receipt_at: 1796790000003,
    }));
    const item = { id: randomUUID(), branch_id: branch.id, status: 'expired', receipt: 'delivered', unknown: true, attempts, version: 1 };
    expect(Buffer.byteLength(JSON.stringify({ items: [item] }))).toBeGreaterThan(1024 * 1024);
    const response = await app.inject({
      method: 'POST', url: '/v1/internal/whatsapp-gateway/history-sync',
      remoteAddress: '127.0.0.1', headers: { authorization: `Bearer ${token}` }, payload: { items: [item] },
    });
    expect(response.statusCode).toBe(200);
    expect(syncHistory).toHaveBeenCalledTimes(1);
    await app.close();
  });
});
