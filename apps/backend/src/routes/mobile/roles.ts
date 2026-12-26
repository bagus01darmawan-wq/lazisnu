import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { authorize } from '../../middleware/auth';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import { isAppError } from '../../utils/AppError';
import { deviceTokenSchema, webPushSubscriptionSchema, webPushUnsubscribeSchema } from './schemas';
import { getWebPushConfig } from '../../services/webPush';
import { removeWebPushSubscription, saveWebPushSubscription } from '../../services/webPushSubscriptions';
import {
  getKeuanganHistory,
  getKeuanganInbox,
  getPeriodInfo,
  getRantingSetoranList,
  getStafSummary,
  saveDeviceToken,
  removeDeviceToken,
} from '../../services/mobileRoles';
import { resolveDisplayPeriod } from '../../services/periodState';
import { currentOperationalPeriod } from '../../utils/operationalTimeZone';

function actorOf(request: FastifyRequest) {
  const user = request.currentUser!;
  return {
    userId: user.userId,
    role: user.role,
    branchId: user.branchId ?? null,
    districtId: user.districtId ?? null,
    officerId: user.officerId ?? null,
  };
}

function periodOf(request: FastifyRequest): { year: number; month: number } {
  const query = request.query as { year?: string; month?: string };
  const now = currentOperationalPeriod();
  return {
    year: query.year ? z.coerce.number().int().min(2020).max(2100).parse(query.year) : now.year,
    month: query.month ? z.coerce.number().int().min(1).max(12).parse(query.month) : now.month,
  };
}

/**
 * Default periode untuk layar berbasis aksi (mis. Persetujuan staf): pakai
 * `display_period` cakupan pengguna; query eksplisit tetap menang.
 */
async function displayPeriodOf(request: FastifyRequest): Promise<{ year: number; month: number }> {
  const query = request.query as { year?: string; month?: string };
  if (query.year || query.month) return periodOf(request);
  const actor = actorOf(request);
  const display = await resolveDisplayPeriod({
    role: actor.role,
    officerId: actor.officerId ?? undefined,
    branchId: actor.branchId ?? undefined,
    districtId: actor.districtId ?? undefined,
  });
  return display ?? currentOperationalPeriod();
}

function sendAppError(reply: FastifyReply, error: unknown, logger?: { error: (e: unknown) => void }) {
  if (isAppError(error)) {
    return sendError(reply, error.statusCode, error.code, error.message, error.details);
  }
  if (error instanceof z.ZodError) {
    return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
  }
  return sendInternalError(reply, error, logger);
}

/**
 * C1-T9 — endpoint peran mobile (1 APK, tampil beda per kartu).
 * Penjaga peran ganda: authorize() di route + cek scope di service.
 */
export async function rolesRoutes(fastify: FastifyInstance) {
  // GET /mobile/period-info?year=&month= — batas + status + countdown.
  // Semua peran terautentikasi (chip toleransi & countdown semua kartu).
  fastify.get('/period-info', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { year, month } = periodOf(request);
      return sendSuccess(reply, getPeriodInfo(year, month, new Date()));
    } catch (error: unknown) {
      return sendAppError(reply, error, fastify.log);
    }
  });

  // POST /mobile/device-token — simpan fcm_token milik sendiri (fondasi T11).
  fastify.post('/device-token', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = deviceTokenSchema.parse(request.body);
      const user = request.currentUser!;
      return sendSuccess(reply, await saveDeviceToken(user.userId, body.fcm_token));
    } catch (error: unknown) {
      return sendAppError(reply, error, fastify.log);
    }
  });

  // DELETE /mobile/device-token — revoke only the caller's matching binding.
  fastify.delete('/device-token', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = deviceTokenSchema.parse(request.body);
      return sendSuccess(reply, await removeDeviceToken(request.currentUser!.userId, body.fcm_token));
    } catch (error: unknown) {
      return sendAppError(reply, error, fastify.log);
    }
  });

  // Batch 12: konfigurasi Web Push (kunci publik VAPID untuk browser).
  fastify.get('/web-push/config', async (_request: FastifyRequest, reply: FastifyReply) => {
    try {
      return sendSuccess(reply, getWebPushConfig());
    } catch (error: unknown) {
      return sendAppError(reply, error, fastify.log);
    }
  });

  // POST /mobile/web-push/subscriptions — ikat browser ke akun sesi login.
  fastify.post('/web-push/subscriptions', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = webPushSubscriptionSchema.parse(request.body);
      const userAgent = typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : null;
      return sendSuccess(reply, await saveWebPushSubscription(request.currentUser!.userId, body, userAgent));
    } catch (error: unknown) {
      return sendAppError(reply, error, fastify.log);
    }
  });

  // DELETE /mobile/web-push/subscriptions — hanya milik akun pemanggil.
  fastify.delete('/web-push/subscriptions', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = webPushUnsubscribeSchema.parse(request.body);
      return sendSuccess(reply, await removeWebPushSubscription(request.currentUser!.userId, body.endpoint));
    } catch (error: unknown) {
      return sendAppError(reply, error, fastify.log);
    }
  });

  // GET /mobile/staf/ringkasan — Staf Pengumpulan (setuju/monitor).
  fastify.get(
    '/staf/ringkasan',
    { preHandler: [authorize('STAF_PENGUMPULAN')] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { year, month } = await displayPeriodOf(request);
        return sendSuccess(reply, await getStafSummary(actorOf(request), year, month, new Date()));
      } catch (error: unknown) {
        return sendAppError(reply, error, fastify.log);
      }
    },
  );

  // GET /mobile/keuangan/inbox — Staf Keuangan (TTD kedua + unduh).
  fastify.get(
    '/keuangan/inbox',
    { preHandler: [authorize('STAF_KEUANGAN')] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { year, month } = periodOf(request);
        return sendSuccess(reply, await getKeuanganInbox(actorOf(request), year, month));
      } catch (error: unknown) {
        return sendAppError(reply, error, fastify.log);
      }
    },
  );
  // GET /mobile/keuangan/history — arsip BA PPK FINAL ranting (unduh PDF).
  fastify.get(
    '/keuangan/history',
    { preHandler: [authorize('STAF_KEUANGAN')] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { year, month } = periodOf(request);
        return sendSuccess(reply, await getKeuanganHistory(actorOf(request), year, month));
      } catch (error: unknown) {
        return sendAppError(reply, error, fastify.log);
      }
    },
  );

  // GET /mobile/ranting/setoran — Admin Ranting: daftar semua setoran PPK
  // rantingnya pada periode tampilan (termasuk yang macet needs_force).
  fastify.get(
    '/ranting/setoran',
    { preHandler: [authorize('ADMIN_RANTING')] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const { year, month } = periodOf(request);
        return sendSuccess(reply, await getRantingSetoranList(actorOf(request), year, month));
      } catch (error: unknown) {
        return sendAppError(reply, error, fastify.log);
      }
    },
  );
}
