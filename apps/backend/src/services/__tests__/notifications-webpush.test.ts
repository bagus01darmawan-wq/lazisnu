import { dispatchNotif } from '../notifications';
import { sendFCMToDevice } from '../fcm';
import { getWebPushConfig, sendWebPushToSubscription } from '../webPush';
import {
  deleteWebPushSubscriptionByEndpoint,
  listWebPushSubscriptionsByUsers,
} from '../webPushSubscriptions';
import { insertActivityLog } from '../auditLogService';

jest.mock('../../config/database', () => ({
  db: { insert: jest.fn(() => ({ values: jest.fn().mockResolvedValue(undefined) })) },
}));
jest.mock('../fcm', () => ({ sendFCMToDevice: jest.fn() }));
jest.mock('../webPush', () => ({
  getWebPushConfig: jest.fn(),
  sendWebPushToSubscription: jest.fn(),
}));
jest.mock('../webPushSubscriptions', () => ({
  listWebPushSubscriptionsByUsers: jest.fn(),
  deleteWebPushSubscriptionByEndpoint: jest.fn(),
}));
jest.mock('../auditLogService', () => ({ insertActivityLog: jest.fn().mockResolvedValue(undefined) }));

const fcm = sendFCMToDevice as jest.Mock;
const config = getWebPushConfig as jest.Mock;
const sendWebPush = sendWebPushToSubscription as jest.Mock;
const listSubscriptions = listWebPushSubscriptionsByUsers as jest.Mock;
const deleteByEndpoint = deleteWebPushSubscriptionByEndpoint as jest.Mock;
const audit = insertActivityLog as jest.Mock;
const input = { template: 'BA_SIAP' as const, text: { title: 'BA siap', body: 'BA siap diunduh' }, entityId: 'entity-1' };
const recipient = { userId: 'user-a', phone: '628123456789', fullName: 'Staf' };
const subscription = {
  id: 'sub-1', userId: 'user-a', endpoint: 'https://fcm.googleapis.com/fcm/send/a',
  p256dh: 'p256dh', auth: 'auth', userAgent: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  fcm.mockResolvedValue({ success: true });
  config.mockReturnValue({ enabled: true, public_key: 'public' });
  sendWebPush.mockResolvedValue({ success: true });
  listSubscriptions.mockResolvedValue(new Map([['user-a', [subscription]]]));
  deleteByEndpoint.mockResolvedValue(true);
});

test('mengirim ke FCM Android dan semua langganan browser milik penerima', async () => {
  const second = { ...subscription, id: 'sub-2', endpoint: 'https://fcm.googleapis.com/fcm/send/b' };
  listSubscriptions.mockResolvedValue(new Map([['user-a', [subscription, second]]]));
  const result = await dispatchNotif({
    ...input,
    recipients: [{ ...recipient, fcmToken: 'fcm-a' }],
  });
  expect(result).toEqual({ push_ok: 3, push_fail: 0, wa_queued: 0, skipped: 0 });
  expect(fcm).toHaveBeenCalledTimes(1);
  expect(sendWebPush).toHaveBeenCalledTimes(2);
  expect(sendWebPush).toHaveBeenCalledWith(subscription, {
    title: 'Pemberitahuan Lazisnu',
    body: 'Buka aplikasi untuk melihat pemberitahuan.',
    data: { template: input.template, entity: input.entityId, recipient_user_id: recipient.userId },
  });
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({
    newData: expect.objectContaining({ wa_queued: 0, push_ok: 3 }),
  }));
});

test('penerima tanpa token FCM tetap menerima Web Push dan tidak dihitung skipped', async () => {
  const result = await dispatchNotif({
    ...input,
    recipients: [{ ...recipient, fcmToken: null }],
  });
  expect(result).toEqual({ push_ok: 1, push_fail: 0, wa_queued: 0, skipped: 0 });
  expect(fcm).not.toHaveBeenCalled();
  expect(sendWebPush).toHaveBeenCalledTimes(1);
});

test('langganan kedaluwarsa 410 dihapus otomatis dan kegagalan tidak menggagalkan tugas', async () => {
  sendWebPush.mockResolvedValue({ success: false, gone: true, statusCode: 410 });
  const result = await dispatchNotif({
    ...input,
    recipients: [{ ...recipient, fcmToken: null }],
  });
  expect(result).toEqual({ push_ok: 0, push_fail: 1, wa_queued: 0, skipped: 0 });
  expect(deleteByEndpoint).toHaveBeenCalledWith(subscription.endpoint);
});

test('tanpa langganan dan tanpa token dihitung skipped; Web Push nonaktif tidak membaca langganan', async () => {
  config.mockReturnValue({ enabled: false, public_key: null });
  const result = await dispatchNotif({
    ...input,
    recipients: [{ ...recipient, fcmToken: null }],
  });
  expect(result).toEqual({ push_ok: 0, push_fail: 0, wa_queued: 0, skipped: 1 });
  expect(listSubscriptions).not.toHaveBeenCalled();
  expect(sendWebPush).not.toHaveBeenCalled();
});

test('kegagalan satu saluran tidak menghentikan saluran atau penerima lain', async () => {
  sendWebPush.mockRejectedValueOnce(new Error('push down'));
  fcm.mockResolvedValueOnce({ success: false });
  const result = await dispatchNotif({
    ...input,
    recipients: [{ ...recipient, fcmToken: 'fcm-a' }],
  });
  expect(result).toEqual({ push_ok: 0, push_fail: 2, wa_queued: 0, skipped: 0 });
});
