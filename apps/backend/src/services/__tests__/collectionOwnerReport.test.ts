import { getCollectionDetail } from '../collectionReportService';
import { db } from '../../config/database';

jest.mock('../../config/database', () => ({
  db: { query: { collections: { findFirst: jest.fn() }, notifications: { findFirst: jest.fn() } } },
}));

describe('nomor pemilik pada laporan', () => {
  it('menggunakan WhatsApp walau kolom lama berbeda', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValue({
      id: 'c1', nominal: '1000',
      can: { qrCode: 'QR', ownerName: 'Pemilik', ownerAddress: '', ownerPhone: '081111111111', ownerWhatsapp: '082222222222', branch: { name: 'Ranting', district: { name: 'MWC' } } },
      officer: { fullName: 'Petugas' },
    });
    (db.query.notifications.findFirst as jest.Mock).mockResolvedValue(null);
    expect(await getCollectionDetail('c1')).toMatchObject({ can: { owner_whatsapp: '082222222222' } });
  });
});
