import { createCan, createBulkCans } from '../canService';
import { db } from '../../config/database';

jest.mock('../../config/database', () => ({
  db: {
    query: { branches: { findFirst: jest.fn() }, dukuhs: { findMany: jest.fn() } },
    select: jest.fn(), transaction: jest.fn(),
  },
}));
jest.mock('../canStateHistory', () => ({ insertCanCreatedEvent: jest.fn() }));

const actor = { userId: 'user-1', role: 'ADMIN_RANTING' as const, branchId: 'branch-1' };
const mockDb = db as any;

describe('buat dan impor nomor pemilik', () => {
  const values = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.query.branches.findFirst.mockResolvedValue({ code: 'XX' });
    mockDb.query.dukuhs.findMany.mockResolvedValue([]);
    mockDb.select.mockReturnValue({ from: () => ({ where: async () => [{ count: 0 }] }) });
    values.mockImplementation((input: unknown) => ({ returning: async () => Array.isArray(input) ? input : [input] }));
    mockDb.transaction.mockImplementation(async (fn: any) => fn({ insert: () => ({ values }) }));
  });

  it('buat menggunakan nomor kanonis di kedua kolom', async () => {
    await createCan({ owner_name: 'Pemilik', owner_whatsapp: '081234567890', qr_code: 'TEST' }, actor);
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ ownerPhone: '081234567890', ownerWhatsapp: '081234567890' }));
  });

  it('menolak input bertentangan sebelum insert', async () => {
    await expect(createCan({ owner_name: 'Pemilik', owner_whatsapp: '081234567890', owner_phone: '089999999999', qr_code: 'TEST' }, actor)).rejects.toThrow();
    expect(values).not.toHaveBeenCalled();
  });

  it('impor tetap mempertahankan placeholder yang sudah berlaku pada kedua kolom', async () => {
    await createBulkCans('branch-1', [{ owner_name: 'A', owner_whatsapp: '081234567890' }, { owner_name: 'B' }], actor);
    expect(values).toHaveBeenCalledWith([
      expect.objectContaining({ ownerPhone: '081234567890', ownerWhatsapp: '081234567890' }),
      expect.objectContaining({ ownerPhone: '0000000000', ownerWhatsapp: '0000000000' }),
    ]);
  });
});
