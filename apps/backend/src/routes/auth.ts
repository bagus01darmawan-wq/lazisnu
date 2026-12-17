// Auth Routes - Login, OTP, Token Refresh

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../config/database';
import { users, officers, userSessions, branches } from '../database/schema';
import { eq, or, and, isNull } from 'drizzle-orm';
import { authenticate, generateTokens, getRefreshTtlSeconds } from '../middleware/auth';
import { otpService } from '../services/otp';
import { storeDeviceSession, isDeviceRevoked, revokeDeviceSession, revokeAllUserSessions, clearDeviceRevocation } from '../services/tokenService';
import { createSession, getUserSessions } from '../services/sessionService';
import { ApiResponse, User } from '@lazisnu/shared-types';
import { isJwtErrorLike } from '../utils/error-guards';
import { redisConnection } from '../config/redis';
import { sendSuccess, sendError, sendInternalError } from '../utils/response';
import { insertActivityLog } from '../services/auditLogService';
import { config } from '../config/env';
import { buildOtpMessage, isOtpDirectProviderConfigured, sendOtpMessage } from '../services/whatsapp';
import { cancelGatewayBranchJob, submitGatewayOtpJob } from '../services/gatewayDeliveryStatus';
import { getPhoneLookupVariants, normalizePhoneTo62 } from '../utils/phone';

// Request schemas
const loginSchema = z.object({
  identifier: z.string().min(3),
  // Kebijakan proyek (2026-10-27): sandi bebas — panjang/karakter apa pun.
  // Cukup non-kosong; hash bcrypt menyamarkan di kedua jalur (set & login).
  password: z.string().min(1),
  device_id: z.string().optional(),
  device_label: z.string().max(100).optional(),
});

const setPasswordSchema = z.object({
  // Nomor persis seperti yang dikirim aplikasi ke request-otp. OTP disimpan
  // Redis di bawah string ini (pola yang sama dengan verify-otp), jadi
  // verifikasi HARUS memakai nilai yang sama — bukan users.phone, yang bisa
  // berbeda varian format (08xx vs 62xx) dari yang diketik petugas saat login.
  phone: z.string().min(10).max(15),
  otp: z.string().length(6),
  new_password: z.string().min(1),
});

const requestOTPSchema = z.object({
  phone: z.string().min(10).max(15),
});

const verifyOTPSchema = z.object({
  phone: z.string().min(10).max(15),
  otp: z.string().length(6),
  device_id: z.string().optional(),
  device_label: z.string().max(100).optional(),
});

/** Nama ranting/cabang untuk ditampilkan di profil mobile. Null bila cabang tidak ditemukan. */
async function branchNameById(branchId: string | null | undefined): Promise<string | null> {
  if (!branchId) return null;
  const res = await db
    .select({ name: branches.name })
    .from(branches)
    .where(eq(branches.id, branchId));
  return res[0]?.name ?? null;
}

const accountSession = {
  preHandler: async (request: FastifyRequest, reply: FastifyReply) => {
    await authenticate(request, reply);
    if (reply.sent) return;
    const user = request.currentUser!;
    if (user.did && await isDeviceRevoked(user.userId, user.did)) {
      return sendError(reply, 401, 'SESSION_REVOKED', 'Sesi perangkat sudah dicabut. Silakan masuk kembali.');
    }
  },
};

export async function authRoutes(fastify: FastifyInstance) {
  // POST /auth/login
  fastify.post('/login', {
    config: {
      rateLimit: { max: 5, timeWindow: '1 minute' }
    },
    schema: {
      tags: ['Auth'],
      summary: 'Login dengan nomor HP atau email dan password',
      body: {
        type: 'object',
        required: ['identifier', 'password'],
        properties: {
          identifier: { type: 'string', minLength: 3 },
          // Selaras setPasswordSchema: sandi bebas, cukup non-kosong.
          password: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = loginSchema.parse(request.body);

      // Find user by email or phone with proper field mapping.
      // Identifier numerik dicocokkan dengan semua varian format (08xx / 62xx)
      // karena `users.phone` disimpan format lokal sedangkan input bisa 62xx.
      const lookupConditions = [
        eq(users.email, body.identifier),
        eq(users.phone, body.identifier),
      ];
      if (/^\d{9,15}$/.test(body.identifier)) {
        for (const variant of getPhoneLookupVariants(body.identifier)) {
          if (variant !== body.identifier) {
            lookupConditions.push(eq(users.phone, variant));
          }
        }
      }
      const foundUser = await db.query.users.findFirst({
        where: or(...lookupConditions)
      });

      // Cadangan: nomor petugas bisa berbeda dari users.phone (edit lama hanya
      // memperbarui officers.phone). OTP selalu memakai officers.phone, jadi
      // login pun harus bisa menemukan akun lewat sana agar kedua jalur
      // konsisten — bukan hanya pada data yang sudah tersinkron.
      let user = foundUser;
      if (!user && /^\d{9,15}$/.test(body.identifier)) {
        const officerByPhone = await db.query.officers.findFirst({
          where: or(
            ...getPhoneLookupVariants(body.identifier).map(p => eq(officers.phone, p)),
          ),
          with: { user: true },
        });
        user = officerByPhone?.user ?? undefined;
      }

      let userOfficers: any[] = [];
      if (user) {
        userOfficers = await db.select().from(officers).where(eq(officers.userId, user.id));
      }

      // Cek account lockout
      const lockoutKey = `login:lockout:${body.identifier}`;
      const isLocked = await redisConnection.get(lockoutKey);
      if (isLocked) {
        return sendError(reply, 423, 'ACCOUNT_LOCKED', 'Akun terkunci sementara, coba lagi nanti');
      }

      if (!user) {
        try {
          await insertActivityLog({
            actionType: 'FAILED_LOGIN',
            userId: null,
            officerId: null,
            entityType: 'auth',
            entityId: null,
            newData: { identifier: body.identifier, reason: 'USER_NOT_FOUND' },
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] || null,
          });
        } catch (err) {
          request.log.error({ err }, 'FAILED_LOGIN audit log failed');
        }
        return sendError(reply, 401, 'INVALID_CREDENTIALS', 'Email/Nomor HP atau password salah');
      }

      // Verify password - Lazisnu uses Drizzle ORM (camelCase mapped)
      const isValidPassword = await bcrypt.compare(body.password, user.passwordHash);

      if (!isValidPassword) {
        // Increment login attempt counter
        const attemptKey = `login:attempts:${body.identifier}`;
        const attemptCount = await redisConnection.incr(attemptKey);
        if (attemptCount === 1) {
          await redisConnection.expire(attemptKey, 3600); // 1 jam window
        }

        // Lock account jika >= 10 gagal
        if (attemptCount >= 10) {
          await redisConnection.set(lockoutKey, '1', 'EX', 3600); // Lock 1 jam
          await redisConnection.del(attemptKey);
        }

        try {
          await insertActivityLog({
            actionType: 'FAILED_LOGIN',
            userId: user.id,
            officerId: null,
            entityType: 'auth',
            entityId: null,
            newData: { identifier: body.identifier, reason: 'INVALID_PASSWORD', attempts: attemptCount },
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] || null,
          });
        } catch (err) {
          request.log.error({ err }, 'FAILED_LOGIN audit log failed');
        }
        return sendError(reply, 401, 'INVALID_CREDENTIALS', 'Email/Nomor HP atau password salah');
      }

      // Reset login attempt counter on success
      await redisConnection.del(`login:attempts:${body.identifier}`);
      await redisConnection.del(lockoutKey);

      // Check if user is active
      if (!user.isActive) {
        try {
          await insertActivityLog({
            actionType: 'FAILED_LOGIN',
            userId: user.id,
            officerId: null,
            entityType: 'auth',
            entityId: null,
            newData: { identifier: body.identifier, reason: 'ACCOUNT_DISABLED' },
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] || null,
          });
        } catch (err) {
          request.log.error({ err }, 'FAILED_LOGIN audit log failed');
        }
        return sendError(reply, 403, 'ACCOUNT_DISABLED', 'Akun Anda tidak aktif');
      }

      // Update last login
      await db.update(users)
        .set({ lastLogin: new Date() })
        .where(eq(users.id, user.id));

      // Generate tokens
      const officer = userOfficers[0];
      const loginBranchName = await branchNameById(user.branchId);
      const payload = {
        userId: user.id,
        role: user.role,
        branchId: user.branchId || undefined,
        districtId: user.districtId || undefined,
        officerId: officer?.id,
      };

      const deviceId = body.device_id || undefined;
      const deviceLabel = body.device_label || undefined;

      const tokens = generateTokens(payload, fastify, undefined, deviceId);

      await storeDeviceSession(user.id, tokens.did, tokens.refreshJti, 365 * 24 * 60 * 60);
      // Login kredensial berhasil pada device ini = bukti pemegang akun hadir —
      // hapus blokir lama agar refresh berikutnya tidak tertolak denylist usang
      await clearDeviceRevocation(user.id, tokens.did);

      await createSession({
        userId: user.id,
        jti: tokens.refreshJti,
        deviceId: tokens.did,
        deviceLabel,
        userAgent: request.headers['user-agent'] || undefined,
        ipAddress: request.ip,
      });

      try {
        await insertActivityLog({
          actionType: 'LOGIN_SUCCESS',
          userId: user.id,
          officerId: officer?.id || null,
          entityType: 'auth',
          entityId: null,
          newData: { method: 'password', identifier: body.identifier },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] || null,
        });
      } catch (err) {
        request.log.error({ err }, 'LOGIN_SUCCESS audit log failed');
      }

      return sendSuccess(reply, {
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        // Sinkronisasi cookie web: maxAge cookie refresh = TTL JWT refresh
        refresh_expires_in: getRefreshTtlSeconds(user.role),
        user: {
          id: user.id,
          email: user.email,
          full_name: user.fullName,
          role: user.role,
          branch_id: user.branchId,
          branch_name: loginBranchName,
          district_id: user.districtId,
        },
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      }

      return sendInternalError(reply, error, fastify.log);
    }
    }
  });

  // POST /auth/request-otp
  fastify.post('/request-otp', {
    config: {
      rateLimit: { max: 3, timeWindow: '1 minute' }
    },
    schema: {
      tags: ['Auth'],
      summary: 'Request OTP via WhatsApp (untuk login petugas)',
      body: {
        type: 'object',
        required: ['phone'],
        properties: {
          phone: { type: 'string', minLength: 10, maxLength: 15 },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = requestOTPSchema.parse(request.body);

      // Check if officer exists (OTP khusus petugas — lookup via officers join users).
      // `officers.phone` disimpan format 62xx; input user bisa 08xx — cocokkan
      // semua varian format nomor (normalisasi di lookup, bukan di penyimpanan).
      const officer = await db.query.officers.findFirst({
        where: or(...getPhoneLookupVariants(body.phone).map(p => eq(officers.phone, p))),
        with: { user: true }
      });

      if (!officer || !officer.user) {
        return sendError(reply, 404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
      }

      // GW-10: identitas OTP adalah nomor kanonis dari DB petugas, bukan
      // string input — varian 08/62 berbagi cooldown, batas, dan kode.
      const canonicalPhone = normalizePhoneTo62(officer.phone);
      const gatewayConfigured = Boolean(config.WA_GATEWAY_QUEUE_URL && config.WA_GATEWAY_QUEUE_TOKEN);
      if (!gatewayConfigured && !isOtpDirectProviderConfigured() && config.NODE_ENV === 'production') {
        return sendError(reply, 502, 'WA_NOT_CONFIGURED', 'Pengiriman OTP belum dikonfigurasi. Hubungi admin.');
      }

      const gate = await otpService.checkGenerationAllowed(canonicalPhone);
      if (!gate.allowed) {
        if (gate.reason === 'unavailable') {
          return sendError(reply, 503, 'OTP_UNAVAILABLE', 'Layanan OTP sementara tidak tersedia. Coba lagi nanti.');
        }
        reply.header('Retry-After', String(gate.retryAfterSeconds));
        return sendError(
          reply,
          429,
          'RATE_LIMITED',
          gate.reason === 'cooldown' ? 'Tunggu jeda kirim ulang OTP.' : 'Terlalu banyak permintaan OTP. Coba lagi nanti.',
          { retry_after_seconds: gate.retryAfterSeconds },
        );
      }

      const previousRequestId = await otpService.getCurrentRequestId(canonicalPhone);

      // Generate and store OTP (hash) — generator Math.random dipertahankan
      // by design pemilik; cooldown/batas terbaru dipasang di sini.
      const result = await otpService.generateAndStore(canonicalPhone);

      if (!result.success) {
        return sendError(reply, 500, 'OTP_ERROR', 'Gagal membuat OTP');
      }

      // GW-10: jalur utama OTP adalah antrean gateway (kind otp, branch
      // petugas, kedaluwarsa absolut). Tanpa baris notifikasi berisi kode.
      // Fallback direct hanya bila gateway tidak dikonfigurasi.
      let outcome: 'accepted' | 'rejected' | 'unknown';
      if (gatewayConfigured) {
        outcome = await submitGatewayOtpJob({
          branchId: officer.branchId,
          phone: canonicalPhone,
          text: buildOtpMessage(result.otp),
          expiresAt: result.expiresAt,
          requestId: result.requestId,
        });
      } else {
        const waResult = await sendOtpMessage(canonicalPhone, result.otp);
        outcome = waResult.status === 'SENT' ? 'accepted' : 'rejected';
      }

      if (outcome === 'rejected') {
        // Penolakan pasti sebelum diterima: kembalikan jatah generasi.
        await otpService.refundGeneration(canonicalPhone, result.requestId);
        return sendError(reply, 502, 'WA_SEND_FAILED', 'Gagal mengirim OTP via WhatsApp. Coba lagi.');
      }

      if (outcome === 'accepted' && gatewayConfigured && previousRequestId && previousRequestId !== result.requestId) {
        try { await cancelGatewayBranchJob(officer.branchId, previousRequestId); } catch { /* best effort */ }
      }

      // OTP tidak di-log — hanya catat metadata
      const maskedPhone = canonicalPhone.slice(0, 4) + '****' + canonicalPhone.slice(-3);
      fastify.log.info({ phone: maskedPhone, outcome }, 'OTP diserahkan untuk pengiriman WhatsApp');

      return sendSuccess(reply, {
        message: outcome === 'accepted' ? 'OTP dikirim ke WhatsApp' : 'OTP sedang dikirim melalui WhatsApp',
        expires_in: 300,
        retry_after_seconds: 300,
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      }

      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /auth/verify-otp
  fastify.post('/verify-otp', {
    config: {
      rateLimit: { max: 5, timeWindow: '1 minute' }
    },
    schema: {
      tags: ['Auth'],
      summary: 'Verifikasi OTP untuk login petugas',
      body: {
        type: 'object',
        required: ['phone', 'otp'],
        properties: {
          phone: { type: 'string', minLength: 10, maxLength: 15 },
          otp: { type: 'string', minLength: 6, maxLength: 6 },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = verifyOTPSchema.parse(request.body);

      // GW-10: penghitung percobaan memakai kunci kanonis yang sama dengan
      // penyimpanan OTP (varian 08/62 berbagi jatah dan kode).
      if (await otpService.isLockedOut(body.phone)) {
        await otpService.delete(body.phone);
        await otpService.clearAttempts(body.phone);
        return sendError(reply, 429, 'OTP_TOO_MANY_ATTEMPTS', 'Terlalu banyak percobaan, minta OTP baru');
      }

      // Verify OTP first (berhasil = kode langsung terkonsumsi atomik)
      const isValid = await otpService.verify(body.phone, body.otp);

      if (!isValid) {
        await otpService.recordFailedAttempt(body.phone);

        try {
          await insertActivityLog({
            actionType: 'FAILED_OTP',
            userId: null,
            officerId: null,
            entityType: 'auth',
            entityId: null,
            newData: { phone: body.phone, reason: 'INVALID_OTP' },
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] || null,
          });
        } catch (err) {
          request.log.error({ err }, 'FAILED_OTP audit log failed');
        }
        return sendError(reply, 401, 'INVALID_OTP', 'OTP tidak valid atau sudah expired');
      }

      // Reset attempt counter on success
      await otpService.clearAttempts(body.phone);

      // Find officer and user (for petugas login with OTP) — lookup phone
      // via semua varian format (08xx / 62xx), lihat catatan request-otp.
      const officer = await db.query.officers.findFirst({
        where: or(...getPhoneLookupVariants(body.phone).map(p => eq(officers.phone, p))),
        with: { user: true }
      });
      
      if (!officer || !officer.user) {
        return sendError(reply, 404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
      }

      // Cek status officer aktif
      if (!officer.isActive) {
        await otpService.delete(body.phone);
        return sendError(reply, 403, 'OFFICER_DISABLED', 'Akun petugas Anda tidak aktif');
      }

      // Delete used OTP
      await otpService.delete(body.phone);

      // Update last login
      await db.update(users)
        .set({ lastLogin: new Date() })
        .where(eq(users.id, officer.user.id));

      const otpBranchName = await branchNameById(officer.branchId);

      // Check if user account is active
      if (!officer.user.isActive) {
        return sendError(reply, 403, 'ACCOUNT_DISABLED', 'Akun Anda tidak aktif');
      }

      // Generate tokens
      const payload = {
        userId: officer.user.id,
        role: 'PETUGAS' as const,
        officerId: officer.id,
        branchId: officer.branchId,
        districtId: officer.districtId,
      };

      const deviceId = body.device_id || undefined;
      const tokens = generateTokens(payload, fastify, undefined, deviceId);

      // Simpan sesi per-device ke Redis
      await storeDeviceSession(officer.user.id, tokens.did, tokens.refreshJti, 365 * 24 * 60 * 60);
      // Login OTP berhasil = bukti pemegang akun hadir — hapus blokir lama device ini
      await clearDeviceRevocation(officer.user.id, tokens.did);

      // Simpan session ke DB
      await createSession({
        userId: officer.user.id,
        jti: tokens.refreshJti,
        deviceId: tokens.did,
        deviceLabel: body.device_label,
        userAgent: request.headers['user-agent'] || undefined,
        ipAddress: request.ip,
      });

      try {
        await insertActivityLog({
          actionType: 'LOGIN_SUCCESS',
          userId: officer.user.id,
          officerId: officer.id,
          entityType: 'auth',
          entityId: null,
          newData: { method: 'otp', phone: body.phone },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] || null,
        });
      } catch (err) {
        request.log.error({ err }, 'LOGIN_SUCCESS audit log failed');
      }

      return sendSuccess(reply, {
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        user: {
          id: officer.user.id,
          full_name: officer.fullName,
          role: 'PETUGAS',
          branch_id: officer.branchId,
          branch_name: otpBranchName,
          district_id: officer.districtId,
        },
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      }

      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /auth/refresh — Sesi Permanen Sliding (RENCANA-SESI-PERMANEN-SLIDING)
  // Prinsip: kegagalan infrastruktur TIDAK BOLEH me-logout petugas.
  //  - Redis = daftar blokir eksplisit saja (fail-open).
  //  - Rotasi lunak: token lama tidak dicabut; kedaluwarsa alami. Respons yang
  //    hilang karena sinyal tidak lagi mematikan sesi (F1).
  //  - did stabil per perangkat — memperbaiki bug deterministik F0 (sebelumnya
  //    setiap rotasi menghasilkan did acak baru sehingga refresh ke-2 selalu
  //    REFRESH_REVOKED).
  fastify.post('/refresh', {
    config: {
      rateLimit: { max: 30, timeWindow: '5 minutes' }
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { refresh_token } = request.body as { refresh_token?: string };

      if (!refresh_token) {
        request.log.warn({ ip: request.ip, userAgent: request.headers['user-agent'] }, 'auth_refresh_failed:missing_token');
        return sendError(reply, 400, 'MISSING_TOKEN', 'Refresh token diperlukan');
      }

      // 1. Verifikasi tanda tangan + masa berlaku — satu-satunya sumber 401 INVALID_TOKEN
      let decoded: any;
      try {
        decoded = await request.server.jwt.verify<any>(refresh_token, { key: config.JWT_REFRESH_SECRET });
      } catch (jwtError) {
        const jwtCode = isJwtErrorLike(jwtError) ? jwtError.code : 'verify_failed';
        request.log.warn({ jwtCode, ip: request.ip, userAgent: request.headers['user-agent'] }, 'auth_refresh_failed:invalid_token');
        return sendError(reply, 401, 'INVALID_TOKEN', 'Refresh token tidak valid');
      }

      if (decoded.tokenType !== 'refresh') {
        request.log.warn({ userId: decoded.userId, tokenType: decoded.tokenType, ip: request.ip, userAgent: request.headers['user-agent'] }, 'auth_refresh_failed:invalid_token_type');
        return sendError(reply, 401, 'INVALID_TOKEN', 'Token yang diberikan bukan refresh token');
      }

      // Fallback jti hanya untuk token legacy pra-F0 yang tidak membawa did
      const deviceId: string = decoded.did || decoded.jti;

      // 2. Denylist eksplisit (fail-open — Redis bermasalah tidak menolak sesi)
      const revoked = await isDeviceRevoked(decoded.userId, deviceId);
      if (revoked) {
        request.log.warn({ userId: decoded.userId, deviceId, ip: request.ip, userAgent: request.headers['user-agent'] }, 'auth_refresh_failed:revoked');
        return sendError(reply, 401, 'REFRESH_REVOKED', 'Refresh token sudah dicabut');
      }

      // 3-4. Status akun selalu dari database (nonaktif = terblokir cepat)
      const userRes = await db.select().from(users).where(eq(users.id, decoded.userId)).limit(1);
      const user = userRes[0];

      if (!user) {
        return sendError(reply, 401, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');
      }

      if (!user.isActive) {
        return sendError(reply, 403, 'ACCOUNT_DISABLED', 'Akun Anda tidak aktif');
      }

      // Re-resolve scope untuk PETUGAS: query officer fresh dari DB
      let freshOfficerId: string | undefined = decoded.officerId;
      if (decoded.officerId) {
        const officerRes = await db.select().from(officers).where(eq(officers.id, decoded.officerId)).limit(1);
        const officer = officerRes[0];
        if (!officer || !officer.isActive) {
           return sendError(reply, 403, 'OFFICER_DISABLED', 'Akun petugas Anda tidak aktif');
        }
        freshOfficerId = officer.id;
      }

      const newPayload = {
        userId: user.id,
        role: user.role,
        branchId: user.branchId || undefined,
        districtId: user.districtId || undefined,
        officerId: freshOfficerId,
      };

      // 5. Rotasi lunak — did DITERUSKAN (F0); jti lama dibiarkan hidup sampai exp-nya
      const tokens = generateTokens(newPayload, request.server, undefined, deviceId);

      // 6. Catatan jti terakhir (informatif — UI daftar perangkat), fail-open
      await storeDeviceSession(user.id, deviceId, tokens.refreshJti, 365 * 24 * 60 * 60);

      // 7. userSessions: SATU baris terbuka per device (update, bukan insert baru)
      try {
        const openRows = await db.select().from(userSessions).where(and(
          eq(userSessions.userId, user.id),
          eq(userSessions.deviceId, deviceId),
          isNull(userSessions.revokedAt),
        )).limit(1);

        if (openRows[0]) {
          await db.update(userSessions)
            .set({ jti: tokens.refreshJti, lastUsedAt: new Date() } as any)
            .where(eq(userSessions.id, openRows[0].id));
        } else {
          await createSession({
            userId: user.id,
            jti: tokens.refreshJti,
            deviceId,
            userAgent: request.headers['user-agent'] || undefined,
            ipAddress: request.ip,
          });
        }
      } catch (sessionErr) {
        // Best-effort — kegagalan pencatatan sesi tidak boleh menggagalkan refresh
        request.log.warn({ err: sessionErr }, 'refresh_session_upsert_failed');
      }

      return sendSuccess(reply, {
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        // Sinkronisasi cookie web: maxAge cookie refresh = TTL JWT refresh
        refresh_expires_in: getRefreshTtlSeconds(user.role),
      });
    } catch (error) {
      // F2: semua jalur 401 legitimen sudah return di atas — apapun yang lolos
      // ke sini adalah gangguan infrastruktur → 503 agar klien TIDAK membersihkan
      // token lokal dan mencoba lagi nanti.
      request.log.error({ err: error, ip: request.ip }, 'auth_refresh_failed:service_unavailable');
      return sendError(reply, 503, 'SERVICE_UNAVAILABLE', 'Layanan autentikasi sedang tidak tersedia');
    }
  });

  // POST /auth/logout
  fastify.post('/logout', {
    config: {
      rateLimit: { max: 10, timeWindow: '5 minutes' }
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { refresh_token } = request.body as { refresh_token: string };
      const access_token = (request.headers.authorization || '').replace('Bearer ', '');

      let userId: string | null = null;
      let officerId: string | null = null;
      let deviceId: string | null = null;

      if (refresh_token) {
        try {
          const decoded = await request.server.jwt.verify<any>(refresh_token, { key: config.JWT_REFRESH_SECRET });
          userId = decoded.userId || null;
          officerId = decoded.officerId || null;
          deviceId = decoded.did || decoded.jti || null;

          if (userId && deviceId) {
            // Denylist TTL = sisa umur token yang dicabut (self-cleaning);
            // token yang sudah exp tidak perlu ditandai
            const nowSec = Math.floor(Date.now() / 1000);
            const remainTtl = typeof decoded.exp === 'number' ? decoded.exp - nowSec : 365 * 24 * 60 * 60;
            if (remainTtl > 0) {
              await revokeDeviceSession(userId, deviceId, remainTtl);
            }
          }

          // Tutup session DB
          if (decoded.jti) {
            await db.update(userSessions)
              .set({ revokedAt: new Date() } as any)
              .where(eq(userSessions.jti, decoded.jti))
              .catch(() => {});
          }
        } catch (e) {
          // Token sudah expired — tidak masalah
        }
      }

      // Resolve userId dari access token jika belum dapat
      if (!userId && access_token) {
        try {
          const decodedAccess = await request.server.jwt.verify<any>(access_token);
          userId = decodedAccess.userId || null;
          officerId = decodedAccess.officerId || null;
        } catch {
          // Abaikan error decoding
        }
      }

      if (userId) {
        try {
          await insertActivityLog({
            actionType: 'LOGOUT',
            userId,
            officerId,
            entityType: 'auth',
            newData: { reason: 'USER_LOGOUT' },
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] || null,
            entityId: null,
          });
        } catch (err) {
          request.log.error({ err }, 'Manual logout audit log insertion failed');
        }
      }

      return sendSuccess(reply, { message: 'Logout berhasil' });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /auth/me
  fastify.get('/me', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
      const decoded = request.user as any;

      const userRes = await db.select().from(users).where(eq(users.id, decoded.userId)).limit(1);
      const user = userRes[0];

      if (!user) {
        return sendError(reply, 404, 'USER_NOT_FOUND', 'User tidak ditemukan');
      }
      if (!user.isActive) {
        return sendError(reply, 403, 'ACCOUNT_DISABLED', 'Akun tidak aktif');
      }

      // Nama ranting/cabang untuk Informasi akun mobile.
      const branchName = await branchNameById(user.branchId);

      let officerData: any = null;
      if (decoded.officerId) {
        const officerRes = await db.select().from(officers).where(eq(officers.id, decoded.officerId)).limit(1);
        if (officerRes[0]) {
          const o = officerRes[0];
          officerData = {
            id: o.id,
            employee_code: o.employeeCode,
            photo_url: o.photoUrl,
            assigned_zone: o.assignedZone,
            is_active: o.isActive,
          };
        }
      }

      const responseData: ApiResponse<User & { officer?: any }> = {
        success: true,
        data: {
          id: user.id,
          email: user.email,
          full_name: user.fullName,
          phone: user.phone,
          role: user.role as any,
          branch_id: user.branchId || undefined,
          branch_name: branchName,
          district_id: user.districtId || undefined,
          is_active: user.isActive,
          last_login: user.lastLogin ? user.lastLogin.toISOString() : undefined,
          officer: officerData,
        },
      };

      return reply.send(responseData);
    } catch (error: unknown) {
      if (isJwtErrorLike(error) && (error.statusCode === 401 || error.code?.includes('JWT'))) {
        return sendError(reply, 401, 'UNAUTHORIZED', 'Token tidak valid atau expired');
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // ============ Kata Sandi Mandiri Petugas ============
  // Petugas membuat/mengubah sandi sendiri setelah login OTP. Konfirmasi
  // memakai OTP segar (bukan sandi lama) — OTP adalah faktor identitas utama
  // petugas sekaligus jalur pemulihan, karena email petugas sintetis.

  // GET /auth/password/status — apakah sandi sudah pernah dibuat user sendiri.
  fastify.get('/password/status', accountSession, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const decoded = request.currentUser!;

      const userRes = await db
        .select({ passwordSetAt: users.passwordSetAt })
        .from(users)
        .where(eq(users.id, decoded.userId))
        .limit(1);

      if (!userRes[0]) {
        return sendError(reply, 404, 'USER_NOT_FOUND', 'User tidak ditemukan');
      }

      const { include_otp_phone } = request.query as { include_otp_phone?: string };
      let otpPhone: string | null = null;
      if (include_otp_phone === '1' && decoded.role === 'PETUGAS' && decoded.officerId) {
        const officer = await db.query.officers.findFirst({
          where: and(eq(officers.id, decoded.officerId), eq(officers.userId, decoded.userId), eq(officers.isActive, true)),
          columns: { phone: true },
        });
        if (officer) otpPhone = normalizePhoneTo62(officer.phone);
      }

      return sendSuccess(reply, {
        password_set: userRes[0].passwordSetAt != null,
        password_set_at: userRes[0].passwordSetAt
          ? userRes[0].passwordSetAt.toISOString()
          : null,
        ...(include_otp_phone === '1' ? { otp_phone: otpPhone } : {}),
      });
    } catch (error: unknown) {
      if (isJwtErrorLike(error) && (error.statusCode === 401 || error.code?.includes('JWT'))) {
        return sendError(reply, 401, 'UNAUTHORIZED', 'Token tidak valid atau expired');
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /auth/password — buat/ubah sandi, dikonfirmasi OTP WhatsApp.
  // Tidak ada batas panjang/karakter sandi (kebijakan 2026-10-27) dan tidak
  // ada rate limit baru; percobaan OTP dibatasi penghitung OTP yang sudah ada
  // (5 kali, sama dengan verify-otp).
  fastify.post('/password', accountSession, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const decoded = request.currentUser!;

      // OTP dikirim ke nomor di tabel officers (request-otp melakukan lookup
      // officers). Akun tansa officer tidak punya jalur OTP → tolak.
      if (!decoded.officerId) {
        return sendError(reply, 403, 'FORBIDDEN_ROLE', 'Fitur kata sandi mandiri khusus petugas');
      }

      const body = setPasswordSchema.parse(request.body);

      const userRes = await db.select().from(users).where(eq(users.id, decoded.userId)).limit(1);
      const user = userRes[0];

      if (!user) {
        return sendError(reply, 404, 'USER_NOT_FOUND', 'User tidak ditemukan');
      }
      if (!user.isActive) {
        return sendError(reply, 403, 'ACCOUNT_DISABLED', 'Akun Anda tidak aktif');
      }

      // OTP hanya boleh untuk akun yang sedang login: body.phone harus
      // mengarah ke nomor petugas ini (varian 08xx/62xx diterima). Acuannya
      // officers.phone — target pengiriman OTP — karena PUT /officers hanya
      // memperbarui nomor di tabel officers, sehingga users.phone bisa
      // menyimpang (kasus nyata: officer ...666 vs user ...333).
      const officerRow = await db.query.officers.findFirst({
        where: eq(officers.id, decoded.officerId),
      });
      const phoneVariants = getPhoneLookupVariants(body.phone);
      const phoneIsAccountOwner =
        !!officerRow && phoneVariants.includes(officerRow.phone);
      if (!phoneIsAccountOwner && !phoneVariants.includes(user.phone)) {
        return sendError(reply, 403, 'PHONE_MISMATCH', 'Nomor HP tidak cocok dengan akun ini');
      }

      if (await otpService.isLockedOut(body.phone)) {
        await otpService.delete(body.phone);
        await otpService.clearAttempts(body.phone);
        return sendError(reply, 429, 'OTP_TOO_MANY_ATTEMPTS', 'Terlalu banyak percobaan, minta OTP baru');
      }

      const isValidOtp = await otpService.verify(body.phone, body.otp);
      if (!isValidOtp) {
        await otpService.recordFailedAttempt(body.phone);
        try {
          await insertActivityLog({
            actionType: 'FAILED_OTP',
            userId: user.id,
            officerId: decoded.officerId,
            entityType: 'auth',
            entityId: user.id,
            newData: { reason: 'PASSWORD_CHANGE_INVALID_OTP' },
            ipAddress: request.ip,
            userAgent: (request.headers['user-agent'] as string) || null,
          });
        } catch (err) {
          request.log.error({ err }, 'FAILED_OTP audit log failed');
        }
        return sendError(reply, 401, 'INVALID_OTP', 'OTP tidak valid atau sudah expired');
      }

      // Konsumsi OTP agar tidak bisa dipakai ulang (verify sudah atomik).
      await otpService.clearAttempts(body.phone);
      await otpService.delete(body.phone);

      const wasSetBefore = user.passwordSetAt != null;
      const now = new Date();
      const passwordHash = await bcrypt.hash(body.new_password, 10);
      await db
        .update(users)
        .set({ passwordHash, passwordSetAt: now, updatedAt: now })
        .where(eq(users.id, user.id));

      // Cabut sesi perangkat LAIN; sesi yang membawa permintaan ini tetap
      // hidup. Daftar perangkat diturunkan dari tabel user_sessions (bukan
      // registry Redis) agar sesi yang tercatat sebelum Redis tersedia tetap
      // ikut tercabut.
      const currentDeviceId = decoded.did;
      const activeSessions = await db
        .select({ deviceId: userSessions.deviceId })
        .from(userSessions)
        .where(
          and(eq(userSessions.userId, user.id), isNull(userSessions.revokedAt)),
        );

      let revokedCount = 0;
      for (const row of activeSessions) {
        const did = row.deviceId;
        if (!did || did === currentDeviceId) {
          continue;
        }
        // Denylist refresh token perangkat itu + tandai baris sesinya.
        await revokeDeviceSession(user.id, did);
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() } as any)
          .where(
            and(
              eq(userSessions.userId, user.id),
              eq(userSessions.deviceId, did),
              isNull(userSessions.revokedAt),
            ),
          )
          .catch(() => {});
        revokedCount += 1;
      }

      try {
        await insertActivityLog({
          actionType: wasSetBefore ? 'PASSWORD_CHANGED' : 'PASSWORD_SET',
          userId: user.id,
          officerId: decoded.officerId,
          entityType: 'auth',
          entityId: user.id,
          newData: { method: 'otp', revoked_devices: revokedCount },
          ipAddress: request.ip,
          userAgent: (request.headers['user-agent'] as string) || null,
        });
      } catch (err) {
        request.log.error({ err }, 'PASSWORD_SET audit log failed');
      }

      return sendSuccess(reply, {
        message: 'Kata sandi tersimpan',
        password_set_at: now.toISOString(),
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      }
      if (isJwtErrorLike(error) && (error.statusCode === 401 || error.code?.includes('JWT'))) {
        return sendError(reply, 401, 'UNAUTHORIZED', 'Token tidak valid atau expired');
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // ============ Session Management ============

  // GET /auth/sessions — daftar sesi aktif
  fastify.get('/sessions', accountSession, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const decoded = request.currentUser!;

      const sessions = await getUserSessions(decoded.userId);

      return sendSuccess(reply, sessions.map(s => ({
        id: s.id,
        device_label: s.deviceLabel,
        ip_address: s.ipAddress,
        last_used_at: s.lastUsedAt,
        created_at: s.createdAt,
        is_current: !!decoded.did && (s.deviceId ?? s.jti) === decoded.did,
      })));
    } catch (error: unknown) {
      if (isJwtErrorLike(error) && (error.statusCode === 401 || error.code?.includes('JWT'))) {
        return sendError(reply, 401, 'UNAUTHORIZED', 'Token tidak valid atau expired');
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // DELETE /auth/sessions/:id — cabut 1 sesi
  fastify.delete('/sessions/:id', accountSession, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const decoded = request.currentUser!;
      const { id } = request.params as { id: string };

      // Cari session untuk mendapatkan jti dan deviceId
      const session = await db.query.userSessions.findFirst({
        where: and(eq(userSessions.id, id), eq(userSessions.userId, decoded.userId), isNull(userSessions.revokedAt)),
      });

      if (!session) {
        return sendError(reply, 404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan atau sudah dicabut');
      }

      // Revoke di Redis (FIX P0-2: sebelumnya hanya set revokedAt di DB, Redis tidak disentuh)
      // Target = device milik sesi yang dicabut; JANGAN pakai decoded.did
      // (itu device pemanggil saat ini).
      const sessionDeviceId = session.deviceId || session.jti;
      await revokeDeviceSession(decoded.userId, sessionDeviceId);

      await db.update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(
          eq(userSessions.userId, decoded.userId),
          isNull(userSessions.revokedAt),
          session.deviceId ? eq(userSessions.deviceId, session.deviceId) : eq(userSessions.id, id),
        ));

      return sendSuccess(reply, { message: 'Sesi berhasil dicabut' });
    } catch (error: unknown) {
      if (isJwtErrorLike(error) && (error.statusCode === 401 || error.code?.includes('JWT'))) {
        return sendError(reply, 401, 'UNAUTHORIZED', 'Token tidak valid atau expired');
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // DELETE /auth/sessions — cabut semua sesi lain (logout other devices)
  fastify.delete('/sessions', accountSession, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const decoded = request.currentUser!;

      const { jti } = request.user as { jti?: string };
      const currentDeviceId = decoded.did || jti;
      const revokedDeviceIds = await revokeAllUserSessions(decoded.userId, currentDeviceId);

      // Tandai revokedAt di DB untuk semua device yang di-revoke
      for (const did of revokedDeviceIds) {
        await db.update(userSessions)
          .set({ revokedAt: new Date() } as any)
          .where(and(
            eq(userSessions.userId, decoded.userId),
            eq(userSessions.deviceId, did),
            isNull(userSessions.revokedAt),
          ))
          .catch(() => {});
      }

      return sendSuccess(reply, {
        message: `${revokedDeviceIds.length} sesi lain berhasil dicabut`,
        revoked_count: revokedDeviceIds.length,
      });
    } catch (error: unknown) {
      if (isJwtErrorLike(error) && (error.statusCode === 401 || error.code?.includes('JWT'))) {
        return sendError(reply, 401, 'UNAUTHORIZED', 'Token tidak valid atau expired');
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });
}

export default authRoutes;

