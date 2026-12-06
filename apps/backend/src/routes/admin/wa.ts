import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { eq, desc, ilike, or, and, sql, inArray, gte, lt, isNull } from 'drizzle-orm';
import { authorize } from '../../middleware/auth';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import { getWhatsAppQueue } from '../../services/whatsapp';
import { getPaginationParams, formatPaginatedResponse } from '../../utils/pagination';
import { fetchGatewayBranchJobs, type DeliveryStatus } from '../../services/gatewayDeliveryStatus';

export async function getSafeWhatsAppQueueStats(request: FastifyRequest) {
  try {
    const queue = getWhatsAppQueue();
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getCompletedCount(),
      queue.getFailedCount(),
      queue.getDelayedCount(),
    ]);

    return {
      sent: completed,
      pending: waiting + active + delayed,
      failed
    };
  } catch (error) {
    request.log.warn({ err: error }, 'Failed to fetch WhatsApp queue stats');
    return {
      sent: 0,
      pending: 0,
      failed: 0
    };
  }
}

export type WaAccessScope =
  | { kind: 'branch'; branchId: string }
  | { kind: 'district'; districtId: string; branchId?: string };

export type WaAccessScopeResult =
  | { ok: true; scope: WaAccessScope }
  | { ok: false; message: string };

/**
 * GW-02: satu keputusan cakupan untuk /wa/logs dan /wa/summary.
 * Fail-closed — akun tanpa penetapan branch/district, atau branch_id di luar
 * cakupan akunnya, ditolak; tidak pernah jatuh ke "tanpa syarat = semua".
 * `requestedBranchInDistrict` hanya relevan untuk ADMIN_KECAMATAN dengan
 * parameter branch_id; pemanggil memverifikasinya ke tabel branches.
 */
export function resolveWaAccessScope(
  user: { role: string; branchId?: string; districtId?: string },
  requestedBranchId?: string,
  requestedBranchInDistrict = false,
): WaAccessScopeResult {
  if (user.role === 'ADMIN_RANTING') {
    if (!user.branchId) return { ok: false, message: 'Ranting akun belum ditetapkan' };
    if (requestedBranchId && requestedBranchId !== user.branchId) {
      return { ok: false, message: 'Ranting di luar akun Anda' };
    }
    return { ok: true, scope: { kind: 'branch', branchId: user.branchId } };
  }
  if (user.role === 'ADMIN_KECAMATAN') {
    if (!user.districtId) return { ok: false, message: 'Kecamatan akun belum ditetapkan' };
    if (requestedBranchId) {
      if (!requestedBranchInDistrict) return { ok: false, message: 'Ranting bukan bagian kecamatan akun Anda' };
      return { ok: true, scope: { kind: 'district', districtId: user.districtId, branchId: requestedBranchId } };
    }
    return { ok: true, scope: { kind: 'district', districtId: user.districtId } };
  }
  return { ok: false, message: 'Anda tidak memiliki akses ke resource ini' };
}

export async function waRoutes(fastify: FastifyInstance) {
  const adminOnly = authorize('ADMIN_KECAMATAN', 'ADMIN_RANTING');
  // DLQ WhatsApp = fitur infrastruktur MWC. Antrean BullMQ bersifat GLOBAL
  // (tidak di-scope per ranting), sehingga melihat, meretry, dan membersihkan
  // job gagal hanya untuk ADMIN_KECAMATAN — sejajar dengan halaman WA Monitor
  // yang menyembunyikan panel DLQ dari role lain.
  const kecamatanOnly = authorize('ADMIN_KECAMATAN');

  async function resolveScopeForRequest(
    user: { role: string; branchId?: string; districtId?: string },
    requestedBranchId?: string,
  ): Promise<WaAccessScopeResult> {
    let requestedBranchInDistrict = false;
    if (user.role === 'ADMIN_KECAMATAN' && user.districtId && requestedBranchId) {
      const branch = await db.query.branches.findFirst({
        where: eq(schema.branches.id, requestedBranchId),
        columns: { districtId: true },
      });
      requestedBranchInDistrict = branch?.districtId === user.districtId;
    }
    return resolveWaAccessScope(user, requestedBranchId, requestedBranchInDistrict);
  }

  function districtBranchIdsSubquery(districtId: string) {
    return db
      .select({ id: schema.branches.id })
      .from(schema.branches)
      .where(eq(schema.branches.districtId, districtId));
  }

  function scopedCollectionIdsSubquery(scope: WaAccessScope) {
    const scopedCanIdsSubquery = scope.kind === 'branch' || scope.branchId
      ? db.select({ canId: schema.cans.id }).from(schema.cans).where(eq(schema.cans.branchId, scope.branchId!))
      : db.select({ canId: schema.cans.id }).from(schema.cans).where(inArray(schema.cans.branchId, districtBranchIdsSubquery(scope.districtId)));
    return db
      .select({ colId: schema.collections.id })
      .from(schema.collections)
      .where(inArray(schema.collections.canId, scopedCanIdsSubquery));
  }

  function scopedGatewayBranchCondition(scope: WaAccessScope) {
    if (scope.kind === 'branch' || scope.branchId) {
      return or(isNull(schema.notifications.gatewayBranchId), eq(schema.notifications.gatewayBranchId, scope.branchId!));
    }
    return or(isNull(schema.notifications.gatewayBranchId), inArray(schema.notifications.gatewayBranchId, districtBranchIdsSubquery(scope.districtId)));
  }

  // GET /admin/wa/logs - Real Notification Logs from DB
  fastify.get('/wa/logs', { preHandler: [adminOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const query = request.query as any;
      const scopeResult = await resolveScopeForRequest(user, query.branch_id);
      if (!scopeResult.ok) return sendError(reply, 403, 'FORBIDDEN', scopeResult.message);
      const scope = scopeResult.scope;
      const { page, limit, offset } = getPaginationParams(query);

      const conditions: any[] = [];
      if (query.search) {
        conditions.push(or(
          ilike(schema.notifications.recipientName, `%${query.search}%`),
          ilike(schema.notifications.recipientPhone, `%${query.search}%`),
          ilike(schema.notifications.messageContent, `%${query.search}%`)
        ));
      }

      // Scope bersama logs & summary (GW-02): ranting hanya branchnya,
      // kecamatan hanya distriknya (atau satu branch di dalamnya).
      conditions.push(inArray(schema.notifications.collectionId, scopedCollectionIdsSubquery(scope)));
      conditions.push(scopedGatewayBranchCondition(scope));

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [logs, total] = await Promise.all([
        db.query.notifications.findMany({
          where: whereClause,
          limit,
          offset,
          orderBy: [desc(schema.notifications.createdAt)],
        }),
        db.select({ count: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(whereClause)
          .then(res => Number(res[0].count))
      ]);

      // Only fetch gateway jobs for branches already authorized by the query.
      const branches = [...new Set(logs.filter((item) => item.gatewayRequestId && item.gatewayBranchId).map((item) => item.gatewayBranchId!))];
      const gateway = new Map<string, Map<string, DeliveryStatus> | null>();
      for (let i = 0; i < branches.length; i += 10) {
        await Promise.all(branches.slice(i, i + 10).map(async (branch) => {
          try { gateway.set(branch, await fetchGatewayBranchJobs(branch)); } catch { gateway.set(branch, null); }
        }));
      }
      const monitoredLogs = await Promise.all(logs.map(async (item) => {
        const {
          gatewayRequestId: _requestId,
          gatewayBranchId: _branchId,
          gatewayPayloadHash: _payloadHash,
          gatewayDeliveryStatus: _storedDeliveryStatus,
          gatewayCheckedAt: _checkedAt,
          ...safe
        } = item;
        if (!item.gatewayRequestId || !item.gatewayBranchId) return { ...safe, delivery: null };
        const latest = gateway.get(item.gatewayBranchId)?.get(item.gatewayRequestId);
        if (!latest) return { ...safe, delivery: { status: item.gatewayDeliveryStatus ?? 'unknown', stale: true, checkedAt: item.gatewayCheckedAt } };
        const now = new Date();
        // A delayed snapshot must not replace stronger evidence already saved.
        const previous = schema.notifications.gatewayDeliveryStatus;
        const resolvedDelivery = sql<DeliveryStatus>`case
          when ${previous} = 'read' or ${latest} = 'read' then 'read'
          when ${previous} = 'delivered' or ${latest} = 'delivered' then 'delivered'
          when ${previous} = 'rejected' or ${latest} = 'rejected' then 'rejected'
          when ${previous} = 'server' or ${latest} = 'server' then 'server'
          when ${previous} = 'submitted' then 'submitted'
          else ${latest}
        end`;
        const updated = await db.update(schema.notifications).set({
          gatewayDeliveryStatus: resolvedDelivery,
          status: sql`case
            when (${resolvedDelivery}) in ('read', 'delivered', 'server', 'submitted') then 'SENT'
            when (${resolvedDelivery}) in ('rejected', 'expired', 'cancelled', 'blocked') then 'FAILED'
            else 'PENDING'
          end`,
          gatewayCheckedAt: now,
        }).where(eq(schema.notifications.id, item.id)).returning({ delivery: schema.notifications.gatewayDeliveryStatus, status: schema.notifications.status }).catch(() => []);
        const status = updated[0]?.delivery ?? latest;
        return { ...safe, status: updated[0]?.status ?? item.status, delivery: { status, stale: false, checkedAt: now } };
      }));

      // Get safe BullMQ stats for the dashboard header
      const stats = await getSafeWhatsAppQueueStats(request);

      return sendSuccess(reply, {
        ...formatPaginatedResponse(monitoredLogs, total, page, limit, 'logs'),
        stats
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /admin/wa/failed
  fastify.get('/wa/failed', { preHandler: [kecamatanOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const queue = getWhatsAppQueue();
      const failedJobs = await queue.getFailed();
      
      const formattedJobs = failedJobs.map(job => ({
        id: job.id,
        name: job.name,
        data: job.data,
        failedReason: job.failedReason,
        timestamp: job.timestamp,
        finishedOn: job.finishedOn,
        attemptsMade: job.attemptsMade,
      }));

      return sendSuccess(reply, {
        total: formattedJobs.length,
        jobs: formattedJobs,
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /admin/wa/retry/:id
  fastify.post('/wa/retry/:id', { preHandler: [kecamatanOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const queue = getWhatsAppQueue();
      const job = await queue.getJob(id);

      if (!job) {
        return sendError(reply, 404, 'NOT_FOUND', 'Job tidak ditemukan');
      }

      await job.retry();

      request.auditContext = {
        oldData: { jobId: id, state: 'failed' },
        newData: { jobId: id, state: 'retried' },
      };

      return sendSuccess(reply, {
        message: 'Job berhasil dijadwalkan ulang',
        jobId: id,
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /admin/wa/flush-failed
  fastify.post('/wa/flush-failed', { preHandler: [kecamatanOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const queue = getWhatsAppQueue();
      await queue.clean(0, 1000, 'failed'); // Clean failed jobs older than 0ms, limit 1000

      request.auditContext = {
        oldData: null,
        newData: { action: 'flush_failed' },
      };

      return sendSuccess(reply, {
        message: 'Antrean job gagal berhasil dibersihkan',
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /admin/wa/summary - Historical WA stats from DB
  fastify.get('/wa/summary', { preHandler: [adminOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const query = request.query as { period?: string; year?: string; month?: string; branch_id?: string };
      const now = new Date();

      // Scope bersama logs & summary (GW-02), fail-closed: akun tanpa
      // penetapan branch/district atau branch_id di luar cakupannya ditolak,
      // tidak pernah jatuh ke ringkasan global.
      const scopeResult = await resolveScopeForRequest(user, query.branch_id);
      if (!scopeResult.ok) return sendError(reply, 403, 'FORBIDDEN', scopeResult.message);
      const scopeConditions: any[] = [
        inArray(schema.notifications.collectionId, scopedCollectionIdsSubquery(scopeResult.scope)),
      ];

      // Build date conditions based on period
      const dateConditions: any[] = [];
      if (query.period === 'month' && query.year && query.month) {
        const year = parseInt(query.year);
        const month = parseInt(query.month);
        const monthStart = new Date(year, month - 1, 1);
        const monthEnd = new Date(year, month, 1);
        dateConditions.push(
          and(
            gte(schema.notifications.createdAt, monthStart),
            lt(schema.notifications.createdAt, monthEnd)
          )
        );
      } else if (query.period === 'week') {
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - 6);
        weekStart.setHours(0, 0, 0, 0);
        dateConditions.push(gte(schema.notifications.createdAt, weekStart));
      } else if (query.period === 'today') {
        const todayStart = new Date(now);
        todayStart.setHours(0, 0, 0, 0);
        dateConditions.push(gte(schema.notifications.createdAt, todayStart));
      }

      const allConditions = [...scopeConditions, ...dateConditions];
      const whereClause = allConditions.length > 0 ? and(...allConditions) : undefined;

      // Overall counts by status. `total_sent` adalah status DB SENT
      // ("Pengiriman sudah diproses" di UI) — termasuk gateway `submitted`,
      // jadi bukan bukti sampai. Bukti sampai dihitung terpisah dari
      // gatewayDeliveryStatus tersimpan (diperbarui saat /wa/logs dibaca),
      // karena itu label UI-nya "per pemeriksaan terakhir".
      const [sentCount, failedCount, pendingCount, totalCount, arrivedCount, readCount] = await Promise.all([
        db.select({ count: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(and(whereClause, eq(schema.notifications.status, 'SENT')))
          .then(res => Number(res[0].count)),
        db.select({ count: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(and(whereClause, eq(schema.notifications.status, 'FAILED')))
          .then(res => Number(res[0].count)),
        db.select({ count: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(and(whereClause, eq(schema.notifications.status, 'PENDING')))
          .then(res => Number(res[0].count)),
        db.select({ count: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(whereClause)
          .then(res => Number(res[0].count)),
        db.select({ count: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(and(whereClause, inArray(schema.notifications.gatewayDeliveryStatus, ['delivered', 'read'])))
          .then(res => Number(res[0].count)),
        db.select({ count: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(and(whereClause, eq(schema.notifications.gatewayDeliveryStatus, 'read')))
          .then(res => Number(res[0].count)),
      ]);

      // Success rate lama (SENT dari yang selesai) dipertahankan sebagai
      // `success_rate`; `delivery_success_rate` memakai bukti sampai.
      const completedTotal = sentCount + failedCount;
      const successRate = completedTotal > 0 ? Math.round((sentCount / completedTotal) * 100) : 0;
      const arrivedTotal = arrivedCount + failedCount;
      const deliverySuccessRate = arrivedTotal > 0 ? Math.round((arrivedCount / arrivedTotal) * 100) : 0;

      // Daily trend for last 7 days
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - 6);
      weekStart.setHours(0, 0, 0, 0);

      const dailyStats = await db
        .select({
          date: sql<Date>`DATE(${schema.notifications.createdAt})`,
          sent: sql<number>`count(*) filter (where ${schema.notifications.status} = 'SENT')`,
          failed: sql<number>`count(*) filter (where ${schema.notifications.status} = 'FAILED')`,
          pending: sql<number>`count(*) filter (where ${schema.notifications.status} = 'PENDING')`,
        })
        .from(schema.notifications)
        .where(and(
          ...scopeConditions,
          gte(schema.notifications.createdAt, weekStart)
        ))
        .groupBy(sql`DATE(${schema.notifications.createdAt})`)
        .orderBy(sql`DATE(${schema.notifications.createdAt})`);

      // Fill missing days with zeros
      const daysMap = new Map<string, {
        date: string;
        sent: number;
        failed: number;
        pending: number;
      }>();
      dailyStats.forEach(d => {
        const dateStr = d.date instanceof Date ? d.date.toISOString().split('T')[0] : String(d.date);
        daysMap.set(dateStr, {
          date: dateStr,
          sent: Number(d.sent),
          failed: Number(d.failed),
          pending: Number(d.pending),
        });
      });

      const dailyTrends: Array<{
        date: string;
        day: string;
        sent: number;
        failed: number;
        pending: number;
      }> = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(weekStart);
        d.setDate(weekStart.getDate() + i);
        const dateStr = d.toISOString().split('T')[0];
        const dayName = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][d.getDay()];
        const existing = daysMap.get(dateStr);
        dailyTrends.push(existing ? { ...existing, day: dayName } : { date: dateStr, day: dayName, sent: 0, failed: 0, pending: 0 });
      }

      // Per ranting breakdown (only for ADMIN_KECAMATAN)
      let byBranch: Array<{
        branch_id: string;
        branch_name: string;
        sent: number;
        failed: number;
        pending: number;
        total: number;
      }> = [];
      if (user.role === 'ADMIN_KECAMATAN') {
        const branchStats = await db
          .select({
            branchId: schema.branches.id,
            branchName: schema.branches.name,
            sent: sql<number>`count(*) filter (where ${schema.notifications.status} = 'SENT')`,
            failed: sql<number>`count(*) filter (where ${schema.notifications.status} = 'FAILED')`,
            pending: sql<number>`count(*) filter (where ${schema.notifications.status} = 'PENDING')`,
          })
          .from(schema.notifications)
          .innerJoin(schema.collections, eq(schema.notifications.collectionId, schema.collections.id))
          .innerJoin(schema.cans, eq(schema.collections.canId, schema.cans.id))
          .innerJoin(schema.branches, eq(schema.cans.branchId, schema.branches.id))
          .where(and(
            ...scopeConditions,
            ...dateConditions
          ))
          .groupBy(schema.branches.id, schema.branches.name)
          .orderBy(schema.branches.name);

        byBranch = branchStats.map(b => ({
          branch_id: b.branchId,
          branch_name: b.branchName,
          sent: Number(b.sent),
          failed: Number(b.failed),
          pending: Number(b.pending),
          total: Number(b.sent) + Number(b.failed) + Number(b.pending),
        }));
      }

      return sendSuccess(reply, {
        summary: {
          total_sent: sentCount,
          total_failed: failedCount,
          total_pending: pendingCount,
          total: totalCount,
          total_delivered: arrivedCount,
          total_read: readCount,
          success_rate: successRate,
          delivery_success_rate: deliverySuccessRate,
        },
        daily_trends: dailyTrends,
        by_branch: byBranch,
        period: query.period || 'all',
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });
}
