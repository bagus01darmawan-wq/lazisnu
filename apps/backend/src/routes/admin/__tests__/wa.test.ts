import { getSafeWhatsAppQueueStats, resolveWaAccessScope } from '../wa';

const mockGetJobs = jest.fn();

jest.mock('../../../services/whatsapp', () => ({
  getWhatsAppQueue: jest.fn().mockImplementation(() => ({
    getJobs: mockGetJobs,
  })),
}));

describe('wa admin route helper — getSafeWhatsAppQueueStats', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('menghitung hanya job dalam ranting yang diizinkan', async () => {
    const own = { data: { branchId: 'ranting-a' } };
    const other = { data: { branchId: 'ranting-b' } };
    const missing = { data: {} };
    const states: Record<string, unknown[]> = {
      wait: [own, own, other], paused: [], active: [own], completed: [own, other],
      failed: [own, other, missing], delayed: [own],
    };
    mockGetJobs.mockImplementation(async ([state]: string[]) => states[state]);

    const req = {
      log: { warn: jest.fn() }
    } as any;

    const stats = await getSafeWhatsAppQueueStats(req, ['ranting-a']);

    expect(stats).toEqual({
      sent: 1,
      pending: 4,
      failed: 1,
    });
    expect(req.log.warn).not.toHaveBeenCalled();
  });

  it('mengembalikan tidak tersedia, bukan nol palsu, saat Redis bermasalah', async () => {
    mockGetJobs.mockRejectedValue(new Error('Redis connection failed'));

    const req = {
      log: { warn: jest.fn() }
    } as any;

    const stats = await getSafeWhatsAppQueueStats(req, ['ranting-a']);

    expect(stats).toBeNull();
    expect(req.log.warn).toHaveBeenCalledWith(
      { err: expect.any(Error) },
      'Failed to fetch WhatsApp queue stats'
    );
  });

  it('tidak menyajikan hitungan terpotong sebagai lengkap', async () => {
    mockGetJobs.mockResolvedValue(Array.from({ length: 10_001 }, () => ({ data: { branchId: 'ranting-a' } })));
    const req = { log: { warn: jest.fn() } } as any;
    await expect(getSafeWhatsAppQueueStats(req, ['ranting-a'])).resolves.toBeNull();
    expect(req.log.warn).toHaveBeenCalled();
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
