import { createHash, timingSafeEqual } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { config } from '../config/env';
import { db } from '../config/database';
import { branches } from '../database/schema';

export type GatewayDirectoryBranch = { id: string; name: string; code: string };
type Dependencies = { token?: string; listBranches: () => Promise<GatewayDirectoryBranch[]> };
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hash = (value: string) => createHash('sha256').update(value).digest();
const isLoopback = (address?: string) => address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';

// Dedicated, read-only service credential; never reuse a dashboard JWT or the
// scheduler key. The direct peer must be loopback; forwarded headers are ignored.
export function createGatewayDirectoryRoutes({ token, listBranches }: Dependencies) {
  const configured = typeof token === 'string' && TOKEN.test(token);
  const expected = hash(configured ? token : '');
  return async function routes(fastify: FastifyInstance) {
    fastify.get('/branches', async (request, reply) => {
      reply.header('cache-control', 'no-store');
      if (!configured) return reply.code(503).send({ error: 'not_configured' });
      if (!isLoopback(request.raw.socket.remoteAddress)) return reply.code(404).send({ error: 'not_found' });
      const auth = request.headers.authorization;
      const candidate = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!timingSafeEqual(expected, hash(candidate)) || !TOKEN.test(candidate)) return reply.code(401).send({ error: 'unauthorized' });
      const result = await listBranches();
      if (result.length > 1000) return reply.code(503).send({ error: 'directory_too_large' });
      return { branches: result };
    });
  };
}

export const whatsappGatewayDirectoryRoutes = createGatewayDirectoryRoutes({
  token: config.WA_GATEWAY_DIRECTORY_TOKEN,
  listBranches: () => db.select({ id: branches.id, name: branches.name, code: branches.code })
    .from(branches).where(eq(branches.kind, 'RANTING')).orderBy(branches.id).limit(1001),
});
