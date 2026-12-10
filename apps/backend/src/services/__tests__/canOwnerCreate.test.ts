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

  it('buat hanya menulis nomor kanonis', async () => {
    await createCan({ owner_name: 'Pemilik', owner_whatsapp: '081234567890', qr_code: 'TEST' }, actor);
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ ownerWhatsapp: '081234567890' }));
    expect(values.mock.calls[0][0]).not.toHaveProperty('ownerPhone');
  });

  it('impor mempertahankan placeholder yang sudah berlaku', async () => {
    await createBulkCans('branch-1', [{ owner_name: 'A', owner_whatsapp: '081234567890' }, { owner_name: 'B' }], actor);
    expect(values).toHaveBeenCalledWith([
      expect.objectContaining({ ownerWhatsapp: '081234567890' }),
      expect.objectContaining({ ownerWhatsapp: '0000000000' }),
    ]);
  });
});
