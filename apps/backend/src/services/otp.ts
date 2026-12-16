// OTP Service - Generate, Store, and Verify OTP codes using Redis

import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { getRedis } from '../config/redis';
import { normalizePhoneTo62 } from '../utils/phone';

// OTP validity in seconds (5 minutes)
const OTP_EXPIRY_SECONDS = 5 * 60;
// GW-10: jeda kirim ulang di server (route request-otp), bukan hanya UI.
export const OTP_RESEND_COOLDOWN_SECONDS = 5 * 60;
export const OTP_GENERATION_HOURLY_MAX = 5;
const OTP_HOUR_WINDOW_SECONDS = 60 * 60;
export const OTP_MAX_VERIFY_ATTEMPTS = 5;

export type GenerationGate =
  | { allowed: true }
  | { allowed: false; reason: 'cooldown' | 'hourly_limit' | 'unavailable'; retryAfterSeconds: number };

export interface GenerateOtpResult {
  success: boolean;
  otp: string;
  requestId: string;
  expiresAt: number;
  canonicalPhone: string;
}

// Keputusan pemilik (9 Des 2026): generator tetap Math.random() by design.
// Yang diperkuat di sini adalah penyimpanan hash, kunci kanonis, konsumsi
// atomik satu kali, cooldown server, dan batas generasi per jam.
function canonicalPhone(phone: string): string {
  const normalized = normalizePhoneTo62(phone);
  return /^\d{10,15}$/.test(normalized) ? normalized : phone.trim();
}

function hashOtp(canonical: string, otp: string): string {
  return createHash('sha256').update(`${canonical}:${otp}`).digest('hex');
}

const otpKey = (canonical: string) => `otp:${canonical}`;
const metaKey = (canonical: string) => `otp:meta:${canonical}`;
const cooldownKey = (canonical: string) => `otp:cooldown:${canonical}`;
const hourKey = (canonical: string) => `otp:hour:${canonical}`;
const attemptsKey = (canonical: string) => `otp:attempts:${canonical}`;

// Fallback in-memory store when Redis is not configured (development).
const otpStore: Map<string, { hash: string; expiresAt: number }> = new Map();
const metaStore: Map<string, { requestId: string; createdAt: number; expiresAt: number }> = new Map();
const cooldownStore: Map<string, number> = new Map();
const hourStore: Map<string, { count: number; windowStart: number }> = new Map();
const attemptsStore: Map<string, { count: number; expiresAt: number }> = new Map();

const CONSUME_SCRIPT = `
local v = redis.call('GET', KEYS[1])
if not v then return 0 end
if v ~= ARGV[1] then return -1 end
redis.call('DEL', KEYS[1])
if KEYS[2] then redis.call('DEL', KEYS[2]) end
return 1
`;

function parseMeta(raw: string | null | undefined): { requestId: string; createdAt: number; expiresAt: number } | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as { requestId?: unknown; createdAt?: unknown; expiresAt?: unknown };
    if (typeof parsed.requestId !== 'string' || typeof parsed.createdAt !== 'number' || typeof parsed.expiresAt !== 'number') return undefined;
    return { requestId: parsed.requestId, createdAt: parsed.createdAt, expiresAt: parsed.expiresAt };
  } catch {
    return undefined;
  }
}

/**
 * OTP Service
 * Uses Redis if REDIS_URL is configured, falls back to in-memory for development.
 */
export const otpService = {
  /**
   * Generate a 6-digit OTP and store only its hash, plus generation metadata
   * (gateway request id), resend cooldown, and the hourly generation counter.
   * Cooldown/hourly enforcement itself lives in checkGenerationAllowed (route).
   */
  generateAndStore: async (phone: string, options?: { requestId?: string }): Promise<GenerateOtpResult> => {
    const canonical = canonicalPhone(phone);
    const requestId = options?.requestId ?? randomUUID();
    const now = Date.now();
    const expiresAt = now + OTP_EXPIRY_SECONDS * 1000;
    try {
      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      const hash = hashOtp(canonical, otp);
      const meta = JSON.stringify({ requestId, createdAt: now, expiresAt });
      const redis = getRedis();

      if (redis) {
        await redis.set(otpKey(canonical), hash, 'EX', OTP_EXPIRY_SECONDS);
        await redis.set(metaKey(canonical), meta, 'EX', OTP_EXPIRY_SECONDS);
        await redis.set(cooldownKey(canonical), '1', 'EX', OTP_RESEND_COOLDOWN_SECONDS);
        const hourCount = await redis.incr(hourKey(canonical));
        if (hourCount === 1) await redis.expire(hourKey(canonical), OTP_HOUR_WINDOW_SECONDS);
      } else {
        otpStore.set(canonical, { hash, expiresAt });
        metaStore.set(canonical, { requestId, createdAt: now, expiresAt });
        cooldownStore.set(canonical, now + OTP_RESEND_COOLDOWN_SECONDS * 1000);
        const hour = hourStore.get(canonical);
        if (!hour || now - hour.windowStart >= OTP_HOUR_WINDOW_SECONDS * 1000) {
          hourStore.set(canonical, { count: 1, windowStart: now });
        } else {
          hour.count += 1;
        }
        for (const [key, val] of otpStore.entries()) {
          if (now > val.expiresAt) otpStore.delete(key);
        }
      }

      return { success: true, otp, requestId, expiresAt, canonicalPhone: canonical };
    } catch (error) {
      console.error('OTP generation error:', error);
      return { success: false, otp: '', requestId, expiresAt, canonicalPhone: canonical };
    }
  },

  /**
   * Server-side generation gate: 5-minute resend cooldown, then hourly cap.
   * Redis failure is fail-closed ({ reason: 'unavailable' }) so the route
   * answers 503 instead of issuing unlimited codes.
   */
  checkGenerationAllowed: async (phone: string): Promise<GenerationGate> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) {
        const cooldownTtl = await redis.ttl(cooldownKey(canonical));
        if (cooldownTtl > 0) {
          return { allowed: false, reason: 'cooldown', retryAfterSeconds: cooldownTtl };
        }
        const hourCount = parseInt((await redis.get(hourKey(canonical))) || '0', 10) || 0;
        if (hourCount >= OTP_GENERATION_HOURLY_MAX) {
          const hourTtl = await redis.ttl(hourKey(canonical));
          return { allowed: false, reason: 'hourly_limit', retryAfterSeconds: hourTtl > 0 ? hourTtl : OTP_HOUR_WINDOW_SECONDS };
        }
        return { allowed: true };
      }
      const now = Date.now();
      const cooldownUntil = cooldownStore.get(canonical);
      if (cooldownUntil && cooldownUntil > now) {
        return { allowed: false, reason: 'cooldown', retryAfterSeconds: Math.ceil((cooldownUntil - now) / 1000) };
      }
      const hour = hourStore.get(canonical);
      if (hour && now - hour.windowStart < OTP_HOUR_WINDOW_SECONDS * 1000 && hour.count >= OTP_GENERATION_HOURLY_MAX) {
        return { allowed: false, reason: 'hourly_limit', retryAfterSeconds: Math.ceil((hour.windowStart + OTP_HOUR_WINDOW_SECONDS * 1000 - now) / 1000) };
      }
      return { allowed: true };
    } catch {
      return { allowed: false, reason: 'unavailable', retryAfterSeconds: 60 };
    }
  },

  getCurrentRequestId: async (phone: string): Promise<string | undefined> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) return parseMeta(await redis.get(metaKey(canonical)))?.requestId;
      const meta = metaStore.get(canonical);
      return meta && meta.expiresAt > Date.now() ? meta.requestId : undefined;
    } catch {
      return undefined;
    }
  },

  /** Undo a generation whose submission was definitively rejected (not unknown). */
  refundGeneration: async (phone: string, requestId: string): Promise<void> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) {
        const meta = parseMeta(await redis.get(metaKey(canonical)));
        if (meta?.requestId !== requestId) return;
        await redis.del(otpKey(canonical), metaKey(canonical), cooldownKey(canonical));
        const remaining = await redis.decr(hourKey(canonical));
        if (remaining <= 0) await redis.del(hourKey(canonical));
        return;
      }
      const meta = metaStore.get(canonical);
      if (meta?.requestId !== requestId) return;
      otpStore.delete(canonical);
      metaStore.delete(canonical);
      cooldownStore.delete(canonical);
      const hour = hourStore.get(canonical);
      if (hour) {
        hour.count -= 1;
        if (hour.count <= 0) hourStore.delete(canonical);
      }
    } catch {
      // best effort; cooldown simply expires on its own
    }
  },

  /**
   * Verify an OTP code. On success the code is consumed atomically
   * (compare-and-delete) so it cannot be replayed, including concurrently.
   * A wrong code does not consume the stored code.
   */
  verify: async (phone: string, otp: string): Promise<boolean> => {
    const canonical = canonicalPhone(phone);
    const expectedHash = hashOtp(canonical, otp);
    try {
      const redis = getRedis();
      if (redis) {
        let result: number;
        try {
          result = await redis.eval(CONSUME_SCRIPT, 2, otpKey(canonical), metaKey(canonical), expectedHash);
        } catch {
          const stored = await redis.get(otpKey(canonical));
          if (!stored) result = 0;
          else if (stored !== expectedHash) result = -1;
          else { await redis.del(otpKey(canonical), metaKey(canonical)); result = 1; }
        }
        if (result === 1) return true;
        if (result === -1) return false;
        // Legacy rollout fallback: plaintext codes stored under the raw input
        // key before canonical keys existed. Accept once, then delete.
        if (phone !== canonical) {
          const legacy = await redis.get(`otp:${phone}`);
          if (legacy && legacy === otp) {
            await redis.del(`otp:${phone}`);
            return true;
          }
        }
        return false;
      }
      const stored = otpStore.get(canonical);
      if (!stored) {
        const legacy = otpStore.get(phone) as unknown as { otp?: string; expiresAt: number } | undefined;
        if (legacy?.otp && legacy.otp === otp && legacy.expiresAt > Date.now()) {
          otpStore.delete(phone);
          return true;
        }
        return false;
      }
      if (stored.expiresAt <= Date.now()) {
        otpStore.delete(canonical);
        metaStore.delete(canonical);
        return false;
      }
      const a = Buffer.from(stored.hash, 'hex');
      const b = Buffer.from(expectedHash, 'hex');
      const matches = a.length === b.length && timingSafeEqual(a, b);
      if (!matches) return false;
      otpStore.delete(canonical);
      metaStore.delete(canonical);
      return true;
    } catch (error) {
      console.error('OTP verification error:', error);
      return false;
    }
  },

  isLockedOut: async (phone: string): Promise<boolean> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) {
        const count = parseInt((await redis.get(attemptsKey(canonical))) || '0', 10) || 0;
        return count >= OTP_MAX_VERIFY_ATTEMPTS;
      }
      const entry = attemptsStore.get(canonical);
      if (!entry || entry.expiresAt <= Date.now()) {
        attemptsStore.delete(canonical);
        return false;
      }
      return entry.count >= OTP_MAX_VERIFY_ATTEMPTS;
    } catch {
      return false;
    }
  },

  recordFailedAttempt: async (phone: string): Promise<number> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) {
        const count = await redis.incr(attemptsKey(canonical));
        if (count === 1) await redis.expire(attemptsKey(canonical), OTP_EXPIRY_SECONDS);
        return count;
      }
      const now = Date.now();
      const entry = attemptsStore.get(canonical);
      if (!entry || entry.expiresAt <= now) {
        attemptsStore.set(canonical, { count: 1, expiresAt: now + OTP_EXPIRY_SECONDS * 1000 });
        return 1;
      }
      entry.count += 1;
      return entry.count;
    } catch {
      return 0;
    }
  },

  clearAttempts: async (phone: string): Promise<void> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) await redis.del(attemptsKey(canonical));
      else attemptsStore.delete(canonical);
    } catch { /* best effort */ }
  },

  /**
   * Delete OTP after successful verification (verify() already consumes it;
   * this remains for lockout cleanup and compatibility).
   */
  delete: async (phone: string): Promise<void> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) {
        await redis.del(otpKey(canonical), metaKey(canonical));
        if (phone !== canonical) await redis.del(`otp:${phone}`);
      } else {
        otpStore.delete(canonical);
        metaStore.delete(canonical);
        otpStore.delete(phone);
      }
    } catch (error) {
      console.error('OTP delete error:', error);
    }
  },

  /**
   * Get remaining TTL for OTP (in seconds)
   */
  getRemainingTime: async (phone: string): Promise<number> => {
    const canonical = canonicalPhone(phone);
    try {
      const redis = getRedis();
      if (redis) {
        const ttl = await redis.ttl(otpKey(canonical));
        if (ttl > 0) return ttl;
        return phone !== canonical ? Math.max(0, await redis.ttl(`otp:${phone}`)) : 0;
      }
      const stored = otpStore.get(canonical);
      if (!stored) return 0;
      return Math.max(0, Math.floor((stored.expiresAt - Date.now()) / 1000));
    } catch {
      return 0;
    }
  },

  /**
   * Backwards-compatible boolean gate (canonical key). New code should use
   * checkGenerationAllowed for cooldown/hourly detail.
   */
  checkRateLimit: async (phone: string): Promise<boolean> => {
    return (await otpService.checkGenerationAllowed(phone)).allowed;
  },
};

export default otpService;
