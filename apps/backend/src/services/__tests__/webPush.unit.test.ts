import { randomBytes } from 'node:crypto';

const mockConfig: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
} = {};
const mockSetVapidDetails = jest.fn();
const mockSendNotification = jest.fn();

jest.mock('../../config/env', () => ({ config: mockConfig }));
jest.mock('web-push', () => ({
  setVapidDetails: (...args: unknown[]) => mockSetVapidDetails(...args),
  sendNotification: (...args: unknown[]) => mockSendNotification(...args),
}));

import {
  getWebPushConfig,
  normalizePushEndpoint,
  normalizeWebPushSubscription,
  sendWebPushToSubscription,
} from '../webPush';

const validKeys = () => ({
  p256dh: randomBytes(65).toString('base64url'),
  auth: randomBytes(16).toString('base64url'),
});
const endpoint = 'https://fcm.googleapis.com/fcm/send/fixture-token';

beforeEach(() => {
  jest.clearAllMocks();
  delete mockConfig.VAPID_PUBLIC_KEY;
  delete mockConfig.VAPID_PRIVATE_KEY;
  delete mockConfig.VAPID_SUBJECT;
  mockSendNotification.mockResolvedValue({ statusCode: 201 });
});

describe('konfigurasi VAPID', () => {
  test('nonaktif bila kunci belum diisi, aktif hanya bila pasangan lengkap', () => {
    expect(getWebPushConfig()).toEqual({ enabled: false, public_key: null });
    mockConfig.VAPID_PUBLIC_KEY = 'public-fixture';
    expect(getWebPushConfig()).toEqual({ enabled: false, public_key: null });
    mockConfig.VAPID_PRIVATE_KEY = 'private-fixture';
    expect(getWebPushConfig()).toEqual({ enabled: true, public_key: 'public-fixture' });
  });
});

describe('validasi endpoint langganan (anti-SSRF)', () => {
  test('menerima endpoint HTTPS publik yang lazim dipakai push service', () => {
    for (const value of [
      'https://fcm.googleapis.com/fcm/send/abc123',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
      'https://web.push.apple.com/QB1abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      expect(normalizePushEndpoint(value)).toBe(value);
    }
  });

  test.each([
    ['http://fcm.googleapis.com/fcm/send/abc', 'bukan HTTPS'],
    ['https://localhost/push', 'localhost'],
    ['https://app.localhost/push', 'subdomain localhost'],
    ['https://printer.local/push', 'domain .local'],
    ['https://service.internal/push', 'domain .internal'],
    ['https://127.0.0.1/push', 'IP loopback'],
    ['https://10.0.0.5/push', 'IP privat'],
    ['https://192.168.1.20/push', 'IP privat'],
    ['https://[::1]/push', 'IPv6 literal'],
    ['https://user:pass@fcm.googleapis.com/push', 'kredensial URL'],
    ['https://fcm.googleapis.com:8443/push', 'port non-standar'],
    ['https://intranet/push', 'host tanpa domain'],
    ['bukan-url', 'bukan URL'],
    ['', 'kosong'],
    [`https://fcm.googleapis.com/${'a'.repeat(2048)}`, 'terlalu panjang'],
  ])('menolak %s (%s)', (endpointValue) => {
    expect(() => normalizePushEndpoint(endpointValue)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });
});

describe('normalisasi kunci langganan', () => {
  test('menerima kunci p256dh 65 byte dan auth 16 byte, membuang padding', () => {
    const keys = validKeys();
    const result = normalizeWebPushSubscription({
      endpoint,
      keys: { p256dh: keys.p256dh + '=', auth: keys.auth + '==' },
    });
    expect(result).toEqual({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
  });

  test.each([
    ['p256dh terlalu pendek', { p256dh: randomBytes(64).toString('base64url'), auth: randomBytes(16).toString('base64url') }],
    ['p256dh bukan base64url', { p256dh: '!'.repeat(87), auth: randomBytes(16).toString('base64url') }],
    ['auth terlalu panjang', { p256dh: randomBytes(65).toString('base64url'), auth: randomBytes(32).toString('base64url') }],
    ['auth kosong', { p256dh: randomBytes(65).toString('base64url'), auth: '' }],
  ])('menolak %s', (_label, keys) => {
    expect(() => normalizeWebPushSubscription({ endpoint, keys })).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });
});

describe('pengiriman Web Push', () => {
  const subscription = () => ({ endpoint, ...validKeys() });
  const payload = {
    title: 'Pemberitahuan Lazisnu',
    body: 'Buka aplikasi untuk melihat pemberitahuan.',
    data: { template: 'BA_SIAP', entity: 'e1', recipient_user_id: 'u1' },
  };

  test('tanpa kunci VAPID tidak memanggil web-push', async () => {
    await expect(sendWebPushToSubscription(subscription(), payload)).resolves.toEqual({
      success: false,
      error: 'Web Push tidak dikonfigurasi',
    });
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  test('mengirim payload JSON dengan VAPID, TTL, dan urgency tinggi', async () => {
    mockConfig.VAPID_PUBLIC_KEY = 'public-fixture';
    mockConfig.VAPID_PRIVATE_KEY = 'private-fixture';
    const sub = subscription();
    await expect(sendWebPushToSubscription(sub, payload)).resolves.toEqual({ success: true });
    expect(mockSetVapidDetails).toHaveBeenCalledWith('mailto:admin@lazisnu.local', 'public-fixture', 'private-fixture');
    expect(mockSendNotification).toHaveBeenCalledWith(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: 86_400, urgency: 'high' },
    );
  });

  test('memakai VAPID_SUBJECT bila diisi', async () => {
    mockConfig.VAPID_PUBLIC_KEY = 'public-fixture';
    mockConfig.VAPID_PRIVATE_KEY = 'private-fixture';
    mockConfig.VAPID_SUBJECT = 'https://lazisnu.example.id';
    await sendWebPushToSubscription(subscription(), payload);
    expect(mockSetVapidDetails).toHaveBeenCalledWith('https://lazisnu.example.id', 'public-fixture', 'private-fixture');
  });

  test.each([404, 410])('status %s ditandai gone untuk pemangkasan langganan', async (statusCode) => {
    mockConfig.VAPID_PUBLIC_KEY = 'public-fixture';
    mockConfig.VAPID_PRIVATE_KEY = 'private-fixture';
    mockSendNotification.mockRejectedValueOnce(Object.assign(new Error('expired'), { statusCode }));
    await expect(sendWebPushToSubscription(subscription(), payload)).resolves.toMatchObject({
      success: false, statusCode, gone: true,
    });
  });

  test('kegagalan lain tidak melempar dan gone=false', async () => {
    mockConfig.VAPID_PUBLIC_KEY = 'public-fixture';
    mockConfig.VAPID_PRIVATE_KEY = 'private-fixture';
    mockSendNotification.mockRejectedValueOnce(Object.assign(new Error('rate limited'), { statusCode: 429 }));
    await expect(sendWebPushToSubscription(subscription(), payload)).resolves.toMatchObject({
      success: false, statusCode: 429, gone: false,
    });
  });
});
