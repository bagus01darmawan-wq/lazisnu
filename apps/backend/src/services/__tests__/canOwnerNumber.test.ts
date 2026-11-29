import { updateCan } from '../canService';
import { db } from '../../config/database';
import { lockCanRow, recordCanStateChange } from '../canStateHistory';

jest.mock('../../config/database', () => ({ db: { transaction: jest.fn() } }));
jest.mock('../canStateHistory', () => ({
  CAN_STATE_SOURCE: { ADMIN_UPDATE: 'ADMIN_UPDATE' },
  lockCanRow: jest.fn(), recordCanStateChange: jest.fn(),
  insertCanCreatedEvent: jest.fn(), deleteCanStateHistory: jest.fn(),
}));

const can = {
  id: 'can-1', branchId: 'branch-1', ownerName: 'Pemilik',
  ownerPhone: '081111111111', ownerWhatsapp: '082222222222', ownerAddress: '',
  dukuhId: null, dukuh: null, rt: '', rw: '', latitude: null, longitude: null,
  locationNotes: null, lifecycleStatus: 'AKTIF', physicalCondition: 'BAIK',
  physicalConditionSource: 'OBSERVED', condition: 'AKTIF', isActive: true,
};
const actor = { userId: 'user-1', role: 'ADMIN_RANTING' as const, branchId: 'branch-1' };

describe('update nomor pemilik', () => {
  const set = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    (lockCanRow as jest.Mock).mockResolvedValue({ ...can });
    (recordCanStateChange as jest.Mock).mockResolvedValue(false);
    set.mockReturnValue({ where: () => ({ returning: async () => [can] }) });
    (db.transaction as jest.Mock).mockImplementation(async (fn) => fn({ update: () => ({ set }) }));
  });

  it('memetakan input lama ke kedua kolom selama transisi', async () => {
    await updateCan(can.id, { owner_phone: '083333333333' }, actor);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ ownerPhone: '083333333333', ownerWhatsapp: '083333333333' }));
  });
  it('tidak menimpa konflik lama ketika nomor tidak diedit', async () => {
    await updateCan(can.id, { owner_name: 'Baru' }, actor);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ ownerPhone: can.ownerPhone, ownerWhatsapp: can.ownerWhatsapp }));
  });
  it('menolak dua nomor yang bertentangan sebelum menulis', async () => {
    await expect(updateCan(can.id, { owner_phone: '083333333333', owner_whatsapp: '084444444444' }, actor)).rejects.toThrow();
    expect(set).not.toHaveBeenCalled();
  });
});
