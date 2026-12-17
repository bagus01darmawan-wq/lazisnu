import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { eq, and, desc, sql } from 'drizzle-orm';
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
  assertVisitAssignmentRevision,
  submitCollection,
  resubmitCollection,
  getLatestCollectionCondition,
  assertCollectedAtInWindow,
  hashCollectionOperationPayload,
  readCommittedCollection,
  CollectionConfirmationError,
} from '../../services/collectionSubmission';
import { lockCanRow } from '../../services/canStateHistory';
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
  resultOutcome?: string;
  physicalCondition?: string | null;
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

/**
 * Pemenang benturan `offline_id` (dipakai saat dua request lolos pre-check dan
 * hanya satu yang commit) dibandingkan lengkap sebelum dinyatakan
 * ALREADY_SYNCED. Pelanggaran constraint unik apa pun sebelumnya dianggap
 * "sudah tersinkron" — itu klaim yang salah: identitas tidak dibuktikan.
 * Mengembalikan `null` bila perbandingan tidak dapat dibuktikan sama.
 */
async function compareReplayWinner(
  body: {
    assignment_id: string;
    can_id: string;
    nominal: number;
    collected_at: string;
    visit_outcome?: 'ISI';
    offline_id?: string;
  },
  officerId: string,
  offlinePayloadHash: string,
): Promise<boolean> {
  if (!body.offline_id) return false;
  const winner = await db.query.collections.findFirst({
    where: eq(schema.collections.offlineId, body.offline_id),
  });
  if (!winner) return false;
  const identical =
    winner.officerId === officerId &&
    winner.assignmentId === body.assignment_id &&
    winner.canId === body.can_id &&
    Number(winner.nominal) === body.nominal &&
    winner.offlinePayloadHash === offlinePayloadHash &&
    winner.collectedAt.getTime() === new Date(body.collected_at).getTime();
  if (!identical) return false;
  if (body.visit_outcome === 'ISI') {
    const winnerVisit = await db.query.canVisits.findFirst({
      where: eq(schema.canVisits.offlineId, body.offline_id),
    });
    return Boolean(
      winnerVisit &&
        winnerVisit.canId === winner.canId &&
        winnerVisit.officerId === winner.officerId &&
        winnerVisit.assignmentId === winner.assignmentId &&
        winnerVisit.outcome === 'ISI' &&
        winnerVisit.visitedAt.getTime() === new Date(body.collected_at).getTime(),
    );
  }
  return true;
}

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
    result_outcome:
      collection.resultOutcome ?? (Number(collection.nominal) > 0 ? 'BERISI' : 'KOSONG'),
    physical_condition: collection.physicalCondition ?? null,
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
    const user = request.currentUser!;
    const officerId = user.officerId;
    try {
      const body = collectionSchema.parse(request.body);
      const offlinePayloadHash = hashCollectionOperationPayload({
        assignmentId: body.assignment_id,
        canId: body.can_id,
        nominal: body.nominal,
        collectedAt: body.collected_at,
        condition: body.condition,
        physicalCondition: body.physical_condition,
        visitOutcome: body.visit_outcome,
        resultOutcome: body.result_outcome,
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

      if (body.replay_only) {
        return sendError(reply, 409, 'VISIT_REVISION_REQUIRED', 'Kunjungan lama belum dikonfirmasi dan tidak memiliki revisi tugas. Tinjau catatan sebelum melanjutkan.');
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
        if (body.visit_outcome === 'ISI') assertVisitAssignmentRevision(assignment, body.assignment_updated_at, body.offline_id);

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
          physicalCondition: body.physical_condition,
          allowNonActiveRestore: body.visit_outcome === 'ISI',
          visitOutcome: body.visit_outcome,
          resultOutcome: body.result_outcome,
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
      // GW-13: konfirmasi pasca-commit yang gagal tetap FAILED — jangan
      // diklaim ALREADY_SYNCED. Replay identik hanya untuk error yang terjadi
      // sebelum transaksi ini terbukti commit (perlombaan/ACK hilang).
      let replayIdentical = false;
      if (officerId && !(error instanceof CollectionConfirmationError)) {
        try {
          const reparsed = collectionSchema.parse(request.body);
          if (reparsed.offline_id) {
            const rehash = hashCollectionOperationPayload({
              assignmentId: reparsed.assignment_id,
              canId: reparsed.can_id,
              nominal: reparsed.nominal,
              collectedAt: reparsed.collected_at,
              condition: reparsed.condition,
              physicalCondition: reparsed.physical_condition,
              visitOutcome: reparsed.visit_outcome,
              resultOutcome: reparsed.result_outcome,
            });
            replayIdentical = await compareReplayWinner(
              {
                assignment_id: reparsed.assignment_id,
                can_id: reparsed.can_id,
                nominal: reparsed.nominal,
                collected_at: reparsed.collected_at,
                visit_outcome: reparsed.visit_outcome,
                offline_id: reparsed.offline_id,
              },
              officerId,
              rehash,
            );
          }
        } catch {
          replayIdentical = false;
        }
      }
      if (replayIdentical) {
        return sendSuccess(reply, {
          sync_status: 'ALREADY_SYNCED',
          message: 'Data sudah pernah di-submit',
        });
      }

      if (isAppError(error)) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      const pgError = getPostgresError(error);
      if (pgError?.code === '23505') {
        // Benturan unik yang tidak identik (urutan tugas, operasi koreksi,
        // kunjungan, dll.): konflik yang terlihat, bukan sukses rekayasa.
        return sendError(
          reply,
          409,
          'OPERATION_ID_CONFLICT',
          'ID operasi sudah pernah dipakai untuk transaksi yang berbeda',
        );
      }
      if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      return sendInternalError(reply, error, fastify.log);
    }
  });

  /**
   * Koreksi nominal untuk Kosong historis yang hanya tersimpan di can_visits.
   * Membuat baris koleksi dasar yang tertaut visit asal, lalu memakai rantai
   * koreksi immutable yang sama. Hanya bila relasi dapat dibuktikan unik.
   */
  fastify.post('/visits/:id/correct', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const body = resubmitSchema.parse(request.body);
      const user = request.currentUser!;
      const officerId = user.officerId;
      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');

      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`visit-correct:${id}`}, 0))`);
        const visit = await tx.query.canVisits.findFirst({
          where: eq(schema.canVisits.id, id),
          with: { can: { with: { branch: { columns: { districtId: true } } } } },
        });
        if (!visit) throw new AppError('NOT_FOUND', 'Tindakan tidak ditemukan', 404);
        if (visit.officerId !== officerId) {
          throw new AppError('FORBIDDEN', 'Tindakan ini bukan milik Anda', 403);
        }
        if (visit.outcome !== 'KOSONG') {
          throw new AppError(
            'NOT_KOSONG',
            'Hanya hasil Kosong historis yang dapat dikoreksi melalui jalur ini',
            409,
          );
        }
        if (!visit.assignmentId) {
          throw new AppError(
            'RECONCILIATION_REQUIRED',
            'Tindakan lama ini tidak memiliki tugas yang dapat dibuktikan. Perlu rekonsiliasi admin.',
            409,
          );
        }
        if (!visit.can) throw new AppError('CAN_NOT_FOUND', 'Kaleng tidak ditemukan', 404);
        await assertCanAccess(user, visit.can, 'Kaleng ini bukan wilayah Anda');

        const assignment = await tx.query.assignments.findFirst({
          where: eq(schema.assignments.id, visit.assignmentId),
          columns: { id: true, canId: true, officerId: true, periodYear: true, periodMonth: true },
        });
        if (
          !assignment
          || assignment.canId !== visit.canId
          || assignment.officerId !== visit.officerId
          || assignment.periodYear !== visit.periodYear
          || assignment.periodMonth !== visit.periodMonth
        ) {
          throw new AppError(
            'RECONCILIATION_REQUIRED',
            'Relasi tugas, kaleng, petugas, dan periode tidak konsisten. Perlu rekonsiliasi admin.',
            409,
          );
        }

        await lockCanRow(tx, visit.canId);
        if (body.operation_id) {
          const previous = await tx.query.collections.findFirst({
            where: eq(schema.collections.correctionOperationId, body.operation_id),
          });
          if (previous) {
            const identical =
              previous.canId === visit.canId &&
              previous.assignmentId === assignment.id &&
              previous.sourceVisitId === visit.id &&
              previous.officerId === visit.officerId &&
              Number(previous.nominal) === body.nominal &&
              previous.alasanResubmit === body.alasan_resubmit;
            if (!identical) {
              throw new AppError(
                'CONFLICT',
                'Identitas koreksi sudah digunakan untuk data lain',
                409,
              );
            }
            return {oldCollection: previous, newCollection: previous, replayed: true};
          }
        }

        let latest = await tx.query.collections.findFirst({
          where: and(
            eq(schema.collections.assignmentId, assignment.id),
            eq(schema.collections.canId, visit.canId),
            eq(schema.collections.sourceVisitId, visit.id),
          ),
          orderBy: [desc(schema.collections.submitSequence)],
        });

        if (!latest) {
          const existingFirst = await tx.query.collections.findFirst({
            where: and(
              eq(schema.collections.assignmentId, assignment.id),
              eq(schema.collections.canId, visit.canId),
              eq(schema.collections.submitSequence, 1),
            ),
            columns: { id: true, sourceVisitId: true },
          });
          if (existingFirst) {
            throw new AppError(
              'RECONCILIATION_REQUIRED',
              'Tugas ini sudah memiliki hasil koleksi lain. Perlu rekonsiliasi admin sebelum koreksi.',
              409,
            );
          }
          const physical = visit.condition;
          [latest] = await tx.insert(schema.collections).values({
            assignmentId: assignment.id,
            canId: visit.canId,
            officerId: visit.officerId,
            nominal: BigInt(0),
            resultOutcome: 'KOSONG',
            sourceVisitId: visit.id,
            physicalCondition:
              physical === 'BAIK' || physical === 'RUSAK' || physical === 'HILANG'
                ? physical
                : null,
            lifecycleStatusAtCollection: 'NON_AKTIF',
            emptyStreakEligible: false,
            collectedAt: visit.visitedAt,
            submittedAt: new Date(),
            syncedAt: new Date(),
            syncStatus: 'COMPLETED',
            serverTimestamp: new Date(),
            submitSequence: 1,
          }).returning();
        }

        return resubmitCollection(tx, {
          collectionId: latest.id,
          nominal: body.nominal,
          alasanResubmit: body.alasan_resubmit,
          requiredOfficerId: officerId,
          operationId: body.operation_id,
          actorUserId: user.userId,
        });
      });

      request.auditContext = {
        oldData: result.oldCollection,
        newData: result.newCollection,
      };
      return sendSuccess(reply, {
        id: result.newCollection.id,
        submit_sequence: result.newCollection.submitSequence,
        message: result.replayed
          ? 'Koreksi yang sama sudah tersimpan'
          : 'Koreksi hasil Kosong historis berhasil disimpan',
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      }
      if (isAppError(error)) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      if (getPostgresError(error)?.code === '23505') {
        return sendError(
          reply,
          409,
          'RECONCILIATION_REQUIRED',
          'Tindakan ini sudah terkait hasil lain. Perlu rekonsiliasi admin.',
        );
      }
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
