jest.mock('../../config/env', () => ({ config: {} }));
jest.mock('../whatsapp', () => ({ sendWhatsAppNotification: jest.fn() }));
import { missingWhatsappReason, type MissingWhatsappRecord } from '../waMonitorMissing';

const now = new Date('2026-12-09T12:00:00Z');
const base: MissingWhatsappRecord = {
  nominal: 1000n, submitSequence: 1, collectedAt: new Date('2026-12-09T00:00:01Z'),
  correctedAt: null, submittedAt: now, recipientPhoneSnapshot: '081234567890', ownerWhatsapp: '081234567890',
};

describe('klasifikasi transaksi tanpa catatan WA hanya untuk pemantauan', () => {
  it('tidak menganggap ketiadaan catatan sebagai bukti job belum dibuat', () => {
    expect(missingWhatsappReason(base, now)).toBe('no_record');
  });
  it('menandai Rp0 tanpa meminta pesan, termasuk koreksi', () => {
    expect(missingWhatsappReason({ ...base, nominal: 0n, submitSequence: 2 }, now)).toBe('zero_amount');
  });
  it('memakai snapshot kosong dan tidak menggantikannya dengan profil baru', () => {
    expect(missingWhatsappReason({ ...base, recipientPhoneSnapshot: '', ownerWhatsapp: '081234567890' }, now)).toBe('invalid_phone');
    expect(missingWhatsappReason({ ...base, recipientPhoneSnapshot: null }, now)).toBe('no_record');
  });
  it('memakai batas 24 jam penjemputan dan waktu koreksi masing-masing', () => {
    const old = new Date('2026-12-08T12:00:00Z');
    expect(missingWhatsappReason({ ...base, collectedAt: old }, now)).toBe('expired');
    expect(missingWhatsappReason({ ...base, collectedAt: old, submitSequence: 2, correctedAt: now }, now)).toBe('no_record');
    expect(missingWhatsappReason({ ...base, collectedAt: old, submitSequence: 2, correctedAt: old }, now)).toBe('expired');
  });
});
