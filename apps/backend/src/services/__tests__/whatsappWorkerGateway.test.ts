const mockProcessor = jest.fn();
const mockPrepare = jest.fn();
jest.mock('bullmq', () => ({
  Worker: jest.fn().mockImplementation((_name: string, processor: unknown) => {
    mockProcessor.mockImplementation(processor as (...args: unknown[]) => unknown);
    return { on: jest.fn() };
  }),
}));
jest.mock('../../config/redis', () => ({ redisConnection: {} }));
jest.mock('../../config/env', () => ({
  config: {
    NODE_ENV: 'test',
    get WA_GATEWAY_QUEUE_URL() {
      return (globalThis as { __gwWorkerUrl?: string }).__gwWorkerUrl;
    },
    get WA_GATEWAY_QUEUE_TOKEN() {
      return (globalThis as { __gwWorkerToken?: string }).__gwWorkerToken;
    },
  },
}));
jest.mock('../../config/database', () => ({ db: {} }));
jest.mock('../../config/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));
jest.mock('../whatsapp', () => ({
  gatewayRequestId: () => '00000000-0000-4000-8000-000000000099',
  prepareGatewayNotification: (...args: unknown[]) => mockPrepare(...args),
}));

import '../../workers/whatsapp.worker';

describe('worker WhatsApp hanya lewat gateway (D-32)', () => {
  const originalFetch = global.fetch;
  const branchId = '00000000-0000-4000-8000-000000000003';

  beforeEach(() => {
    jest.clearAllMocks();
    (globalThis as { __gwWorkerUrl?: string }).__gwWorkerUrl = 'https://gw.test';
    (globalThis as { __gwWorkerToken?: string }).__gwWorkerToken = 'a'.repeat(43);
    mockPrepare.mockResolvedValue({
      request_id: '00000000-0000-4000-8000-000000000099',
      expires_at: Date.now() + 60_000,
    });
    global.fetch = jest.fn(async () => ({ status: 202 })) as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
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
      branchId,
    },
  };

  it('menolak job bila gateway belum dikonfigurasi tanpa memanggil provider lain', async () => {
    (globalThis as { __gwWorkerUrl?: string }).__gwWorkerUrl = undefined;
    (globalThis as { __gwWorkerToken?: string }).__gwWorkerToken = undefined;

    await expect(mockProcessor(job)).rejects.toThrow('Gateway WhatsApp belum dikonfigurasi');
    expect(mockPrepare).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('menolak job tanpa branchId', async () => {
    await expect(mockProcessor({ ...job, data: { ...job.data, branchId: undefined } }))
      .rejects.toThrow('Gateway queue configuration or branch ID missing');
    expect(mockPrepare).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('mengirim job ke antrean gateway dengan request_id stabil', async () => {
    await expect(mockProcessor(job)).resolves.toEqual({
      status: 'QUEUED',
      request_id: '00000000-0000-4000-8000-000000000099',
    });
    expect(mockPrepare).toHaveBeenCalledWith(
      'job-uji',
      job.timestamp,
      expect.objectContaining({ phone: '081234567890', branchId }),
    );
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(String(url)).toBe(`https://gw.test/v1/branches/${branchId}/jobs`);
    expect(init).toMatchObject({
      method: 'POST',
      headers: {
        authorization: `Bearer ${'a'.repeat(43)}`,
        'content-type': 'application/json',
      },
    });
  });

  it('tidak mengirim payload kedaluwarsa ke gateway', async () => {
    mockPrepare.mockResolvedValue({
      request_id: '00000000-0000-4000-8000-000000000099',
      expires_at: Date.now() - 1,
    });

    await expect(mockProcessor(job)).resolves.toEqual({
      status: 'EXPIRED',
      request_id: '00000000-0000-4000-8000-000000000099',
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('melempar error saat gateway menolak job', async () => {
    global.fetch = jest.fn(async () => ({ status: 503 })) as any;

    await expect(mockProcessor(job)).rejects.toThrow('Gateway queue rejected request (HTTP 503)');
  });
});
