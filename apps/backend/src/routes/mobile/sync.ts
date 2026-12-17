import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { eq, and, asc, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import { batchCollectionItemSchema } from './schemas';
import { syncCollectionsBatch, type BatchItemResult } from '../../services/mobileSyncService';

export async function syncRoutes(fastify: FastifyInstance) {
  // POST /mobile/collections/batch (offline sync)
  fastify.post('/collections/batch', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      // Envelope wajib valid, tetapi item divalidasi terisolasi: satu item
      // rusak tidak boleh menggagalkan item lain dalam batch yang sama.
      const envelope = z.object({
        collections: z.array(z.unknown()).min(1).max(500),
      }).strict().parse(request.body);
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');

      const validItems: Array<ReturnType<typeof batchCollectionItemSchema.parse>> = [];
      const invalidResults: BatchItemResult[] = [];

      for (const raw of envelope.collections) {
        const parsed = batchCollectionItemSchema.safeParse(raw);
        if (parsed.success) {
          validItems.push(parsed.data);
          continue;
        }
        const rawOfflineId =
          typeof raw === 'object' && raw !== null && 'offline_id' in raw
            ? String((raw as { offline_id?: unknown }).offline_id ?? '')
            : '';
        invalidResults.push({
          offline_id: rawOfflineId || `invalid-${invalidResults.length + 1}`,
          status: 'FAILED',
          error: parsed.error.issues.map(issue => issue.message).join('; ') || 'Item tidak valid',
          error_code: 'VALIDATION_ERROR',
          error_type: 'VALIDATION',
          can_retry: false,
        });
      }

      const synced = validItems.length > 0
        ? await syncCollectionsBatch(validItems, officerId, user.userId)
        : { total: 0, succeeded: 0, failed: 0, results: [] };

      const results = [...invalidResults, ...synced.results];
      return sendSuccess(reply, {
        total: envelope.collections.length,
        succeeded: synced.succeeded,
        failed: synced.failed + invalidResults.length,
        results,
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid');
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /mobile/sync/status
  fastify.get('/sync/status', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');

      const [pendingCount, oldestPending] = await Promise.all([
        db.$count(schema.collections, and(eq(schema.collections.officerId, officerId), inArray(schema.collections.syncStatus, ['PENDING', 'FAILED']))),
        db.query.collections.findFirst({
          where: and(eq(schema.collections.officerId, officerId), inArray(schema.collections.syncStatus, ['PENDING', 'FAILED'])),
          orderBy: [asc(schema.collections.collectedAt)],
          columns: { collectedAt: true },
        }),
      ]);

      return sendSuccess(reply, {
        pending_count: pendingCount,
        last_sync_at: new Date().toISOString(),
        oldest_pending: oldestPending?.collectedAt || null,
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });
}
