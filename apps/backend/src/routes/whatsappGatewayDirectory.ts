import { createHash, timingSafeEqual } from 'node:crypto';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { config } from '../config/env';
import { db } from '../config/database';
import { branches, cans, collections, notifications } from '../database/schema';
import { getPhoneLookupVariants } from '../utils/phone';
import { parseGatewayJobSnapshot, type GatewayJobSnapshot } from '../services/gatewayDeliveryStatus';
import { persistMonitorSnapshot } from '../services/waMonitorSnapshot';

export type GatewayDirectoryBranch = { id: string; name: string; code: string };
export type GatewayHistorySyncItem = {
  id: string;
  branchId: string;
  snapshot: GatewayJobSnapshot;
  version: number;
};
export type GatewayHistoryAckItem = {
  id: string;
  branch_id: string;
  version: number;
  outcome: 'saved' | 'not_found';
  retain_until: number | null;
};
type Dependencies = {
  token?: string;
  listBranches: () => Promise<GatewayDirectoryBranch[]>;
  isRecipientEligible?: (branchId: string, phone: string) => Promise<boolean>;
  syncHistory?: (items: GatewayHistorySyncItem[]) => Promise<GatewayHistoryAckItem[]>;
};
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const BRANCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TERMINAL_STATUSES = new Set(['submitted', 'unknown', 'expired', 'cancelled']);
const MAX_HISTORY_SYNC_ITEMS = 100;
const hash = (value: string) => createHash('sha256').update(value).digest();
const isLoopback = (address?: string) => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';

// GW-09 eligibility (a)/(b): nomor profil terkini pada kaleng ranting itu,
// atau snapshot/metadata tujuan ranting dalam retensi 3 bulan.
export async function isRecipientEligible(branchId: string, phone: string, now = new Date()): Promise<boolean> {
  const variants = getPhoneLookupVariants(phone);
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid recipient lookup time');
  const timestamp = now.toISOString();
  const [canRow] = await db.select({ id: cans.id }).from(cans)
    .where(and(eq(cans.branchId, branchId), or(inArray(cans.ownerWhatsapp, variants), inArray(cans.ownerPhone, variants))))
    .limit(1);
  if (canRow) return true;
  const [snapshotRow] = await db.select({ id: collections.id }).from(collections)
    .innerJoin(cans, eq(collections.canId, cans.id))
    .where(and(
      eq(cans.branchId, branchId),
      inArray(collections.recipientPhoneSnapshot, variants),
      sql`${collections.collectedAt} + interval '3 months' > (${timestamp}::timestamptz at time zone 'UTC')`,
    ))
    .limit(1);
  if (snapshotRow) return true;
  const [notificationRow] = await db.select({ id: notifications.id }).from(notifications)
    .where(and(
      eq(notifications.gatewayBranchId, branchId),
      inArray(notifications.recipientPhone, variants),
      sql`${notifications.createdAt} + interval '3 months' > (${timestamp}::timestamptz at time zone 'UTC')`,
    ))
    .limit(1);
  return Boolean(notificationRow);
}

export async function syncGatewayHistoryBatch(items: GatewayHistorySyncItem[]): Promise<GatewayHistoryAckItem[]> {
  const acked: GatewayHistoryAckItem[] = [];
  let hadFailure = false;
  const checkedAt = new Date();
  for (const item of items) {
    try {
      const saved = await persistMonitorSnapshot(
        { branchId: item.branchId, requestId: item.id },
        item.snapshot,
        checkedAt,
        { includeRetentionDeadline: true },
      );
      acked.push({
        id: item.id,
        branch_id: item.branchId,
        version: item.version,
        outcome: saved ? 'saved' : 'not_found',
        retain_until: saved?.retainUntil ?? null,
      });
    } catch {
      hadFailure = true;
    }
  }
  if (hadFailure && acked.length === 0) {
    throw new Error('History persistence unavailable');
  }
  return acked;
}

// Dedicated service credential; history-sync can persist delivery metadata.
// Never reuse a dashboard JWT or the scheduler key. The direct peer must be
// loopback; forwarded headers are ignored.
export function createGatewayDirectoryRoutes({ token, listBranches, isRecipientEligible: recipientEligible, syncHistory }: Dependencies) {
  const configured = typeof token === 'string' && TOKEN.test(token);
  const expected = hash(configured ? token : '');
  function authorized(request: FastifyRequest, reply: FastifyReply): boolean {
    reply.header('cache-control', 'no-store');
    if (!configured) { reply.code(503).send({ error: 'not_configured' }); return false; }
    if (!isLoopback(request.raw.socket.remoteAddress)) { reply.code(404).send({ error: 'not_found' }); return false; }
    const auth = request.headers.authorization;
    const candidate = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!timingSafeEqual(expected, hash(candidate)) || !TOKEN.test(candidate)) { reply.code(401).send({ error: 'unauthorized' }); return false; }
    return true;
  }
  return async function routes(fastify: FastifyInstance) {
    fastify.get('/branches', async (request, reply) => {
      if (!authorized(request, reply)) return;
      const result = await listBranches();
      if (result.length > 1000) return reply.code(503).send({ error: 'directory_too_large' });
      return { branches: result };
    });

    fastify.post('/recipient-eligibility', async (request, reply) => {
      if (!authorized(request, reply)) return;
      if (!recipientEligible) return reply.code(503).send({ error: 'not_configured' });
      const body = request.body as { branch_id?: unknown; phone?: unknown } | null;
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).sort().join(',') !== 'branch_id,phone'
        || typeof body.branch_id !== 'string' || !BRANCH_ID.test(body.branch_id)
        || typeof body.phone !== 'string' || !/^\+?\d{7,15}$/.test(body.phone)) {
        return reply.code(400).send({ error: 'invalid_request' });
      }
      const phone = body.phone.replace(/\D/g, '');
      try {
        return { eligible: await recipientEligible(body.branch_id.toLowerCase(), phone) };
      } catch {
        return reply.code(503).send({ error: 'directory_unavailable' });
      }
    });

    fastify.post('/history-sync', { bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
      if (!authorized(request, reply)) return;
      if (!syncHistory) return reply.code(503).send({ error: 'not_configured' });
      const body = request.body as { items?: unknown } | null;
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).join(',') !== 'items' || !Array.isArray(body.items)
        || body.items.length < 1 || body.items.length > MAX_HISTORY_SYNC_ITEMS) {
        return reply.code(400).send({ error: 'invalid_request' });
      }
      const parsedItems: GatewayHistorySyncItem[] = [];
      const seen = new Set<string>();
      for (const raw of body.items) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return reply.code(400).send({ error: 'invalid_request' });
        const rec = raw as Record<string, unknown>;
        if (Object.keys(rec).sort().join(',') !== 'attempts,branch_id,id,receipt,status,unknown,version') {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        if (typeof rec.id !== 'string' || !UUID_V4.test(rec.id)
          || typeof rec.branch_id !== 'string' || !BRANCH_ID.test(rec.branch_id)
          || typeof rec.status !== 'string' || !TERMINAL_STATUSES.has(rec.status)
          || !Number.isSafeInteger(rec.version) || (rec.version as number) < 1) {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        const key = `${rec.branch_id.toLowerCase()}:${rec.id.toLowerCase()}`;
        if (seen.has(key)) return reply.code(400).send({ error: 'invalid_request' });
        seen.add(key);
        const parsed = parseGatewayJobSnapshot({
          id: rec.id,
          status: rec.status,
          receipt: rec.receipt,
          unknown: rec.unknown,
          attempts: rec.attempts,
        });
        if (!parsed) return reply.code(400).send({ error: 'invalid_request' });
        parsedItems.push({
          id: parsed.id.toLowerCase(),
          branchId: rec.branch_id.toLowerCase(),
          snapshot: parsed.snapshot,
          version: rec.version as number,
        });
      }
      try {
        const acked = await syncHistory(parsedItems);
        return { acked };
      } catch {
        return reply.code(503).send({ error: 'history_sync_unavailable' });
      }
    });
  };
}

export const whatsappGatewayDirectoryRoutes = createGatewayDirectoryRoutes({
  token: config.WA_GATEWAY_DIRECTORY_TOKEN,
  listBranches: () => db.select({ id: branches.id, name: branches.name, code: branches.code })
    .from(branches).where(eq(branches.kind, 'RANTING')).orderBy(branches.id).limit(1001),
  isRecipientEligible,
  syncHistory: syncGatewayHistoryBatch,
});
