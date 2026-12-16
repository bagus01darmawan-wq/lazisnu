import Fastify, { type FastifyInstance } from 'fastify';
import { waRoutes } from '../admin/wa';

const mockFindNotifications = jest.fn();
const mockPersist = jest.fn();
const mockFetchJobs = jest.fn();
const mockFetchStops = jest.fn();
const mockGetJobs = jest.fn();
const mockAddJob = jest.fn();
const mockRetryJobs = jest.fn();

jest.mock('../../config/database', () => ({
  db: {
    query: { notifications: { findMany: (...args: unknown[]) => mockFindNotifications(...args) } },
    select: () => ({ from: () => ({ where: () => Promise.resolve([{ count: 1 }]) }) }),
  },
}));
// Subkueri disimulasikan: tes ini tidak membuktikan filter SQL wilayah.
jest.mock('drizzle-orm', () => {
  const actual = jest.requireActual('drizzle-orm');
  return { ...actual, inArray: () => actual.sql`true` };
});
jest.mock('../../config/env', () => ({ config: {} }));
jest.mock('../../services/whatsapp', () => ({
  getWhatsAppQueue: () => ({ getJobs: mockGetJobs, add: mockAddJob, retryJobs: mockRetryJobs }),
}));
jest.mock('../../services/waMonitorSnapshot', () => ({ persistMonitorSnapshot: (...args: unknown[]) => mockPersist(...args) }));
jest.mock('../../services/gatewayDeliveryStatus', () => {
  const actual = jest.requireActual('../../services/gatewayDeliveryStatus');
  return {
    ...actual,
    fetchGatewayBranchJobs: (...args: unknown[]) => mockFetchJobs(...args),
    fetchGatewayRecipientStops: (...args: unknown[]) => mockFetchStops(...args),
  };
});

describe('WA Monitor: konteks hasil dan status berhenti', () => {
  let app: FastifyInstance;
  const phone = '620000000000';
  const notification = {
    id: 'notifikasi-uji',
    collectionId: 'penjemputan-uji',
    recipientPhone: phone,
    recipientName: 'Penerima uji',
    messageContent: 'Pesan uji',
    status: 'PENDING',
    gatewayRequestId: 'permintaan-uji',
    gatewayBranchId: 'ranting-uji',
    gatewayPayloadHash: 'hash-uji',
    gatewayDeliveryStatus: 'waiting',
    gatewayCheckedAt: null,
    gatewayTerminalStatus: null,
    gatewayHadUnknown: false,
    gatewayLateSubmitted: false,
    createdAt: new Date('2026-12-09T00:00:00.000Z'),
  };
  const latest = { status: 'delivered', terminalStatus: 'expired', hadUnknown: true, lateSubmitted: true, attempts: [] };

  beforeAll(async () => {
    app = Fastify({ logger: false });
    app.addHook('preHandler', async (request) => {
      request.currentUser = { userId: 'pengguna-uji', role: 'ADMIN_RANTING', branchId: 'ranting-uji' };
    });
    await app.register(waRoutes, { prefix: '/admin' });
    await app.ready();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockFindNotifications.mockResolvedValue([notification]);
    mockFetchJobs.mockResolvedValue(new Map([['permintaan-uji', latest]]));
    mockFetchStops.mockResolvedValue(new Map([[phone, true]]));
    mockGetJobs.mockResolvedValue([]);
    mockPersist.mockResolvedValue({
      delivery: 'delivered', status: 'SENT', terminalStatus: 'expired', hadUnknown: true, lateSubmitted: true,
      attempts: [], checkedAt: new Date('2026-12-09T00:00:00.000Z'),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('menampilkan bukti sampai, kedaluwarsa, riwayat tidak pasti, dan berhenti', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.logs[0]).toMatchObject({
      status: 'SENT',
      recipient_stopped: true,
      delivery: { status: 'delivered', terminal_status: 'expired', had_unknown: true, late_submitted: true, stale: false, persistence_failed: false },
    });
    expect(mockFetchStops).toHaveBeenCalledWith('ranting-uji', [phone]);
    expect(mockPersist).toHaveBeenCalledWith(expect.objectContaining({ id: 'notifikasi-uji' }), latest, expect.any(Date));
  });

  it('memberi peringatan bila status terbaru tidak tersimpan', async () => {
    mockPersist.mockRejectedValue(new Error('DB tiruan tidak tersedia'));
    const response = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.logs[0]).toMatchObject({
      status: 'SENT',
      delivery: { status: 'delivered', terminal_status: 'expired', had_unknown: true, persistence_failed: true },
    });
  });

  it('memakai status tersimpan sebagai stale ketika gateway tidak tersedia', async () => {
    mockFetchJobs.mockRejectedValue(new Error('gateway tiruan tidak tersedia'));
    mockFetchStops.mockRejectedValue(new Error('gateway tiruan tidak tersedia'));
    const response = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.logs[0]).toMatchObject({
      recipient_stopped: null,
      delivery: { status: 'waiting', stale: true, persistence_failed: false },
    });
    expect(mockPersist).not.toHaveBeenCalled();
  });

  it('refresh selama gangguan, pemulihan, dan refresh ulang tidak mengantrekan atau mengulang pesan', async () => {
    const oldAt = new Date('2026-12-09T00:00:00Z');
    const freshAt = new Date('2026-12-09T00:05:00Z');
    mockFindNotifications.mockResolvedValue([{
      ...notification, status: 'SENT', gatewayDeliveryStatus: 'delivered', gatewayCheckedAt: oldAt,
    }]);
    mockFetchJobs.mockRejectedValueOnce(new Error('gateway tiruan tidak tersedia'));
    mockPersist.mockResolvedValue({
      delivery: 'delivered', status: 'SENT', terminalStatus: null, hadUnknown: false,
      lateSubmitted: false, attempts: [], checkedAt: freshAt,
    });
    const readMonitor = () => app.inject({ method: 'GET', url: '/admin/wa/logs' });
    const stale = await readMonitor();
    expect(stale.statusCode).toBe(200);
    expect(stale.json().data.logs[0]).toMatchObject({
      status: 'SENT', delivery: { status: 'delivered', stale: true, checked_at: oldAt.toISOString() },
    });
    expect(mockPersist).not.toHaveBeenCalled();

    for (let i = 0; i < 2; i++) {
      const fresh = await readMonitor();
      expect(fresh.statusCode).toBe(200);
      expect(fresh.json().data.logs[0]).toMatchObject({
        status: 'SENT', delivery: { status: 'delivered', stale: false, checked_at: freshAt.toISOString() },
      });
    }
    expect(mockFetchJobs.mock.calls).toEqual([['ranting-uji'], ['ranting-uji'], ['ranting-uji']]);
    expect(mockPersist).toHaveBeenCalledTimes(2);
    expect(mockAddJob).not.toHaveBeenCalled();
    expect(mockRetryJobs).not.toHaveBeenCalled();
  });

  it('tidak menganggap penerima aktif bila status berhenti gagal dibaca', async () => {
    mockFetchStops.mockRejectedValue(new Error('gateway tiruan tidak tersedia'));
    const response = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.logs[0]).toMatchObject({
      recipient_stopped: null,
      delivery: { status: 'delivered', stale: false },
    });
  });
});
