import { and, asc, inArray, isNotNull, sql } from 'drizzle-orm';
import { config } from '../config/env';
import { db } from '../config/database';
import { notifications } from '../database/schema';
import { fetchGatewayBranchJobs } from './gatewayDeliveryStatus';
import { persistMonitorSnapshot } from './waMonitorSnapshot';

const MAX_BATCH = 100;
const MAX_PARALLEL_BRANCHES = 10;

/**
 * Sinkronisasi hanya membaca gateway dan menyimpan metadata. Tidak membuat,
 * mengirim, membatalkan, atau mencoba ulang pesan. Kegagalan satu ranting
 * dicatat dan giliran berikutnya tetap dapat memeriksa ranting lain.
 */
export async function syncMonitorHistory(options: {
  now?: Date;
  limit?: number;
  configured?: boolean;
  fetchJobs?: typeof fetchGatewayBranchJobs;
  persist?: typeof persistMonitorSnapshot;
} = {}) {
  const configured = options.configured ?? Boolean(config.WA_GATEWAY_QUEUE_URL && config.WA_GATEWAY_QUEUE_TOKEN);
  const result = { configured, scanned: 0, saved: 0, missing: 0, failed: 0 };
  if (!configured) return result;
  const now = options.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid monitor sync time');
  const requestedLimit = options.limit ?? MAX_BATCH;
  const limit = Number.isFinite(requestedLimit) ? Math.min(MAX_BATCH, Math.max(1, Math.floor(requestedLimit))) : MAX_BATCH;
  const fetchJobs = options.fetchJobs ?? fetchGatewayBranchJobs;
  const persist = options.persist ?? persistMonitorSnapshot;
  const candidates = await db.select({
    id: notifications.id,
    branchId: notifications.gatewayBranchId,
    requestId: notifications.gatewayRequestId,
  }).from(notifications).where(and(
    isNotNull(notifications.gatewayBranchId),
    isNotNull(notifications.gatewayRequestId),
    sql`${notifications.messageTemplate} = 'collection_receipt'`,
    sql`${notifications.createdAt} + interval '3 months' > (${now.toISOString()}::timestamptz at time zone 'UTC')`,
  )).orderBy(sql`${notifications.gatewayPollAttemptedAt} asc nulls first`, asc(notifications.createdAt), asc(notifications.id)).limit(limit);
  const rows = candidates.filter((row): row is { id: string; branchId: string; requestId: string } =>
    Boolean(row.branchId && row.requestId));
  result.scanned = rows.length;
  if (!rows.length) return result;

  // Mark even failed/missing gateway lookups so a broken branch cannot starve
  // other rows indefinitely. Retain the newest timestamp under concurrent runs.
  await db.update(notifications).set({
    gatewayPollAttemptedAt: sql`greatest(coalesce(${notifications.gatewayPollAttemptedAt}, ${now.toISOString()}::timestamp), ${now.toISOString()}::timestamp)`,
  }).where(inArray(notifications.id, rows.map((row) => row.id)));

  const branches = [...new Set(rows.map((row) => row.branchId))];
  for (let i = 0; i < branches.length; i += MAX_PARALLEL_BRANCHES) {
    await Promise.all(branches.slice(i, i + MAX_PARALLEL_BRANCHES).map(async (branchId) => {
      const branchRows = rows.filter((row) => row.branchId === branchId);
      let jobs: Awaited<ReturnType<typeof fetchGatewayBranchJobs>>;
      try {
        jobs = await fetchJobs(branchId);
      } catch {
        result.failed += branchRows.length;
        return;
      }
      for (const row of branchRows) {
        const job = jobs.get(row.requestId);
        if (!job) { result.missing += 1; continue; }
        try {
          const saved = await persist(row, job, new Date());
          if (saved) result.saved += 1;
          else result.failed += 1;
        } catch {
          result.failed += 1;
        }
      }
    }));
  }
  return result;
}
