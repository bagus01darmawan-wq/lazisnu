const mockProcessor = jest.fn();
jest.mock('bullmq', () => ({ Worker: jest.fn().mockImplementation((_name, processor) => { mockProcessor.mockImplementation(processor); return { on: jest.fn() }; }) }));
jest.mock('../../config/redis', () => ({ redisConnection: {} }));
jest.mock('../../config/env', () => ({ config: {} }));
jest.mock('../../config/database', () => ({ db: {} }));
jest.mock('../../config/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));
jest.mock('../whatsapp', () => ({ sendWhatsAppNotificationSync: jest.fn(), buildCollectionMessage: jest.fn() }));
import '../../workers/whatsapp.worker';
import { sendWhatsAppNotificationSync } from '../whatsapp';

test('legacy staff WhatsApp job is skipped without sending', async () => {
  const result = await mockProcessor({ id: 'legacy', name: 'send-text', data: { phone: '628123456789', body: 'pengingat' } });
  expect(result).toEqual({ status: 'SKIPPED', reason: 'staff_push_only' });
  expect(sendWhatsAppNotificationSync).not.toHaveBeenCalled();
});
