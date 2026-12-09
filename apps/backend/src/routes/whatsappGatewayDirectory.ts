import { createHash, timingSafeEqual } from 'node:crypto';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, eq, gte, inArray, or } from 'drizzle-orm';
import { config } from '../config/env';
import { db } from '../config/database';
import { branches, cans, collections, notifications } from '../database/schema';
import { getPhoneLookupVariants } from '../utils/phone';

export type GatewayDirectoryBranch = { id: string; name: string; code: string };
type Dependencies = {
  token?: string;
  listBranches: () => Promise<GatewayDirectoryBranch[]>;
  isRecipientEligible?: (branchId: string, phone: string) => Promise<boolean>;
};
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const BRANCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = (value: string) => createHash('sha256').update(value).digest();
const isLoopback = (address?: string) => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
const RECIPIENT_METADATA_RETENTION_MS = 90 * 24 * 60 * 60_000;

// GW-09 eligibility (a)/(b): nomor profil terkini pada kaleng ranting itu,
// atau snapshot/metadata tujuan ranting dalam retensi 3 bulan.
async function isRecipientEligible(branchId: string, phone: string): Promise<boolean> {
  const variants = getPhoneLookupVariants(phone);
  const cutoff = new Date(Date.now() - RECIPIENT_METADATA_RETENTION_MS);
  const [canRow] = await db.select({ id: cans.id }).from(cans)
    .where(and(eq(cans.branchId, branchId), or(inArray(cans.ownerWhatsapp, variants), inArray(cans.ownerPhone, variants))))
    .limit(1);
  if (canRow) return true;
  const [snapshotRow] = await db.select({ id: collections.id }).from(collections)
    .innerJoin(cans, eq(collections.canId, cans.id))
    .where(and(eq(cans.branchId, branchId), inArray(collections.recipientPhoneSnapshot, variants), gte(collections.collectedAt, cutoff)))
    .limit(1);
  if (snapshotRow) return true;
  const [notificationRow] = await db.select({ id: notifications.id }).from(notifications)
    .where(and(eq(notifications.gatewayBranchId, branchId), inArray(notifications.recipientPhone, variants), gte(notifications.createdAt, cutoff)))
    .limit(1);
  return Boolean(notificationRow);
}

// Dedicated, read-only service credential; never reuse a dashboard JWT or the
// scheduler key. The direct peer must be loopback; forwarded headers are ignored.
export function createGatewayDirectoryRoutes({ token, listBranches, isRecipientEligible: recipientEligible }: Dependencies) {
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
  };
}

export const whatsappGatewayDirectoryRoutes = createGatewayDirectoryRoutes({
  token: config.WA_GATEWAY_DIRECTORY_TOKEN,
  listBranches: () => db.select({ id: branches.id, name: branches.name, code: branches.code })
    .from(branches).where(eq(branches.kind, 'RANTING')).orderBy(branches.id).limit(1001),
  isRecipientEligible,
});
