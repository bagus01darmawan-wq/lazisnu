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
  ownerWhatsapp: '082222222222', ownerAddress: '',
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

  it('hanya menulis nomor kanonis', async () => {
    await updateCan(can.id, { owner_whatsapp: '083333333333' }, actor);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ ownerWhatsapp: '083333333333' }));
    expect(set.mock.calls[0][0]).not.toHaveProperty('ownerPhone');
  });
  it('tidak mengubah nomor ketika tidak diedit', async () => {
    await updateCan(can.id, { owner_name: 'Baru' }, actor);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ ownerWhatsapp: can.ownerWhatsapp }));
  });
});
