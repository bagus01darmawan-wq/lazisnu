import Fastify from 'fastify';
import { randomBytes } from 'node:crypto';
import { createGatewayDirectoryRoutes } from '../whatsappGatewayDirectory';

jest.mock('../../config/env', () => ({ config: {} }));
jest.mock('../../config/database', () => ({ db: {} }));

const token = randomBytes(32).toString('base64url');
const branch = { id: '00000000-0000-4000-8000-000000000001', name: 'Ranting Dummy', code: 'DUMMY' };

async function setup(
  configured: string | undefined,
  listBranches = jest.fn().mockResolvedValue([branch]),
  isRecipientEligible?: jest.Mock,
) {
  const app = Fastify({ logger: false });
  await app.register(createGatewayDirectoryRoutes({ token: configured, listBranches, isRecipientEligible }), { prefix: '/v1/internal/whatsapp-gateway' });
  return { app, listBranches, isRecipientEligible };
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
});
