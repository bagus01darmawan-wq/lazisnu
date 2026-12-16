const mockProcessor = jest.fn();
const mockSync = jest.fn().mockResolvedValue({ message_id: 'wa-uji', status: 'SENT' });
jest.mock('bullmq', () => ({
  Worker: jest.fn().mockImplementation((_name: string, processor: unknown) => {
    mockProcessor.mockImplementation(processor as (...args: unknown[]) => unknown);
    return { on: jest.fn() };
  }),
}));
jest.mock('../../config/redis', () => ({ redisConnection: {} }));
jest.mock('../../config/env', () => ({
  config: {
    get NODE_ENV() {
      return (globalThis as { __gw11WorkerEnv?: string }).__gw11WorkerEnv;
    },
  },
}));
jest.mock('../../config/database', () => ({ db: {} }));
jest.mock('../../config/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));
jest.mock('../whatsapp', () => ({
  gatewayRequestId: () => '00000000-0000-4000-8000-000000000099',
  prepareGatewayNotification: jest.fn(),
  sendWhatsAppNotificationSync: (...args: unknown[]) => mockSync(...args),
}));

import '../../workers/whatsapp.worker';

describe('gerbang jalur provider langsung pada worker (GW-11)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSync.mockResolvedValue({ message_id: 'wa-uji', status: 'SENT' });
  });

  const job = {
    id: 'job-uji',
    name: 'send-notification',
    timestamp: Date.now(),
    data: {
      phone: '081234567890',
      ownerName: 'Pemilik Uji',
      nominal: '50000',
      officerName: 'Petugas Uji',
      collectionId: 'collection-uji',
      collectedAt: '2026-12-10T11:00:00.000Z',
    },
  };

  it('production menolak jalur langsung bila gateway tidak dikonfigurasi', async () => {
    (globalThis as { __gw11WorkerEnv?: string }).__gw11WorkerEnv = 'production';
    await expect(mockProcessor(job)).rejects.toThrow('Gateway WhatsApp belum dikonfigurasi');
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('staging menolak jalur langsung bila gateway tidak dikonfigurasi', async () => {
    (globalThis as { __gw11WorkerEnv?: string }).__gw11WorkerEnv = 'staging';
    await expect(mockProcessor(job)).rejects.toThrow('Gateway WhatsApp belum dikonfigurasi');
    expect(mockSync).not.toHaveBeenCalled();
  });

  it('test tetap memakai jalur langsung yang dimock', async () => {
    (globalThis as { __gw11WorkerEnv?: string }).__gw11WorkerEnv = 'test';
    await expect(mockProcessor(job)).resolves.toEqual({ message_id: 'wa-uji', status: 'SENT' });
    expect(mockSync).toHaveBeenCalledTimes(1);
  });
});
