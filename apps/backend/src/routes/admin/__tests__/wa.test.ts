import { getSafeWhatsAppQueueStats, resolveWaAccessScope } from '../wa';

const mockWaitingCount = jest.fn();
const mockActiveCount = jest.fn();
const mockCompletedCount = jest.fn();
const mockFailedCount = jest.fn();
const mockDelayedCount = jest.fn();

jest.mock('../../../services/whatsapp', () => ({
  getWhatsAppQueue: jest.fn().mockImplementation(() => ({
    getWaitingCount: mockWaitingCount,
    getActiveCount: mockActiveCount,
    getCompletedCount: mockCompletedCount,
    getFailedCount: mockFailedCount,
    getDelayedCount: mockDelayedCount,
  })),
}));

describe('wa admin route helper — getSafeWhatsAppQueueStats', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('harus mengembalikan statistik yang benar saat semua pemanggilan count sukses', async () => {
    mockWaitingCount.mockResolvedValue(2);
    mockActiveCount.mockResolvedValue(1);
    mockCompletedCount.mockResolvedValue(10);
    mockFailedCount.mockResolvedValue(3);
    mockDelayedCount.mockResolvedValue(1);

    const req = {
      log: { warn: jest.fn() }
    } as any;

    const stats = await getSafeWhatsAppQueueStats(req);

    expect(stats).toEqual({
      sent: 10,
      pending: 4, // waiting (2) + active (1) + delayed (1)
      failed: 3
    });
    expect(req.log.warn).not.toHaveBeenCalled();
  });

  it('harus mengembalikan fallback (0,0,0) saat salah satu pemanggilan melempar error', async () => {
    mockWaitingCount.mockRejectedValue(new Error('Redis connection failed'));
    mockActiveCount.mockResolvedValue(1);
    mockCompletedCount.mockResolvedValue(10);
    mockFailedCount.mockResolvedValue(3);
    mockDelayedCount.mockResolvedValue(1);

    const req = {
      log: { warn: jest.fn() }
    } as any;

    const stats = await getSafeWhatsAppQueueStats(req);

    expect(stats).toEqual({
      sent: 0,
      pending: 0,
      failed: 0
    });
    expect(req.log.warn).toHaveBeenCalledWith(
      { err: expect.any(Error) },
      'Failed to fetch WhatsApp queue stats'
    );
  });
});

describe('resolveWaAccessScope — matriks akses WA Monitor (GW-02)', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const otherBranchId = '22222222-2222-2222-2222-222222222222';
  const districtId = '33333333-3333-3333-3333-333333333333';

  it('ranting dengan branchId hanya melihat branchnya sendiri', () => {
    expect(resolveWaAccessScope({ role: 'ADMIN_RANTING', branchId })).toEqual({
      ok: true,
      scope: { kind: 'branch', branchId },
    });
    expect(resolveWaAccessScope({ role: 'ADMIN_RANTING', branchId }, branchId)).toEqual({
      ok: true,
      scope: { kind: 'branch', branchId },
    });
  });

  it('ranting tanpa branchId ditolak, bukan cakupan global', () => {
    expect(resolveWaAccessScope({ role: 'ADMIN_RANTING' })).toEqual({
      ok: false,
      message: 'Ranting akun belum ditetapkan',
    });
  });

  it('ranting meminta branch lain ditolak', () => {
    expect(resolveWaAccessScope({ role: 'ADMIN_RANTING', branchId }, otherBranchId)).toEqual({
      ok: false,
      message: 'Ranting di luar akun Anda',
    });
  });

  it('kecamatan dengan districtId melihat seluruh distriknya', () => {
    expect(resolveWaAccessScope({ role: 'ADMIN_KECAMATAN', districtId })).toEqual({
      ok: true,
      scope: { kind: 'district', districtId },
    });
  });

  it('kecamatan dengan branch_id di dalam distrik dibatasi ke branch itu', () => {
    expect(resolveWaAccessScope({ role: 'ADMIN_KECAMATAN', districtId }, branchId, true)).toEqual({
      ok: true,
      scope: { kind: 'district', districtId, branchId },
    });
  });

  it('kecamatan dengan branch_id di luar distrik ditolak', () => {
    expect(resolveWaAccessScope({ role: 'ADMIN_KECAMATAN', districtId }, otherBranchId, false)).toEqual({
      ok: false,
      message: 'Ranting bukan bagian kecamatan akun Anda',
    });
  });

  it('kecamatan tanpa districtId ditolak, bukan cakupan global', () => {
    expect(resolveWaAccessScope({ role: 'ADMIN_KECAMATAN' })).toEqual({
      ok: false,
      message: 'Kecamatan akun belum ditetapkan',
    });
    expect(resolveWaAccessScope({ role: 'ADMIN_KECAMATAN' }, branchId, true)).toEqual({
      ok: false,
      message: 'Kecamatan akun belum ditetapkan',
    });
  });

  it('role lain ditolak di resolver (pertahanan berlapis di luar preHandler)', () => {
    expect(resolveWaAccessScope({ role: 'PETUGAS', branchId, districtId })).toEqual({
      ok: false,
      message: 'Anda tidak memiliki akses ke resource ini',
    });
  });
});
