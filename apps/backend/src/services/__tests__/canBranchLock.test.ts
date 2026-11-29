import { updateCan } from '../canService';
import { db } from '../../config/database';
import { lockCanRow, recordCanStateChange } from '../canStateHistory';
import { updateCanSchema } from '../../routes/admin/schemas';

jest.mock('../../config/database', () => ({
  db: {
    transaction: jest.fn(),
    query: { branches: { findFirst: jest.fn() } },
  },
}));

jest.mock('../canStateHistory', () => ({
  CAN_STATE_SOURCE: { ADMIN_UPDATE: 'ADMIN_UPDATE' },
  lockCanRow: jest.fn(),
  recordCanStateChange: jest.fn(),
  insertCanCreatedEvent: jest.fn(),
  deleteCanStateHistory: jest.fn(),
}));

const branchA = 'branch-a';
const branchB = 'branch-b';
const district = 'district-a';
const can = {
  id: 'can-1', branchId: branchA, ownerName: 'Pemilik',
  ownerPhone: '081234567890', ownerWhatsapp: '081234567890', ownerAddress: '',
  dukuhId: null, dukuh: null, rt: '', rw: '', latitude: null, longitude: null,
  locationNotes: null, lifecycleStatus: 'AKTIF', physicalCondition: 'BAIK',
  physicalConditionSource: 'OBSERVED', condition: 'AKTIF', isActive: true,
};
const ranting = { userId: 'user-ranting', role: 'ADMIN_RANTING' as const, branchId: branchA };
const kecamatan = { userId: 'user-kecamatan', role: 'ADMIN_KECAMATAN' as const, districtId: district };

const mockDb = db as unknown as {
  transaction: jest.Mock;
  query: { branches: { findFirst: jest.Mock } };
};
const mockLock = lockCanRow as jest.MockedFunction<typeof lockCanRow>;
const mockRecord = recordCanStateChange as jest.MockedFunction<typeof recordCanStateChange>;

describe('kontrak request edit kaleng', () => {
  it('mempertahankan branch_id yang dikirim klien lama', () => {
    const branchId = 'ce688292-7c73-4c3c-aa58-c3c9a5f69618';
    expect(updateCanSchema.parse({ branch_id: branchId, owner_name: 'Nama baru' }))
      .toMatchObject({ branch_id: branchId, owner_name: 'Nama baru' });
  });
});

describe('updateCan — ranting terkunci setelah kaleng dibuat', () => {
  let setValues: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockLock.mockResolvedValue({ ...can } as never);
    mockRecord.mockResolvedValue(false);
    mockDb.query.branches.findFirst.mockResolvedValue({ districtId: district });
    const returning = jest.fn().mockResolvedValue([{ ...can, ownerName: 'Nama baru' }]);
    const where = jest.fn().mockReturnValue({ returning });
    setValues = jest.fn().mockReturnValue({ where });
    const tx = { update: jest.fn().mockReturnValue({ set: setValues }) };
    mockDb.transaction.mockImplementation(async (callback) => callback(tx));
  });

  it.each([['admin ranting', ranting], ['admin kecamatan', kecamatan]])(
    '%s boleh mengedit data sambil mengirim branch_id yang sama',
    async (_label, actor) => {
      await expect(updateCan(can.id, { branch_id: branchA, owner_name: 'Nama baru' }, actor))
        .resolves.toMatchObject({ can: { ownerName: 'Nama baru' } });
      expect(setValues).toHaveBeenCalledWith(expect.objectContaining({ branchId: branchA, ownerName: 'Nama baru' }));
    },
  );

  it.each([['admin ranting', ranting], ['admin kecamatan', kecamatan]])(
    '%s boleh mengedit tanpa mengirim branch_id',
    async (_label, actor) => {
      await expect(updateCan(can.id, { owner_name: 'Nama baru' }, actor)).resolves.toBeDefined();
      expect(setValues).toHaveBeenCalledWith(expect.objectContaining({ branchId: branchA }));
    },
  );

  it.each([['admin ranting', ranting], ['admin kecamatan', kecamatan]])(
    '%s ditolak jika mencoba mengganti branch_id',
    async (_label, actor) => {
      await expect(updateCan(can.id, { branch_id: branchB }, actor))
        .rejects.toThrow('Ranting kaleng tidak dapat diubah setelah dibuat');
      expect(setValues).not.toHaveBeenCalled();
      expect(mockRecord).not.toHaveBeenCalled();
    },
  );

  it('tetap menolak admin ranting yang tidak memiliki akses ke kaleng', async () => {
    await expect(updateCan(can.id, { branch_id: branchA }, { ...ranting, branchId: branchB }))
      .rejects.toThrow('Kaleng bukan milik ranting/kecamatan Anda');
    expect(setValues).not.toHaveBeenCalled();
  });
});
