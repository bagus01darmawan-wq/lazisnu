import Fastify, { type FastifyInstance } from 'fastify';
import type { JWTPayload } from '../../middleware/auth';
import { waRoutes } from '../admin/wa';

const mockQueue = {
  getJob: jest.fn(),
  getFailed: jest.fn(),
  clean: jest.fn(),
};
const mockListBranches = jest.fn();

jest.mock('../../config/database', () => ({
  db: { select: () => ({ from: () => ({ where: () => mockListBranches() }) }) },
}));
jest.mock('../../config/env', () => ({ config: {} }));
jest.mock('../../services/whatsapp', () => ({
  getWhatsAppQueue: () => mockQueue,
}));

describe('WA Monitor: pengiriman ulang manual dinonaktifkan', () => {
  let app: FastifyInstance;
  let user: JWTPayload | undefined;

  beforeAll(async () => {
    app = Fastify({ logger: false });
    app.addHook('preHandler', async (request) => {
      request.currentUser = user;
    });
    await app.register(waRoutes, { prefix: '/admin' });
    await app.ready();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockListBranches.mockResolvedValue([{ id: 'ranting-uji' }]);
    mockQueue.getFailed.mockResolvedValue([]);
    mockQueue.clean.mockResolvedValue([]);
    user = { userId: 'pengguna-uji', role: 'ADMIN_KECAMATAN', districtId: 'kecamatan-uji' };
  });

  afterAll(async () => {
    await app.close();
  });

  it.each([
    { name: 'kecamatan yang ditetapkan', districtId: 'kecamatan-uji' },
    { name: 'kecamatan tanpa penetapan', districtId: undefined },
  ])('menolak endpoint retry untuk $name tanpa menyentuh antrean', async ({ districtId }) => {
    user = { userId: 'pengguna-uji', role: 'ADMIN_KECAMATAN', districtId };

    const response = await app.inject({ method: 'POST', url: '/admin/wa/retry/job-uji' });

    expect(response.statusCode).toBe(410);
    expect(response.json().error.code).toBe('WA_MANUAL_RETRY_DISABLED');
    expect(mockQueue.getJob).not.toHaveBeenCalled();
    expect(mockQueue.clean).not.toHaveBeenCalled();
  });

  it('tetap menolak admin ranting untuk endpoint lama', async () => {
    user = { userId: 'pengguna-uji', role: 'ADMIN_RANTING', branchId: 'ranting-uji' };

    const response = await app.inject({ method: 'POST', url: '/admin/wa/retry/job-uji' });

    expect(response.statusCode).toBe(403);
    expect(mockQueue.getJob).not.toHaveBeenCalled();
  });

  it('tetap menolak permintaan tanpa pengguna untuk endpoint lama', async () => {
    user = undefined;

    const response = await app.inject({ method: 'POST', url: '/admin/wa/retry/job-uji' });

    expect(response.statusCode).toBe(401);
    expect(mockQueue.getJob).not.toHaveBeenCalled();
  });

  it('tetap menyediakan daftar dan pembersihan antrean gagal dalam wilayah', async () => {
    const list = await app.inject({ method: 'GET', url: '/admin/wa/failed' });
    const clean = await app.inject({ method: 'POST', url: '/admin/wa/flush-failed' });

    expect(list.statusCode).toBe(200);
    expect(clean.statusCode).toBe(200);
    expect(mockQueue.getFailed).toHaveBeenCalledTimes(2);
    expect(mockQueue.clean).not.toHaveBeenCalled();
    expect(mockQueue.getJob).not.toHaveBeenCalled();
  });

  it('daftar gagal hanya menampilkan ranting dalam kecamatan dan menyembunyikan data tambahan', async () => {
    mockQueue.getFailed.mockResolvedValue([
      { id: 'milik-sendiri', data: { branchId: 'ranting-uji', ownerName: 'Uji', nominal: '1000', phone: 'nomor-tiruan', secret: 'tidak-ditampilkan' } },
      { id: 'wilayah-lain', data: { branchId: 'ranting-lain', ownerName: 'Lain', nominal: '2000' } },
      { id: 'wilayah-tidak-jelas', data: { ownerName: 'Tidak jelas' } },
    ]);

    const response = await app.inject({ method: 'GET', url: '/admin/wa/failed' });

    expect(response.statusCode).toBe(200);
    expect(response.json().data.jobs).toHaveLength(1);
    expect(response.json().data.jobs[0].id).toBe('milik-sendiri');
    expect(response.json().data.jobs[0].data).toEqual({ owner_name: 'Uji', nominal: '1000' });
    expect(response.body).not.toContain('wilayah-lain');
    expect(response.body).not.toContain('tidak-ditampilkan');
  });

  it('menolak daftar gagal bila kecamatan belum ditetapkan', async () => {
    user = { userId: 'pengguna-uji', role: 'ADMIN_KECAMATAN' };
    const response = await app.inject({ method: 'GET', url: '/admin/wa/failed' });
    expect(response.statusCode).toBe(403);
    expect(mockQueue.getFailed).not.toHaveBeenCalled();
  });

  it('menolak pembersihan bila kecamatan belum ditetapkan', async () => {
    user = { userId: 'pengguna-uji', role: 'ADMIN_KECAMATAN' };
    const response = await app.inject({ method: 'POST', url: '/admin/wa/flush-failed' });
    expect(response.statusCode).toBe(403);
    expect(mockQueue.getFailed).not.toHaveBeenCalled();
    expect(mockQueue.clean).not.toHaveBeenCalled();
  });
});
