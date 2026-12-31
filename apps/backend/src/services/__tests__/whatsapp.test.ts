const mockAddWhatsAppJob = jest.fn();
jest.mock('../queues', () => ({
  addWhatsAppJob: (...args: unknown[]) => mockAddWhatsAppJob(...args),
  whatsappQueue: { getJob: jest.fn() },
}));
jest.mock('../../config/env', () => ({
  config: {
    get WA_GATEWAY_QUEUE_URL() {
      return (globalThis as { __waUrl?: string }).__waUrl;
    },
    get WA_GATEWAY_QUEUE_TOKEN() {
      return (globalThis as { __waToken?: string }).__waToken;
    },
  },
}));
jest.mock('../../config/database', () => ({
  db: { query: { notifications: { findFirst: jest.fn() } } },
}));
jest.mock('../../config/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

import { buildCollectionMessage, buildOtpMessage, sendWhatsAppNotification } from '../whatsapp';
import * as whatsappModule from '../whatsapp';

describe('whatsapp hanya gateway Baileys (D-32)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis as { __waUrl?: string }).__waUrl = undefined;
    (globalThis as { __waToken?: string }).__waToken = undefined;
  });

  it('tidak lagi mengekspos fungsi pengirim provider langsung lama', () => {
    // D-32: Fonnte dan Meta Graph dihapus sampai ke akar — jangan dihidupkan lagi.
    const exported = whatsappModule as unknown as Record<string, unknown>;
    expect(exported.sendWhatsAppNotificationSync).toBeUndefined();
    expect(exported.sendTemplateMessage).toBeUndefined();
    expect(exported.sendOtpMessage).toBeUndefined();
    expect(exported.isOtpDirectProviderConfigured).toBeUndefined();
  });

  it('menolak antrean notifikasi bila gateway belum dikonfigurasi', async () => {
    await expect(
      sendWhatsAppNotification('081234567890', 'Pemilik Uji', 50000, 'Petugas Uji', {
        collectionId: 'collection-1',
        branchId: '00000000-0000-4000-8000-000000000003',
      }),
    ).rejects.toThrow('Gateway WhatsApp belum dikonfigurasi');
    expect(mockAddWhatsAppJob).not.toHaveBeenCalled();
  });

  it('template ucapan memuat petunjuk BERHENTI dan catatan resubmit', () => {
    const normal = buildCollectionMessage('Pemilik Uji', 50000, 'Petugas Uji', '2026-12-04T08:00:00.000Z', false, 'Ranting Uji');
    expect(normal).toContain('Untuk berhenti menerima pesan dari ranting ini, balas BERHENTI.');
    expect(normal).not.toContain('menggantikan pesan sebelumnya');

    const correction = buildCollectionMessage('Pemilik Uji', 50000, 'Petugas Uji', '2026-12-04T08:00:00.000Z', true, 'Ranting Uji');
    expect(correction).toContain('Pesan ini menggantikan pesan sebelumnya sebagai data yang berlaku.');
  });

  it('pesan OTP memuat kode dan peringatan kerahasiaan', () => {
    const message = buildOtpMessage('123456');
    expect(message).toContain('*123456*');
    expect(message).toContain('JANGAN berikan kode ini');
  });
});
