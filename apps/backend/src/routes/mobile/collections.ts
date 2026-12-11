import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { eq, and, desc } from 'drizzle-orm';
import { z } from 'zod';
import { gatewayRequestId, sendWhatsAppNotification } from '../../services/whatsapp';
import { cancelGatewayBranchJob } from '../../services/gatewayDeliveryStatus';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import { collectionSchema, resubmitSchema } from './schemas';
import { AppError, isAppError } from '../../utils/AppError';
import { Errors } from '../../utils/errorCatalog';
import { correctCollection } from '../../services/collectionCorrectionService';
import { readCollectionOwnerContact, updateCollectionOwnerContact } from '../../services/collectionOwnerContact';

import {
  validateAssignmentForSubmit,
  submitCollection,
  getLatestCollectionCondition,
  assertCollectedAtInWindow,
  hashCollectionOperationPayload,
  readCommittedCollection,
} from '../../services/collectionSubmission';
import { getPostgresError } from '../../utils/error-guards';
import { evaluateEmptyStreakForCan } from '../../services/conditionProposalService';
import { insertActivityLog } from '../../services/auditLogService';
import { assertCanAccess } from '../../services/canService';

type MobileHistoryCollection = {
  id: string;
  offlineId: string | null;
  assignmentId: string;
  canId: string;
  nominal: string | number | bigint;
  collectedAt: Date;
  syncStatus: string;
  submitSequence?: number;
  can: {
    qrCode: string | null;
    ownerName: string;
    ownerWhatsapp?: string | null;
    ownerAddress: string | null;
    dukuh?: string | null;
    dukuhDetails?: { name: string | null } | null;
    rt?: string | null;
    rw?: string | null;
    condition?: string;
  };
  assignment?: { periodYear: number; periodMonth: number } | null;
};

export function toMobileHistoryItem(collection: MobileHistoryCollection) {
  return {
    id: collection.id,
    offline_id: collection.offlineId,
    assignment_id: collection.assignmentId,
    can_id: collection.canId,
    qr_code: collection.can.qrCode || '',
    owner_name: collection.can.ownerName,
    owner_whatsapp: collection.can.ownerWhatsapp || '',
    owner_address: collection.can.ownerAddress || '',
    dukuh_name: collection.can.dukuhDetails?.name || collection.can.dukuh || '',
    rt: collection.can.rt ?? null,
    rw: collection.can.rw ?? null,
    nominal: Number(collection.nominal),
    collected_at: collection.collectedAt,
    period: collection.assignment
      ? `${collection.assignment.periodYear}-${String(collection.assignment.periodMonth).padStart(2, '0')}`
      : undefined,
    condition: collection.can.condition ?? 'AKTIF',
    sync_status: collection.syncStatus,
    submit_sequence: collection.submitSequence,
  };
}

const ownerContactInput = z.object({
  owner_whatsapp: z.string().trim().min(1).max(32),
  expected_owner_whatsapp: z.string().max(20),
}).strict();

async function handleOwnerContact(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'no-store');
  try {
    const user = request.currentUser!;
    if (user.role !== 'PETUGAS' || !user.officerId || !user.branchId) {
      return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas yang berwenang');
    }
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const actor = { userId: user.userId, officerId: user.officerId, branchId: user.branchId };

    if (request.method === 'GET') {
      return sendSuccess(reply, await readCollectionOwnerContact(id, actor));
    }

    const body = ownerContactInput.parse(request.body);
    return sendSuccess(reply, await updateCollectionOwnerContact(id, {
      ownerWhatsapp: body.owner_whatsapp,
      expectedOwnerWhatsapp: body.expected_owner_whatsapp,
    }, actor, {
      requestId: request.id, ipAddress: request.ip, userAgent: request.headers['user-agent'] ?? null,
    }));
  } catch (error: unknown) {
    if (isAppError(error)) return sendError(reply, error.statusCode, error.code, error.message);
    if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Data koreksi nomor tidak valid');
    return sendInternalError(reply, error, request.log);
  }
}

export async function collectionsRoutes(fastify: FastifyInstance) {
  const latestCollectionCondition = getLatestCollectionCondition();

  // POST /mobile/collections
  fastify.post('/collections', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = collectionSchema.parse(request.body);
      const user = request.currentUser!;
      const officerId = user.officerId;
      const offlinePayloadHash = hashCollectionOperationPayload({
        assignmentId: body.assignment_id,
        canId: body.can_id,
        nominal: body.nominal,
        collectedAt: body.collected_at,
        condition: body.condition,
        physicalCondition: body.physical_condition,
        visitOutcome: body.visit_outcome,
      });

      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');

      if (body.offline_id) {
        const existing = await db.query.collections.findFirst({
          where: eq(schema.collections.offlineId, body.offline_id),
        });
        if (existing) {
          const [can, existingVisit] = await Promise.all([
            db.query.cans.findFirst({
              where: eq(schema.cans.id, existing.canId),
              with: {branch: {columns: {districtId: true}}},
              columns: {id: true, branchId: true},
            }),
            db.query.canVisits.findFirst({
              where: eq(schema.canVisits.offlineId, body.offline_id),
            }),
          ]);
          if (!can) return sendError(reply, 404, 'CAN_NOT_FOUND', 'Kaleng tidak ditemukan');
          await assertCanAccess(user, can, 'Kaleng ini bukan wilayah Anda');
          const identical =
            existing.officerId === officerId &&
            existing.assignmentId === body.assignment_id &&
            existing.canId === body.can_id &&
            Number(existing.nominal) === body.nominal &&
            existing.offlinePayloadHash === offlinePayloadHash &&
            existing.collectedAt.getTime() === new Date(body.collected_at).getTime() &&
            (body.visit_outcome === 'ISI'
              ? existingVisit?.canId === body.can_id &&
                existingVisit.officerId === officerId &&
                existingVisit.assignmentId === body.assignment_id &&
                existingVisit.outcome === 'ISI' &&
                existingVisit.visitedAt.getTime() === new Date(body.collected_at).getTime()
              : existingVisit == null);
          if (!identical) {
            return sendError(reply, 409, 'OPERATION_ID_CONFLICT', 'ID operasi sudah digunakan untuk transaksi berbeda');
          }
          return sendSuccess(reply, {
            id: existing.id,
            offline_id: existing.offlineId,
            sync_status: 'ALREADY_SYNCED',
            message: 'Data sudah pernah di-submit',
          });
        }
      }

      const collectionId = await db.transaction(async (tx) => {
        let assignment;
        try {
          assignment = await validateAssignmentForSubmit(tx, body.assignment_id, body.can_id, officerId);
        } catch (err: unknown) {
          const appErr = AppError.fromUnknown(err, 'Assignment tidak valid');
          if (appErr.code === 'CAN_ID_MISMATCH') {
            throw Errors.CAN_ID_MISMATCH(appErr.message);
          }
          throw appErr;
        }

        // C1-T2 (§14.3): collected_at (klaim HP) wajib dalam jendela periode
        // milik assignment. Pelanggaran → tolak + audit (bukan diam-diam).
        try {
          assertCollectedAtInWindow(new Date(body.collected_at), assignment.periodYear, assignment.periodMonth);
        } catch (err: unknown) {
          const appErr = AppError.fromUnknown(err, 'collected_at di luar jendela periode');
          await insertActivityLog({
            userId: user.userId,
            officerId,
            actionType: 'COLLECTED_AT_REJECTED',
            entityType: 'assignment',
            entityId: body.assignment_id,
            oldData: null,
            newData: {
              collected_at: body.collected_at,
              periodYear: assignment.periodYear,
              periodMonth: assignment.periodMonth,
              reason: (appErr.details as any)?.reason ?? null,
            },
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] || null,
          }, tx);
          throw appErr;
        }

        const result = await submitCollection(tx, {
          assignmentId: body.assignment_id,
          canId: body.can_id,
          officerId,
          actorUserId: user.userId,
          nominal: body.nominal,
          collectedAt: new Date(body.collected_at),
          latitude: body.latitude?.toString(),
          longitude: body.longitude?.toString(),
          offlineId: body.offline_id,
          offlinePayloadHash,
          deviceInfo: body.device_info as any,
          condition: body.condition,
          allowNonActiveRestore: body.visit_outcome === 'ISI',
          visitOutcome: body.visit_outcome,
        });
        if (body.visit_outcome === 'ISI') {
          await tx.insert(schema.canVisits).values({
            canId: body.can_id,
            officerId,
            assignmentId: assignment.id,
            offlineId: body.offline_id ?? null,
            periodYear: assignment.periodYear,
            periodMonth: assignment.periodMonth,
            purpose: 'VERIFIKASI',
            outcome: 'ISI',
            condition: body.condition,
            visitedAt: new Date(body.collected_at),
          });
          await insertActivityLog({
            userId: user.userId,
            officerId,
            actionType: 'CAN_VISIT_RECORDED',
            entityType: 'can',
            entityId: body.can_id,
            oldData: { from: 'NON_AKTIF' },
            newData: { outcome: 'ISI', to: body.condition, nominal: body.nominal },
            ipAddress: 'can-visit-filled',
            userAgent: request.headers['user-agent'] || null,
          }, tx);
        }
        await evaluateEmptyStreakForCan(body.can_id, tx);
        return result.id;
      });

      const result = await readCommittedCollection(collectionId);
      const { can: insertedCan, officer } = result;

      let whatsappStatus = 'SKIPPED';
      // Nominal Rp 0 tidak memicu WA ke pemilik — cukup dicatat sistem.
      // GW-06: tujuan dari snapshot transaksi penjemputan (fallback profil
      // terkini hanya untuk baris lama tanpa snapshot).
      const recipientPhone = result.recipientPhoneSnapshot ?? insertedCan?.ownerWhatsapp;
      const recipientName = result.recipientNameSnapshot ?? insertedCan?.ownerName ?? '';
      if (insertedCan && recipientPhone && body.nominal > 0) {
        try {
          await sendWhatsAppNotification(
            recipientPhone,
            recipientName,
            body.nominal,
            officer?.fullName || 'Petugas Lazisnu',
            {
              collectionId: result.id,
              collectedAt: body.collected_at,
              branchId: insertedCan.branchId,
              branchName: insertedCan.branch?.name
            }
          );
          whatsappStatus = 'ENQUEUED';
        } catch (waError) {
          fastify.log.error({ err: waError }, 'WhatsApp send failed');
          whatsappStatus = 'FAILED';
        }
      }

      return sendSuccess(reply, {
        id: result.id,
        sync_status: 'COMPLETED',
        whatsapp_status: whatsappStatus,
        message: 'Penjemputan berhasil disimpan',
      }, 201);
    } catch (error: unknown) {
      if (isAppError(error)) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      if (getPostgresError(error)?.code === '23505') {
        return sendSuccess(reply, {
          sync_status: 'ALREADY_SYNCED',
          message: 'Data sudah pernah di-submit',
        });
      }
      if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /mobile/history
  fastify.get('/history', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;
      const query = request.query as { page?: string; limit?: string };

      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');

      const page = parseInt(query.page || '1');
      const limit = parseInt(query.limit || '20');
      const skip = (page - 1) * limit;

      const [collections, total] = await Promise.all([
        db.query.collections.findMany({
          where: and(
            eq(schema.collections.officerId, officerId),
            eq(schema.collections.syncStatus, 'COMPLETED'),
            latestCollectionCondition
          ),
          with: {
            can: {
              columns: {
                qrCode: true,
                ownerName: true,
                ownerWhatsapp: true,
                ownerAddress: true,
                dukuh: true,
                rt: true,
                rw: true,
                condition: true,
              },
              with: { dukuhDetails: { columns: { name: true } } },
            },
            assignment: { columns: { periodYear: true, periodMonth: true } },
          },
          orderBy: [desc(schema.collections.collectedAt)],
          offset: skip,
          limit,
        }),
        db.$count(
          schema.collections,
          and(
            eq(schema.collections.officerId, officerId),
            eq(schema.collections.syncStatus, 'COMPLETED'),
            latestCollectionCondition
          )
        ),
      ]);

      const items = collections.map(toMobileHistoryItem);

      return sendSuccess(reply, {
        items,
        collections: items,

        pagination: {
          page,
          limit,
          total,
          total_pages: Math.ceil(total / limit)
        },
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // Edit profil saja, terpisah dari resubmit nominal dan pipeline WhatsApp.
  fastify.get('/collections/:id/owner-whatsapp', handleOwnerContact);
  fastify.post('/collections/:id/owner-whatsapp', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, handleOwnerContact);

  // POST /mobile/collections/:id/resubmit
  fastify.post('/collections/:id/resubmit', {
    config: {
      rateLimit: { max: 5, timeWindow: '1 minute' }
    }
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const body = resubmitSchema.parse(request.body);
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');

      const { oldCollection, newCollection, replayed } = await correctCollection(
        {
          collectionId: id,
          nominal: body.nominal,
          alasanResubmit: body.alasan_resubmit,
          operationId: body.operation_id,
          requiredOfficerId: officerId,
          correctedAt: body.corrected_at ? new Date(body.corrected_at) : undefined,
        },
        {
          userId: user.userId,
          officerId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] as string,
        },
      );

      request.auditContext = {
        oldData: oldCollection,
        newData: newCollection,
      };

      let whatsappStatus = 'SKIPPED';
      // Koreksi ke nominal Rp 0 sengaja tidak memicu WA (keputusan pemilik,
      // dikecualikan dari GW-05) — cukup dicatat sistem.
      // GW-06: pesan koreksi memakai bekuan baris koreksi sendiri (profil
      // terkini saat koreksi dibuat); fallback ke profil lama hanya legacy.
      const recipientPhone = newCollection.recipientPhoneSnapshot ?? oldCollection.can?.ownerWhatsapp;
      const recipientName = newCollection.recipientNameSnapshot ?? oldCollection.can?.ownerName ?? '';
      if (!replayed && oldCollection.can && recipientPhone && body.nominal > 0) {
        try {
          const officer = await db.query.officers.findFirst({ where: eq(schema.officers.id, officerId) });
          // GW-05: hentikan dulu tugas nominal lama yang belum berjalan di
          // gateway (best effort — gagal/terminal tidak menghalangi koreksi).
          if (oldCollection.can.branchId) {
            try {
              await cancelGatewayBranchJob(
                oldCollection.can.branchId,
                gatewayRequestId(`collection-${oldCollection.id}`),
              );
            } catch (cancelError) {
              fastify.log.warn({ err: cancelError, collectionId: oldCollection.id }, 'Pembatalan WA nominal lama gagal; pengiriman koreksi tetap dilanjutkan');
            }
          }
          await sendWhatsAppNotification(
            recipientPhone,
            recipientName,
            body.nominal,
            officer?.fullName || 'Petugas Lazisnu',
            {
              collectionId: newCollection.id,
              collectedAt: oldCollection.collectedAt.toISOString(),
              correctedAt: newCollection.correctedAt?.toISOString() ?? body.corrected_at,
              isResubmit: true,
              branchId: oldCollection.can.branchId,
              branchName: oldCollection.can.branch?.name
            }
          );
          whatsappStatus = 'ENQUEUED';
        } catch (waError) {
          fastify.log.error({ err: waError }, 'WhatsApp resubmit send failed');
          whatsappStatus = 'FAILED';
        }
      }

      return sendSuccess(reply, {
        id: newCollection.id,
        submit_sequence: newCollection.submitSequence,
        whatsapp_status: whatsappStatus,
        message: 'Koreksi data berhasil disimpan',
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      if (isAppError(error)) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });
}
