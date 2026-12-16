import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { cleanScopedFailedJobs } from '../../services/waMonitorQueue';

// CI memakai Redis service lokal. Di perangkat, tes ini hanya berjalan bila
// socket Redis uji terisolasi diberikan secara eksplisit.
const socket = process.env.GW11_TEST_REDIS_SOCKET;
const ciUrl = process.env.CI ? process.env.REDIS_URL : undefined;
const enabled = Boolean(socket || ciUrl);
const suite = enabled ? describe : describe.skip;
const branchA = '11111111-1111-4111-8111-111111111111';
const branchB = '22222222-2222-4222-8222-222222222222';

suite('pembersihan antrean gagal per kecamatan di Redis terisolasi', () => {
  let redis: Redis;
  let queue: Queue;

  beforeAll(async () => {
    if (socket) {
      if (!socket.startsWith('/tmp/opencode/gw11-redis-isolated/')) throw new Error('Socket uji tidak aman');
      redis = new Redis({ path: socket, maxRetriesPerRequest: null });
    } else {
      const url = new URL(ciUrl!);
      if (!['localhost', '127.0.0.1', '::1'].includes(url.hostname)) throw new Error('Redis CI harus loopback');
      redis = new Redis(ciUrl!, { maxRetriesPerRequest: null });
    }
    queue = new Queue(`gw11-test-${randomUUID()}`, { connection: redis });
    await queue.waitUntilReady();
  });

  afterAll(async () => {
    if (queue) {
      const client = redis;
      await client.del(queue.toKey('job-terkunci:lock'));
      await queue.obliterate();
      await queue.close();
    }
    if (redis) await redis.quit();
  });

  async function failedJob(id: string, data: Record<string, unknown>) {
    const job = await queue.add('send-notification', data, { jobId: id });
    const client = redis;
    await client.lrem(queue.toKey('wait'), 0, id);
    await client.zadd(queue.toKey('failed'), Date.now(), id);
    return job;
  }

  it('hanya menghapus job gagal milik wilayah sendiri dan melewati job khusus/terkunci', async () => {
    await failedJob('job-sendiri', { branchId: branchA });
    await failedJob('job-lain', { branchId: branchB });
    await failedJob('job-tanpa-ranting', {});
    await failedJob('job-terkunci', { branchId: branchA });
    await failedJob('job-berinduk', { branchId: branchA });
    await failedJob('job.id-khusus', { branchId: branchA });
    const client = redis;
    await client.set(queue.toKey('job-terkunci:lock'), 'lock-uji');
    await client.hset(queue.toKey('job-berinduk'), 'parentKey', 'induk-uji');

    const result = await cleanScopedFailedJobs(queue, [branchA]);

    expect(result).toEqual({ removed: 1, skipped: 3, truncated: false });
    expect(await queue.getJob('job-sendiri')).toBeUndefined();
    expect(await queue.getJob('job-lain')).toBeDefined();
    expect(await queue.getJob('job-tanpa-ranting')).toBeDefined();
    expect(await queue.getJob('job-terkunci')).toBeDefined();
    expect(await queue.getJob('job-berinduk')).toBeDefined();
    expect(await queue.getJob('job.id-khusus')).toBeDefined();
  });

  it('tidak menghapus job yang berubah dari gagal menjadi menunggu sebelum pembersihan', async () => {
    await failedJob('job-berubah', { branchId: branchA });
    const client = redis;
    const racingQueue = {
      getBackend: queue.getBackend.bind(queue),
      toKey: queue.toKey.bind(queue),
      async getFailed(start: number, end: number) {
        const jobs = await queue.getFailed(start, end);
        await client.zrem(queue.toKey('failed'), 'job-berubah');
        await client.lpush(queue.toKey('wait'), 'job-berubah');
        return jobs.filter((job) => job.id === 'job-berubah');
      },
    } as unknown as Queue;

    const result = await cleanScopedFailedJobs(racingQueue, [branchA]);

    expect(result).toEqual({ removed: 0, skipped: 1, truncated: false });
    expect(await queue.getJob('job-berubah')).toBeDefined();
    expect(await client.lrange(queue.toKey('wait'), 0, -1)).toContain('job-berubah');
  });

  it('tidak menghapus job yang berpindah wilayah setelah daftar dibaca', async () => {
    await failedJob('job-pindah', { branchId: branchA });
    const racingQueue = {
      getBackend: queue.getBackend.bind(queue),
      toKey: queue.toKey.bind(queue),
      async getFailed(start: number, end: number) {
        const jobs = await queue.getFailed(start, end);
        await redis.hset(queue.toKey('job-pindah'), 'data', JSON.stringify({ branchId: branchB }));
        return jobs.filter((job) => job.id === 'job-pindah');
      },
    } as unknown as Queue;

    const result = await cleanScopedFailedJobs(racingQueue, [branchA]);

    expect(result).toEqual({ removed: 0, skipped: 1, truncated: false });
    expect(await queue.getJob('job-pindah')).toBeDefined();
  });
});
