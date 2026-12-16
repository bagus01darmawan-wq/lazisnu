jest.mock('../../config/redis', () => {
  const store = new Map<string, { value: string; expiresAt?: number }>();
  const fake: Record<string, unknown> = {
    __store: store,
    async set(key: string, value: string, ...args: unknown[]) {
      let expiresAt: number | undefined;
      const exIndex = args.indexOf('EX');
      if (exIndex >= 0) expiresAt = Date.now() + Number(args[exIndex + 1]) * 1000;
      store.set(key, { value: String(value), expiresAt });
      return 'OK';
    },
    async get(key: string) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && entry.expiresAt <= Date.now()) { store.delete(key); return null; }
      return entry.value;
    },
    async del(...keys: string[]) {
      let removed = 0;
      for (const key of keys) if (store.delete(key)) removed += 1;
      return removed;
    },
    async incr(key: string) {
      const current = parseInt((await (fake.get as (k: string) => Promise<string | null>)(key)) || '0', 10) || 0;
      const next = current + 1;
      const old = store.get(key);
      store.set(key, { value: String(next), expiresAt: old?.expiresAt });
      return next;
    },
    async decr(key: string) {
      const current = parseInt((await (fake.get as (k: string) => Promise<string | null>)(key)) || '0', 10) || 0;
      const next = current - 1;
      const old = store.get(key);
      if (next <= 0) store.delete(key);
      else store.set(key, { value: String(next), expiresAt: old?.expiresAt });
      return next;
    },
    async expire(key: string, seconds: number) {
      const entry = store.get(key);
      if (!entry) return 0;
      entry.expiresAt = Date.now() + seconds * 1000;
      return 1;
    },
    async ttl(key: string) {
      const entry = store.get(key);
      if (!entry) return -2;
      if (!entry.expiresAt) return -1;
      return Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / 1000));
    },
    async eval(_script: string, _numKeys: number, ...args: string[]) {
      const [key1, key2, hash] = args;
      const value = await (fake.get as (k: string) => Promise<string | null>)(key1);
      if (value === null) return 0;
      if (value !== hash) return -1;
      await (fake.del as (...k: string[]) => Promise<number>)(key1);
      if (key2) await (fake.del as (...k: string[]) => Promise<number>)(key2);
      return 1;
    },
  };
  (globalThis as Record<string, unknown>).__otpFakeRedis = fake;
  return { getRedis: () => fake, redisConnection: fake };
});

import { otpService } from '../otp';

const fakeRedis = (globalThis as Record<string, any>).__otpFakeRedis as any;

beforeEach(() => {
  fakeRedis.__store.clear();
});

describe('otpService (GW-10)', () => {
  it('menyimpan hash, bukan kode plaintext, dengan kunci kanonis dan meta generasi', async () => {
    const result = await otpService.generateAndStore('081234567890');
    expect(result.success).toBe(true);
    expect(result.otp).toMatch(/^\d{6}$/);
    expect(result.canonicalPhone).toBe('6281234567890');
    const stored = await fakeRedis.get('otp:6281234567890');
    expect(stored).not.toBe(result.otp);
    expect(stored).toMatch(/^[a-f0-9]{64}$/);
    const meta = JSON.parse(await fakeRedis.get('otp:meta:6281234567890'));
    expect(meta.requestId).toBe(result.requestId);
  });

  it('verify mengonsumsi kode satu kali dan mengenali varian format nomor', async () => {
    const { otp } = await otpService.generateAndStore('081234567890');
    await expect(otpService.verify('6281234567890', otp)).resolves.toBe(true);
    await expect(otpService.verify('6281234567890', otp)).resolves.toBe(false);
  });

  it('kode salah tidak mengonsumsi kode yang benar', async () => {
    const { otp } = await otpService.generateAndStore('6281234567890');
    const wrong = otp === '000000' ? '111111' : '000000';
    await expect(otpService.verify('6281234567890', wrong)).resolves.toBe(false);
    await expect(otpService.verify('6281234567890', otp)).resolves.toBe(true);
  });

  it('fallback legacy plaintext satu kali pakai saat rollout', async () => {
    await fakeRedis.set('otp:081234567890', '123456', 'EX', 300);
    await expect(otpService.verify('081234567890', '123456')).resolves.toBe(true);
    await expect(fakeRedis.get('otp:081234567890')).resolves.toBeNull();
    await expect(otpService.verify('081234567890', '123456')).resolves.toBe(false);
  });

  it('cooldown generasi aktif sesudah generate dan refund membukanya kembali', async () => {
    const { requestId } = await otpService.generateAndStore('6281234567890');
    const gate = await otpService.checkGenerationAllowed('081234567890');
    expect(gate).toMatchObject({ allowed: false, reason: 'cooldown' });
    if (!gate.allowed) expect(gate.retryAfterSeconds).toBeGreaterThan(0);

    await otpService.refundGeneration('6281234567890', requestId);
    await expect(otpService.checkGenerationAllowed('6281234567890')).resolves.toMatchObject({ allowed: true });
  });

  it('penghitung percobaan salah berbagi kunci kanonis lintas varian format', async () => {
    for (let i = 0; i < 5; i += 1) await otpService.recordFailedAttempt('081234567890');
    await expect(otpService.isLockedOut('6281234567890')).resolves.toBe(true);
    await otpService.clearAttempts('6281234567890');
    await expect(otpService.isLockedOut('081234567890')).resolves.toBe(false);
  });
});
