import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { eq, desc, ilike, or, and, sql, inArray, gte, lt, isNull } from 'drizzle-orm';
import { authorize } from '../../middleware/auth';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import { getWhatsAppQueue } from '../../services/whatsapp';
import { getPaginationParams, formatPaginatedResponse } from '../../utils/pagination';
import { deliveryFromMergedAttempts, fetchGatewayBranchJobs, fetchGatewayRecipientStops, mergeGatewayAttempts, type GatewayAttempt, type GatewayJobSnapshot } from '../../services/gatewayDeliveryStatus';
import { normalizePhoneTo62 } from '../../utils/phone';
import { cleanScopedFailedJobs } from '../../services/waMonitorQueue';
import { getLatestCollectionCondition } from '../../services/collectionSubmission';
import { missingWhatsappReason } from '../../services/waMonitorMissing';
import { persistMonitorSnapshot } from '../../services/waMonitorSnapshot';

const MAX_MONITOR_QUEUE_JOBS = 10_000;

function belongsToBranches(data: unknown, branches: Set<string>): boolean {
  if (!data || typeof data !== 'object') return false;
  const branchId = (data as { branchId?: unknown }).branchId;
  return typeof branchId === 'string' && branches.has(branchId);
}

function visibleAttempts(attempts: GatewayAttempt[]) {
  return attempts.map(({ started, finished, result, late, late_at, receipt, receipt_at }) => ({
    started, finished, result, late, lateAt: late_at, receipt, receiptAt: receipt_at,
  }));
}

export async function getSafeWhatsAppQueueStats(request: FastifyRequest, branchIds: string[]) {
  try {
    if (branchIds.length === 0) return { sent: 0, pending: 0, failed: 0 };
    const queue = getWhatsAppQueue();
    const states = ['wait', 'paused', 'active', 'completed', 'failed', 'delayed'] as const;
    const allowed = new Set(branchIds);
    const counts: number[] = [];
    let totalScanned = 0;
    for (const state of states) {
      const remaining = MAX_MONITOR_QUEUE_JOBS - totalScanned;
      const jobs = await queue.getJobs([state], 0, remaining);
      if (jobs.length > remaining) {
        request.log.warn('WhatsApp queue stats exceed the monitor limit');
        return null;
      }
      totalScanned += jobs.length;
      counts.push(jobs.filter((job) => belongsToBranches(job.data, allowed)).length);
    }
    return {
      sent: counts[3],
      pending: counts[0] + counts[1] + counts[2] + counts[5],
      failed: counts[4],
    };
  } catch (error) {
    request.log.warn({ err: error }, 'Failed to fetch WhatsApp queue stats');
    return null;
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
  // (tidak di-scope per ranting), sehingga melihat dan membersihkan job gagal
  // hanya untuk ADMIN_KECAMATAN. Cakupan distrik antrean tetap perlu ditinjau.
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

  async function scopedBranchIds(scope: WaAccessScope): Promise<string[]> {
    if (scope.kind === 'branch') return [scope.branchId];
    if (scope.branchId) return [scope.branchId];
    const rows = await db.select({ id: schema.branches.id }).from(schema.branches)
      .where(eq(schema.branches.districtId, scope.districtId));
    return rows.map((row) => row.id);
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
      const branches = [...new Set(logs.filter((item) => item.gatewayBranchId).map((item) => item.gatewayBranchId!))];
      const gateway = new Map<string, Map<string, GatewayJobSnapshot> | null>();
      const stops = new Map<string, Map<string, boolean> | null>();
      for (let i = 0; i < branches.length; i += 10) {
        await Promise.all(branches.slice(i, i + 10).map(async (branch) => {
          const rows = logs.filter((item) => item.gatewayBranchId === branch);
          const phones = [...new Set(rows.map((item) => normalizePhoneTo62(item.recipientPhone))
            .filter((phone) => /^62\d{5,13}$/.test(phone)))];
          await Promise.all([
            (async () => {
              if (!rows.some((item) => item.gatewayRequestId)) return;
              try { gateway.set(branch, await fetchGatewayBranchJobs(branch)); } catch { gateway.set(branch, null); }
            })(),
            (async () => {
              if (phones.length === 0) return;
              try { stops.set(branch, await fetchGatewayRecipientStops(branch, phones)); } catch { stops.set(branch, null); }
            })(),
          ]);
        }));
      }
      const monitoredLogs = await Promise.all(logs.map(async (item) => {
        const {
          gatewayRequestId: _requestId,
          gatewayBranchId: _branchId,
          gatewayPayloadHash: _payloadHash,
          gatewayDeliveryStatus: _storedDeliveryStatus,
          gatewayCheckedAt: _checkedAt,
          gatewayTerminalStatus: _terminalStatus,
          gatewayHadUnknown: _hadUnknown,
          gatewayLateSubmitted: _lateSubmitted,
          gatewayAttempts: _attempts,
          gatewayPollAttemptedAt: _pollAttemptedAt,
          ...safe
        } = item;
        const phone = normalizePhoneTo62(item.recipientPhone);
        const recipientStopped = item.gatewayBranchId ? stops.get(item.gatewayBranchId)?.get(phone) ?? null : null;
        if (!item.gatewayRequestId || !item.gatewayBranchId) return { ...safe, recipientStopped, delivery: null };
        const latest = gateway.get(item.gatewayBranchId)?.get(item.gatewayRequestId);
        if (!latest) return { ...safe, recipientStopped, delivery: {
          status: item.gatewayDeliveryStatus ?? 'unknown',
          stale: true,
          checkedAt: item.gatewayCheckedAt,
          terminalStatus: item.gatewayTerminalStatus,
          hadUnknown: item.gatewayHadUnknown,
          lateSubmitted: item.gatewayLateSubmitted,
          attempts: visibleAttempts(item.gatewayAttempts ?? []),
          persistenceFailed: false,
        } };
        const now = new Date();
        const updated = await persistMonitorSnapshot({
          id: item.id, branchId: item.gatewayBranchId, requestId: item.gatewayRequestId,
        }, latest, now).catch((error) => {
          request.log.warn({ err: error }, 'Failed to persist WhatsApp delivery status');
          return null;
        });
        const attempts = updated?.attempts ?? mergeGatewayAttempts(item.gatewayAttempts ?? [], latest.attempts);
        const status = updated?.delivery ?? deliveryFromMergedAttempts(item.gatewayDeliveryStatus, latest.status, attempts);
        const dbStatus = ['read', 'delivered', 'server', 'submitted'].includes(status) ? 'SENT'
          : ['rejected', 'expired', 'cancelled', 'blocked'].includes(status) ? 'FAILED' : 'PENDING';
        return {
          ...safe,
          recipientStopped,
          status: updated?.status ?? dbStatus,
          delivery: {
            status,
            stale: false,
            checkedAt: updated?.checkedAt ?? now,
            terminalStatus: updated?.terminalStatus ?? item.gatewayTerminalStatus ?? latest.terminalStatus,
            hadUnknown: updated?.hadUnknown ?? (item.gatewayHadUnknown || latest.hadUnknown),
            lateSubmitted: updated?.lateSubmitted ?? (item.gatewayLateSubmitted || latest.lateSubmitted),
            attempts: visibleAttempts(attempts),
            persistenceFailed: !updated,
          },
        };
      }));

      // Get safe BullMQ stats for the dashboard header
      const stats = await getSafeWhatsAppQueueStats(request, await scopedBranchIds(scope));

      return sendSuccess(reply, {
        ...formatPaginatedResponse(monitoredLogs, total, page, limit, 'logs'),
        stats
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // Read-only: a missing notification row does not prove that no queue job
  // exists. Never enqueue from this endpoint.
  fastify.get('/wa/missing', { preHandler: [adminOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const query = request.query as { page?: string; limit?: string; branch_id?: string };
      const scopeResult = await resolveScopeForRequest(request.currentUser!, query.branch_id);
      if (!scopeResult.ok) return sendError(reply, 403, 'FORBIDDEN', scopeResult.message);
      const { page, limit, offset } = getPaginationParams(query);
      const now = new Date();
      const condition = and(
        inArray(schema.collections.id, scopedCollectionIdsSubquery(scopeResult.scope)),
        eq(schema.collections.syncStatus, 'COMPLETED'),
        getLatestCollectionCondition(),
        sql`${schema.collections.createdAt} + interval '3 months' > (${now.toISOString()}::timestamptz at time zone 'UTC')`,
        sql`not exists (
          select 1 from ${schema.notifications} n
          where n.collection_id = ${schema.collections.id} and n.message_template = 'collection_receipt'
        )`,
      );
      const [rows, totals] = await Promise.all([
        db.select({
          id: schema.collections.id,
          nominal: schema.collections.nominal,
          submitSequence: schema.collections.submitSequence,
          collectedAt: schema.collections.collectedAt,
          correctedAt: schema.collections.correctedAt,
          submittedAt: schema.collections.submittedAt,
          recipientPhoneSnapshot: schema.collections.recipientPhoneSnapshot,
          recipientNameSnapshot: schema.collections.recipientNameSnapshot,
          ownerWhatsapp: schema.cans.ownerWhatsapp,
          ownerName: schema.cans.ownerName,
          branchName: schema.branches.name,
        }).from(schema.collections)
          .innerJoin(schema.cans, eq(schema.collections.canId, schema.cans.id))
          .innerJoin(schema.branches, eq(schema.cans.branchId, schema.branches.id))
          .where(condition)
          .orderBy(desc(schema.collections.createdAt), desc(schema.collections.id))
          .limit(limit).offset(offset),
        db.select({ count: sql<number>`count(*)` }).from(schema.collections).where(condition),
      ]);
      const records = rows.map((row) => ({
        id: row.id,
        recipientName: row.recipientNameSnapshot ?? row.ownerName,
        branchName: row.branchName,
        collectedAt: row.collectedAt,
        submitSequence: row.submitSequence,
        reason: missingWhatsappReason(row, now),
      }));
      return sendSuccess(reply, formatPaginatedResponse(records, totals[0]?.count ?? 0, page, limit, 'records'));
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /admin/wa/failed
  fastify.get('/wa/failed', { preHandler: [kecamatanOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const scopeResult = await resolveScopeForRequest(request.currentUser!);
      if (!scopeResult.ok) return sendError(reply, 403, 'FORBIDDEN', scopeResult.message);
      const allowed = new Set(await scopedBranchIds(scopeResult.scope));
      if (allowed.size === 0) return sendSuccess(reply, { total: 0, jobs: [], truncated: false });
      const queue = getWhatsAppQueue();
      const failedJobs = await queue.getFailed(0, MAX_MONITOR_QUEUE_JOBS);
      const truncated = failedJobs.length > MAX_MONITOR_QUEUE_JOBS;
      
      const formattedJobs = failedJobs.slice(0, MAX_MONITOR_QUEUE_JOBS)
        .filter((job) => belongsToBranches(job.data, allowed))
        .map(job => ({
        id: job.id,
        name: job.name,
        data: {
          ownerName: typeof job.data?.ownerName === 'string' ? job.data.ownerName : null,
          nominal: typeof job.data?.nominal === 'string' && /^\d+$/.test(job.data.nominal) ? job.data.nominal : '0',
        },
        failedReason: job.failedReason,
        timestamp: job.timestamp,
        finishedOn: job.finishedOn,
        attemptsMade: job.attemptsMade,
      }));

      return sendSuccess(reply, {
        total: formattedJobs.length,
        jobs: formattedJobs,
        truncated,
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GW-11: klien lama tetap menerima penolakan yang jelas; retry otomatis di
  // worker/gateway tidak melalui endpoint ini dan tidak berubah.
  fastify.post('/wa/retry/:id', { preHandler: [kecamatanOnly] }, async (_request: FastifyRequest, reply: FastifyReply) => {
    return sendError(reply, 410, 'WA_MANUAL_RETRY_DISABLED', 'Pengiriman ulang manual tidak tersedia');
  });

  // POST /admin/wa/flush-failed
  fastify.post('/wa/flush-failed', { preHandler: [kecamatanOnly] }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const scopeResult = await resolveScopeForRequest(request.currentUser!);
      if (!scopeResult.ok) return sendError(reply, 403, 'FORBIDDEN', scopeResult.message);
      const queue = getWhatsAppQueue();
      const result = await cleanScopedFailedJobs(queue, await scopedBranchIds(scopeResult.scope));

      request.auditContext = {
        oldData: null,
        newData: { action: 'flush_failed', ...result },
      };

      return sendSuccess(reply, {
        message: 'Pembersihan antrean gagal selesai',
        ...result,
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
        scopedGatewayBranchCondition(scopeResult.scope),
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
