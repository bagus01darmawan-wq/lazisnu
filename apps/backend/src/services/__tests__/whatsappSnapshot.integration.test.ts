/** Opt-in only: temporary local Redis, dedicated DB 15, synthetic jobs. */
const mockPrepareGatewayNotification = jest.fn();
jest.mock('../../config/env', () => {
  const actual = jest.requireActual('../../config/env');
  return {
    ...actual,
    config: {
      ...actual.config,
      WA_GATEWAY_QUEUE_URL: 'https://gw.test',
      WA_GATEWAY_QUEUE_TOKEN: 'a'.repeat(43),
    },
  };
});
jest.mock('../whatsapp', () => ({
  gatewayRequestId: (jobId: string) => `test-${jobId}`,
  prepareGatewayNotification: (...args: unknown[]) => mockPrepareGatewayNotification(...args),
}));
jest.mock('../../config/logger', () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

const enabled = process.env.RUN_OWNER_REDIS_INTEGRATION === '1';
const integration = enabled ? describe : describe.skip;

integration('snapshot job WhatsApp melalui Redis terisolasi', () => {
  const originalFetch = global.fetch;
  let queues: typeof import('../queues');
  let worker: typeof import('../../workers/whatsapp.worker');
  let redis: typeof import('../../config/redis');

  beforeAll(async () => {
    let url: URL;
    try { url = new URL(process.env.REDIS_URL || ''); }
    catch { throw new Error('REDIS_URL uji tidak valid'); }
    if (url.protocol !== 'redis:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
        url.pathname !== '/15' || url.search || url.hash) {
      throw new Error('Ditolak: wajib Redis lokal khusus DB 15 tanpa parameter URL');
    }
    queues = await import('../queues.js');
    redis = await import('../../config/redis.js');
    await queues.whatsappQueue.pause();
    worker = require('../../workers/whatsapp.worker') as typeof import('../../workers/whatsapp.worker');
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    if (worker) await worker.whatsappWorker.close();
    if (queues) await queues.whatsappQueue.close();
    if (redis) await redis.disconnectRedis();
  });

  it('job yang sudah masuk mempertahankan tujuan setelah perubahan profil dan retry', async () => {
    mockPrepareGatewayNotification.mockResolvedValue({
      request_id: 'test',
      expires_at: Date.now() + 60_000,
    });
    global.fetch = jest.fn()
      .mockRejectedValueOnce(new Error('Gateway tiruan gagal'))
      .mockResolvedValue({ status: 202 }) as any;
    let profilePhone = '081111111111';
    const job = await queues.addWhatsAppJob({
      phone: profilePhone,
      ownerName: 'Uji',
      nominal: 1000,
      officerName: 'Petugas',
      collectionId: 'integration-snapshot',
      branchId: '00000000-0000-4000-8000-000000000003',
    });
    profilePhone = '082222222222';
    expect((await queues.whatsappQueue.getJob(job.id!))?.data.phone).not.toBe(profilePhone);
    const completed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Retry tidak selesai tepat waktu')), 20000);
      worker.whatsappWorker.on('completed', (done) => {
        if (done.id === job.id) { clearTimeout(timer); resolve(); }
      });
    });
    await queues.whatsappQueue.resume();
    await completed;
    expect(mockPrepareGatewayNotification).toHaveBeenCalledTimes(2);
    expect(mockPrepareGatewayNotification.mock.calls.map((call) => (call[2] as { phone: string }).phone))
      .toEqual(['081111111111', '081111111111']);
  }, 30000);
});
