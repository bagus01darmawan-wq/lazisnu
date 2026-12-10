import { dispatchNotif } from '../notifications';
import { sendFCMToDevice } from '../fcm';
import { insertActivityLog } from '../auditLogService';

jest.mock('../../config/database', () => ({ db: { insert: jest.fn(() => ({ values: jest.fn().mockResolvedValue(undefined) })) } }));
jest.mock('../fcm', () => ({ sendFCMToDevice: jest.fn() }));
jest.mock('../auditLogService', () => ({ insertActivityLog: jest.fn().mockResolvedValue(undefined) }));

const push = sendFCMToDevice as jest.Mock;
const audit = insertActivityLog as jest.Mock;
const recipient = { userId: 'user', phone: '628123456789', fullName: 'Staf' };
const input = { template: 'PENGINGAT_H3' as const, text: { title: 'Pengingat', body: 'Tugas' }, entityId: 'entity' };

beforeEach(() => { push.mockReset(); audit.mockClear(); });

test('sends app push and records no WhatsApp request', async () => {
  push.mockResolvedValue({ success: true });
  const result = await dispatchNotif({ ...input, recipients: [{ ...recipient, fcmToken: 'token' }] });
  expect(result).toEqual({ push_ok: 1, push_fail: 0, wa_queued: 0, skipped: 0 });
  expect(push).toHaveBeenCalledTimes(1);
  expect(push).toHaveBeenCalledWith({
    fcmToken: 'token', title: 'Pemberitahuan Lazisnu', body: 'Buka aplikasi untuk melihat pemberitahuan.',
    data: { recipient_user_id: recipient.userId, template: input.template, entity: input.entityId },
  });
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ newData: expect.objectContaining({ wa_queued: 0 }) }));
});

test('missing token or unsuccessful push never queues WhatsApp', async () => {
  push.mockResolvedValue({ success: false });
  const result = await dispatchNotif({ ...input, recipients: [{ ...recipient, fcmToken: null }, { ...recipient, fcmToken: 'token' }] });
  expect(result).toEqual({ push_ok: 0, push_fail: 1, wa_queued: 0, skipped: 1 });
  expect(push).toHaveBeenCalledTimes(1);
});

test('push exception is reported without interrupting other recipients', async () => {
  push.mockRejectedValueOnce(new Error('FCM unavailable')).mockResolvedValueOnce({ success: true });
  const result = await dispatchNotif({ ...input, recipients: [{ ...recipient, fcmToken: 'first' }, { ...recipient, fcmToken: 'second' }] });
  expect(result).toEqual({ push_ok: 1, push_fail: 1, wa_queued: 0, skipped: 0 });
});
