import { whatsappReportStatus, whatsappRetentionDeadline } from '../whatsappRetention';

describe('retensi riwayat WA tiga bulan kalender', () => {
  it('menghitung tiga bulan kalender, bukan selalu 90 hari', () => {
    expect(whatsappRetentionDeadline(new Date('2026-09-09T12:30:00Z')).toISOString()).toBe('2026-12-09T12:30:00.000Z');
    expect(whatsappRetentionDeadline(new Date('2026-01-31T12:30:00Z')).toISOString()).toBe('2026-04-30T12:30:00.000Z');
    expect(whatsappRetentionDeadline(new Date('2028-11-30T12:30:00Z')).toISOString()).toBe('2029-02-28T12:30:00.000Z');
    expect(whatsappRetentionDeadline(new Date('2027-11-30T12:30:00Z')).toISOString()).toBe('2028-02-29T12:30:00.000Z');
  });

  it('tidak menyebut riwayat lama yang hilang sebagai belum dikirim', () => {
    const now = new Date('2026-12-09T12:30:00Z');
    const old = new Date('2026-09-09T12:30:00Z');
    const recent = new Date('2026-11-01T12:30:00Z');
    expect(whatsappReportStatus(null, old, now)).toBe('HISTORY_UNAVAILABLE');
    expect(whatsappReportStatus(undefined, recent, now)).toBe('NO_RECORD');
    expect(whatsappReportStatus('SENT', old, now)).toBe('SENT');
    expect(whatsappReportStatus(null, null, now)).toBe('HISTORY_UNAVAILABLE');
    expect(whatsappReportStatus(null, new Date('2026-01-31T12:30:00Z'), new Date('2026-04-30T12:30:00Z'))).toBe('HISTORY_UNAVAILABLE');
  });
});
