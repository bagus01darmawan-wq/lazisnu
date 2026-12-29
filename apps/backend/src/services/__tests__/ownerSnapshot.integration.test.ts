/** Opt-in only: disposable local PostgreSQL and Redis, no real provider. */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import * as schema from '../../database/schema';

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

const integration = process.env.RUN_OWNER_COMBINED_INTEGRATION === '1' ? describe : describe.skip;
integration('snapshot job dan edit profil dengan database dan Redis terisolasi', () => {
  const originalFetch = global.fetch;
  let database: typeof import('../../config/database');
  let redis: typeof import('../../config/redis');
  let queues: typeof import('../queues');
  let worker: typeof import('../../workers/whatsapp.worker');
  let service: typeof import('../canService');
  let prepare: jest.Mock;
  const districtId = randomUUID();
  const branchId = randomUUID();
  const userId = randomUUID();
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const actor = { role: 'ADMIN_RANTING' as const, branchId, userId };
  let canId: string | undefined;

  beforeAll(async () => {
    let pgUrl: URL, redisUrl: URL;
    try { pgUrl = new URL(process.env.DATABASE_URL || ''); redisUrl = new URL(process.env.REDIS_URL || ''); }
    catch { throw new Error('URL layanan uji tidak valid'); }
    const local = (url: URL) => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.search && !url.hash;
    if (!local(pgUrl) || !['postgres:', 'postgresql:'].includes(pgUrl.protocol) || pgUrl.pathname !== '/lazisnu_owner_integration' ||
        !local(redisUrl) || redisUrl.protocol !== 'redis:' || redisUrl.pathname !== '/15') {
      throw new Error('Ditolak: wajib PostgreSQL dan Redis lokal khusus untuk uji integrasi');
    }
    database = require('../../config/database') as typeof import('../../config/database');
    redis = await import('../../config/redis.js');
    service = await import('../canService.js');
    queues = await import('../queues.js');
    prepare = (await import('../whatsapp.js')).prepareGatewayNotification as jest.Mock;
    await queues.whatsappQueue.pause();
    worker = require('../../workers/whatsapp.worker') as typeof import('../../workers/whatsapp.worker');
    global.fetch = jest.fn(async () => ({ status: 202 })) as any;
    await database.db.insert(schema.districts).values({ id: districtId, code: `SI${tag}`, name: 'Uji snapshot', regionCode: '33' });
    await database.db.insert(schema.branches).values({ id: branchId, districtId, code: `SB${tag}`, name: 'Uji snapshot' });
    await database.db.insert(schema.users).values({ id: userId, branchId, email: `${tag}@example.invalid`, passwordHash: 'test-only', fullName: 'Uji snapshot', phone: `TEST-${tag}`, role: 'ADMIN_RANTING' });
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    if (worker) await worker.whatsappWorker.close();
    if (queues) await queues.whatsappQueue.close();
    if (redis) await redis.disconnectRedis();
    if (database) {
      try {
        if (canId) {
          await database.db.delete(schema.canStateHistory).where(eq(schema.canStateHistory.canId, canId));
          await database.db.delete(schema.cans).where(eq(schema.cans.id, canId));
        }
        await database.db.delete(schema.users).where(eq(schema.users.id, userId));
        await database.db.delete(schema.branches).where(eq(schema.branches.id, branchId));
        await database.db.delete(schema.districts).where(eq(schema.districts.id, districtId));
      } finally { await database.closeDbConnection(); }
    }
  });

  it('edit sebelum dan setelah pembacaan, job menunggu, dan retry mempertahankan snapshot', async () => {
    const created = await service.createCan({ owner_name: 'Uji', owner_whatsapp: '081111111111', qr_code: `SNAP-${tag}` }, actor);
    canId = created.id;
    // Edit sebelum pembacaan seharusnya memengaruhi nomor untuk job baru.
    await service.updateCan(canId, { owner_whatsapp: '082222222222' }, actor);
    const readBeforeEnqueue = await database.db.query.cans.findFirst({ where: eq(schema.cans.id, canId) });
    expect(readBeforeEnqueue?.ownerWhatsapp).toBe('082222222222');
    // Edit setelah pembacaan tetapi sebelum enqueue tidak mengubah nilai snapshot di memori.
    await service.updateCan(canId, { owner_whatsapp: '083333333333' }, actor);
    const job = await queues.addWhatsAppJob({
      phone: readBeforeEnqueue!.ownerWhatsapp,
      ownerName: 'Uji',
      nominal: 1000,
      officerName: 'Petugas',
      collectionId: `snap-${tag}`,
      branchId,
    });
    // Job sudah menunggu: perubahan berikutnya pun tidak boleh mengalihkannya.
    await service.updateCan(canId, { owner_whatsapp: '084444444444' }, actor);
    expect((await database.db.query.cans.findFirst({ where: eq(schema.cans.id, canId) }))?.ownerWhatsapp).toBe('084444444444');
    expect((await queues.whatsappQueue.getJob(job.id!))?.data.phone).toBe('082222222222');
    let editDuringRetry: Promise<unknown> | undefined;
    worker.whatsappWorker.on('failed', (failedJob) => {
      if (failedJob?.id === job.id) editDuringRetry = service.updateCan(canId!, { owner_whatsapp: '085555555555' }, actor);
    });
    prepare.mockRejectedValueOnce(new Error('Gateway tiruan gagal')).mockImplementationOnce(async () => {
      if (!editDuringRetry) throw new Error('Edit selama retry belum dimulai');
      await editDuringRetry;
      return { request_id: 'test', expires_at: Date.now() + 60_000 };
    });
    const completed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Retry tidak selesai tepat waktu')), 20000);
      worker.whatsappWorker.on('completed', (done) => { if (done.id === job.id) { clearTimeout(timer); resolve(); } });
    });
    await queues.whatsappQueue.resume();
    await completed;
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(prepare.mock.calls.map((call) => (call[2] as { phone: string }).phone)).toEqual(['082222222222', '082222222222']);
    expect((await database.db.query.cans.findFirst({ where: eq(schema.cans.id, canId!) }))?.ownerWhatsapp).toBe('085555555555');
  }, 30000);
});
