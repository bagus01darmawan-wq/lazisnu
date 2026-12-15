/**
 * Condition Proposal Service — usulan perubahan kondisi kaleng.
 *
 * Aturan yang dipatuhi modul ini:
 * - sistem mengusulkan, admin yang memutuskan (tidak ada perubahan kondisi otomatis
 *   dari ambang kosong);
 * - idempoten: usulan pending untuk (can, kondisi tujuan) yang sama tidak dibuat dua kali;
 * - persetujuan memeriksa kepemilikan kaleng dengan pemeriksaan yang sama seperti
 *   `canService` (bukan hanya menyembunyikan tombol di web);
 * - perubahan `cans.condition` + `isActive` + penutupan usulan lain terjadi dalam satu transaksi;
 * - usulan APPROVED sekaligus menjadi riwayat: siapa mengubah apa, kapan, atas dasar apa.
 */
import { db } from '../config/database';
import * as schema from '../database/schema';
import { and, desc, eq } from 'drizzle-orm';
import { AppError } from '../utils/AppError';
import { Errors } from '../utils/errorCatalog';
import { getLatestCollectionCondition } from './collectionSubmission';
import { assertCanAccess } from './canService';
import { syncActiveAssignmentsForCan } from './assignmentLifecycleService';
import {
  EMPTY_STREAK_THRESHOLD,
  evaluateTrailingEmptyResults,
  isTransitionAllowed,
  shouldProposeInactive,
  shouldRestoreActive,
} from './conditionRules';
import type { CanConditionValue } from './conditionRules';
import { scopeCondition } from './overviewService';
import type { OverviewScopeInput } from './overviewService';
import { JWTPayload } from '../middleware/auth';
import {
  CAN_STATE_SOURCE,
  lockCanRow,
  readCollectionLifecycleEvidence,
  recordCanStateChange,
} from './canStateHistory';
import {
  applyStatusChange,
  deriveIsActive,
  deriveLegacyCondition,
  resolveStateInput,
  type CanState,
} from './canState';

export type ProposalTriggerSource = 'EMPTY_THRESHOLD' | 'SKIP_REASON' | 'MANUAL';

export interface CreateProposalInput {
  canId: string;
  toCondition: CanConditionValue;
  triggerSource: ProposalTriggerSource;
  reasonCode: string;
  reasonNote?: string | null;
  evidenceCount?: number | null;
}

/** Usulan pending untuk kaleng + kondisi tujuan yang sama (untuk idempotensi). */
export async function findPendingProposal(canId: string, toCondition: CanConditionValue) {
  return db.query.canConditionProposals.findFirst({
    where: and(
      eq(schema.canConditionProposals.canId, canId),
      eq(schema.canConditionProposals.toCondition, toCondition),
      eq(schema.canConditionProposals.status, 'PENDING'),
    ),
  });
}

/**
 * Usulan terbaru satu kaleng (status apa pun) — untuk dibaca petugas via
 * `GET /mobile/assignments/:id/proposal-status`. Kepemilikan diperiksa di
 * route (assignment harus milik petugas), jadi fungsi ini tidak memeriksa
 * akses sendiri.
 */
export async function getLatestProposalForCan(canId: string) {
  return db.query.canConditionProposals.findFirst({
    where: eq(schema.canConditionProposals.canId, canId),
    orderBy: [desc(schema.canConditionProposals.createdAt)],
  });
}

/**
 * Buat usulan bila belum ada usulan pending untuk transisi yang sama.
 * Mengembalikan usulan yang dibuat, usulan pending yang sudah ada, atau `null`
 * bila kondisi kaleng sudah sama dengan tujuan.
 */
export async function createConditionProposal(input: CreateProposalInput) {
  const can = await db.query.cans.findFirst({
    where: eq(schema.cans.id, input.canId),
    columns: { id: true, condition: true, isActive: true },
  });
  if (!can) throw new AppError('NOT_FOUND', 'Kaleng tidak ditemukan', 404);

  const from = can.condition as CanConditionValue;
  if (from === input.toCondition) return null;
  if (!isTransitionAllowed(from, input.toCondition)) {
    throw Errors.VALIDATION_ERROR(`Transisi kondisi ${from} → ${input.toCondition} tidak diizinkan`);
  }

  const existing = await findPendingProposal(input.canId, input.toCondition);
  if (existing) return existing;

  const [created] = await db.insert(schema.canConditionProposals).values({
    canId: input.canId,
    fromCondition: from,
    toCondition: input.toCondition,
    triggerSource: input.triggerSource,
    reasonCode: input.reasonCode,
    reasonNote: input.reasonNote ?? null,
    evidenceCount: input.evidenceCount ?? null,
    status: 'PENDING',
  }).returning();

  return created;
}

/**
 * Konteks persetujuan = payload JWT pengguna (sudah memuat `userId`, role, dan scope).
 * Alias ini dipakai agar maksudnya eksplisit di signature service.
 */
export type ApprovalContext = JWTPayload;

/**
 * Setujui usulan: ubah kondisi kaleng + tutup usulan lain dalam satu transaksi.
 * Kepemilikan kaleng diperiksa dengan `canService.assertCanAccess`.
 */
export async function approveConditionProposal(
  proposalId: string,
  ctx: ApprovalContext,
  reasonNote?: string | null,
  attribution?: { periodYear?: number | null; periodMonth?: number | null } | null,
  physicalReturned = false,
) {
  // Baca usulan tanpa lock untuk mengetahui canId; urutan lock seragam:
  // baris kaleng dulu, baru baris usulan.
  const proposalRef = await db.query.canConditionProposals.findFirst({
    where: eq(schema.canConditionProposals.id, proposalId),
    columns: { id: true, canId: true },
  });
  if (!proposalRef) throw new AppError('NOT_FOUND', 'Usulan tidak ditemukan', 404);

  const now = new Date();

  return db.transaction(async (tx) => {
    const can = await lockCanRow(tx, proposalRef.canId);
    await assertCanAccess(ctx, can, 'Usulan ini bukan milik ranting/kecamatan Anda');

    const [proposal] = await tx
      .select()
      .from(schema.canConditionProposals)
      .where(eq(schema.canConditionProposals.id, proposalId))
      .for('update');

    if (!proposal) throw new AppError('NOT_FOUND', 'Usulan tidak ditemukan', 404);
    if (proposal.status !== 'PENDING') {
      throw Errors.VALIDATION_ERROR(`Usulan sudah berstatus ${proposal.status}`);
    }

    const from = can.condition as CanConditionValue;
    const to = proposal.toCondition as CanConditionValue;

    if (to === 'DIKEMBALIKAN' && !physicalReturned) {
      throw new AppError(
        'PHYSICAL_RETURN_REQUIRED',
        'Konfirmasi bahwa kaleng fisik sudah dikembalikan wajib dicentang sebelum menyetujui Nonaktif',
        400,
      );
    }

    // Kondisi kaleng bisa sudah berubah (mis. diubah manual) — jangan menimpa tanpa validasi.
    if (from !== proposal.fromCondition) {
      throw new AppError(
        'CONDITION_CHANGED',
        `Kondisi kaleng sudah berubah menjadi ${from}; usulan ini tidak lagi relevan`,
        409,
      );
    }
    if (!isTransitionAllowed(from, to)) {
      throw Errors.VALIDATION_ERROR(`Transisi kondisi ${from} → ${to} tidak diizinkan`);
    }

    const currentState: CanState = {
      lifecycleStatus: can.lifecycleStatus,
      physicalCondition: can.physicalCondition,
      physicalConditionSource: can.physicalConditionSource ?? 'OBSERVED',
    };
    const resolution = resolveStateInput({ condition: to }, currentState);
    if (!resolution.ok) throw Errors.VALIDATION_ERROR(resolution.message);
    const nextState = resolution.state;
    const nextLegacy = deriveLegacyCondition(nextState.lifecycleStatus, nextState.physicalCondition);

    await tx.update(schema.cans)
      .set({
        lifecycleStatus: nextState.lifecycleStatus,
        physicalCondition: nextState.physicalCondition,
        physicalConditionSource: nextState.physicalConditionSource,
        condition: nextLegacy,
        isActive: deriveIsActive(nextState.lifecycleStatus),
        updatedAt: now,
      })
      .where(eq(schema.cans.id, proposal.canId));

    await recordCanStateChange(tx, {
      canId: proposal.canId,
      before: { ...currentState, branchId: can.branchId },
      after: { ...nextState, branchId: can.branchId },
      effectiveAt: now,
      sourceType: CAN_STATE_SOURCE.CONDITION_PROPOSAL,
      sourceId: proposalId,
      actorId: ctx.userId ?? null,
      reasonCode: proposal.reasonCode,
      periodYear: attribution?.periodYear ?? null,
      periodMonth: attribution?.periodMonth ?? null,
    });

    await syncActiveAssignmentsForCan(tx, proposal.canId, nextLegacy, now, {
      outcome: 'DIKEMBALIKAN_ADMIN',
      sourceId: proposalId,
      closedBy: ctx.userId ?? null,
      reasonCode: proposal.reasonCode,
    });

    await tx.update(schema.canConditionProposals)
      .set({
        status: 'APPROVED',
        approvedBy: ctx.userId ?? null,
        approvedAt: now,
        reasonNote: reasonNote ?? proposal.reasonNote,
      })
      .where(eq(schema.canConditionProposals.id, proposalId));

    // Usulan pending lain untuk kaleng yang sama tidak lagi relevan.
    await tx.update(schema.canConditionProposals)
      .set({
        status: 'REJECTED',
        approvedBy: ctx.userId ?? null,
        approvedAt: now,
        reasonNote: 'Ditutup otomatis: kondisi kaleng sudah berubah',
      })
      .where(and(
        eq(schema.canConditionProposals.canId, proposal.canId),
        eq(schema.canConditionProposals.status, 'PENDING'),
      ));

    return {
      proposal_id: proposalId,
      can_id: proposal.canId,
      from_condition: from,
      to_condition: to,
      approved_at: now,
    };
  });
}

/** Tolak usulan. Tidak menyentuh kondisi kaleng. */
export async function rejectConditionProposal(
  proposalId: string,
  ctx: ApprovalContext,
  reasonNote?: string | null,
) {
  const proposal = await db.query.canConditionProposals.findFirst({
    where: eq(schema.canConditionProposals.id, proposalId),
    with: { can: { columns: { id: true, branchId: true } } },
  });
  if (!proposal) throw new AppError('NOT_FOUND', 'Usulan tidak ditemukan', 404);
  if (proposal.status !== 'PENDING') {
    throw Errors.VALIDATION_ERROR(`Usulan sudah berstatus ${proposal.status}`);
  }

  await assertCanAccess(ctx, proposal.can, 'Usulan ini bukan milik ranting/kecamatan Anda');

  const now = new Date();
  const [updated] = await db.update(schema.canConditionProposals)
    .set({
      status: 'REJECTED',
      approvedBy: ctx.userId ?? null,
      approvedAt: now,
      reasonNote: reasonNote ?? proposal.reasonNote,
    })
    .where(eq(schema.canConditionProposals.id, proposalId))
    .returning();

  return updated;
}

/**
 * Riwayat penjemputan VALID satu kaleng, terbaru → terlama.
 * Hanya baris `sync_status = COMPLETED` versi submit terbaru (`getLatestCollectionCondition`),
 * sehingga resubmit tidak dihitung dua kali dan kunjungan verifikasi tidak ikut terhitung.
 * Periode tugas ikut dibaca agar otomatisasi dapat diatribusikan ke collection pemicu.
 */
export async function getValidCollectionRows(canId: string, limit = 24, client: any = db) {
  const rows = await client
    .select({
      id: schema.collections.id,
      nominal: schema.collections.nominal,
      resultOutcome: schema.collections.resultOutcome,
      emptyStreakEligible: schema.collections.emptyStreakEligible,
      needsReview: schema.collections.needsReview,
      lifecycleStatusAtCollection: schema.collections.lifecycleStatusAtCollection,
      collectedAt: schema.collections.collectedAt,
      assignmentId: schema.collections.assignmentId,
      periodYear: schema.assignments.periodYear,
      periodMonth: schema.assignments.periodMonth,
    })
    .from(schema.collections)
    .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
    .where(and(
      eq(schema.collections.canId, canId),
      eq(schema.collections.syncStatus, 'COMPLETED'),
      getLatestCollectionCondition(),
    ))
    .orderBy(
      desc(schema.collections.collectedAt),
      desc(schema.collections.createdAt),
      desc(schema.collections.id),
    )
    .limit(Math.max(limit * 4, 100));

  // Satu hasil efektif per tugas logis (kaleng + periode). Data lama bisa
  // memiliki baris pada dua assignment berbeda untuk kaleng/periode yang sama
  // (mis. visit-ISI + penjemputan); ambil versi terbaru saja.
  const seen = new Set<string>();
  const deduped: typeof rows = [];
  for (const row of rows) {
    const key = `${row.periodYear}-${row.periodMonth}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(row);
    if (deduped.length >= limit) break;
  }
  return deduped;
}

export async function getValidCollectionNominals(canId: string, limit = 24, client: any = db) {
  const rows = await getValidCollectionRows(canId, limit, client);
  return rows.map((r) => Number(r.nominal));
}

export type EmptyStreakAction = 'NONE' | 'AUTO_NON_AKTIF' | 'RESTORED_ACTIVE';

/**
 * Evaluasi hasil efektif di bawah kunci yang sama dengan writer kaleng.
 * Hasil yang perlu diperiksa tidak memicu atau dijembatani oleh otomatisasi.
 */
export async function evaluateEmptyStreakForCan(canId: string, client: any = db, now = new Date()) {
  const evaluate = async (tx: any) => {
    const locked = await lockCanRow(tx, canId);
    const condition = locked.condition as CanConditionValue;
    const rows = await getValidCollectionRows(canId, 24, tx);
    const trigger = rows[0];
    const { streak, blockedByReview } = evaluateTrailingEmptyResults(rows.map((row) => ({
      nominal: Number(row.nominal),
      emptyStreakEligible: row.emptyStreakEligible,
      needsReview: row.needsReview || row.lifecycleStatusAtCollection == null,
    })));
    const result = (action: EmptyStreakAction, blocked = blockedByReview) => ({
      can_id: canId,
      empty_streak: streak,
      action,
      blocked_by_review: blocked,
    });
    const currentState: CanState = {
      lifecycleStatus: locked.lifecycleStatus,
      physicalCondition: locked.physicalCondition,
      physicalConditionSource: locked.physicalConditionSource ?? 'OBSERVED',
    };

    if (trigger && shouldRestoreActive(condition, Number(trigger.nominal))) {
      if (blockedByReview) return result('NONE');
      if (trigger.lifecycleStatusAtCollection !== 'NON_AKTIF') return result('NONE');
      // Recheck bukti pada saat evaluasi; status tersimpan saja tidak bisa
      // mengalahkan keputusan lifecycle yang dibuat setelah penjemputan.
      const evidence = await readCollectionLifecycleEvidence(tx, canId, trigger.collectedAt, {
        state: currentState,
        branchId: locked.branchId,
      });
      if (!evidence.proven || evidence.lifecycleAtAction !== 'NON_AKTIF') {
        return result('NONE', true);
      }
      if (evidence.superseded) return result('NONE');

      const nextState = applyStatusChange(currentState, 'AKTIF');
      const nextLegacy = deriveLegacyCondition(nextState.lifecycleStatus, nextState.physicalCondition);
      await tx.update(schema.cans)
        .set({
          lifecycleStatus: nextState.lifecycleStatus,
          physicalCondition: nextState.physicalCondition,
          physicalConditionSource: nextState.physicalConditionSource,
          condition: nextLegacy,
          isActive: true,
          updatedAt: now,
        })
        .where(eq(schema.cans.id, canId));

      await recordCanStateChange(tx, {
        canId,
        before: { ...currentState, branchId: locked.branchId },
        after: { ...nextState, branchId: locked.branchId },
        effectiveAt: trigger.collectedAt,
        sourceType: CAN_STATE_SOURCE.AUTO_RESTORE_ACTIVE,
        sourceId: trigger.id,
        actorId: null,
        reasonCode: 'EMPTY_STREAK_RESET',
        periodYear: trigger.periodYear,
        periodMonth: trigger.periodMonth,
        triggerCollectionId: trigger.id,
        triggerAssignmentId: trigger.assignmentId,
      });

      await syncActiveAssignmentsForCan(tx, canId, nextLegacy, now);
      return result('RESTORED_ACTIVE');
    }

    if (!trigger || blockedByReview || !shouldProposeInactive(condition, streak)) {
      return result('NONE');
    }

    // Amandemen keputusan 3 & 19: ambang kosong yang terbukti diterapkan
    // langsung dengan jejak proposal APPROVED, tanpa mengubah kondisi fisik.
    const nextState = applyStatusChange(currentState, 'NON_AKTIF');
    const nextLegacy = deriveLegacyCondition(nextState.lifecycleStatus, nextState.physicalCondition);
    await tx.update(schema.cans)
      .set({
        lifecycleStatus: nextState.lifecycleStatus,
        physicalCondition: nextState.physicalCondition,
        physicalConditionSource: nextState.physicalConditionSource,
        condition: nextLegacy,
        isActive: true,
        updatedAt: now,
      })
      .where(eq(schema.cans.id, canId));

    const [proposal] = await tx.insert(schema.canConditionProposals).values({
      canId,
      fromCondition: condition,
      toCondition: 'NON_AKTIF',
      triggerSource: 'EMPTY_THRESHOLD',
      reasonCode: 'EMPTY_STREAK',
      reasonNote: `${streak} penjemputan kosong berturut-turut (ambang ${EMPTY_STREAK_THRESHOLD}) — diterapkan otomatis`,
      evidenceCount: streak,
      status: 'APPROVED',
      approvedBy: null,
      approvedAt: now,
    }).returning({ id: schema.canConditionProposals.id });

    await recordCanStateChange(tx, {
      canId,
      before: { ...currentState, branchId: locked.branchId },
      after: { ...nextState, branchId: locked.branchId },
      effectiveAt: now,
      sourceType: CAN_STATE_SOURCE.AUTO_EMPTY_STREAK,
      sourceId: proposal.id,
      actorId: null,
      reasonCode: 'EMPTY_STREAK',
      periodYear: trigger.periodYear,
      periodMonth: trigger.periodMonth,
      triggerCollectionId: trigger.id,
      triggerAssignmentId: trigger.assignmentId,
    });

    await syncActiveAssignmentsForCan(tx, canId, nextLegacy, now);

    await tx.update(schema.canConditionProposals)
      .set({
        status: 'REJECTED',
        approvedBy: null,
        approvedAt: now,
        reasonNote: 'Ditutup otomatis: kondisi kaleng sudah berubah',
      })
      .where(and(
        eq(schema.canConditionProposals.canId, canId),
        eq(schema.canConditionProposals.status, 'PENDING'),
      ));
    return result('AUTO_NON_AKTIF');
  };

  return typeof client.transaction === 'function' ? client.transaction(evaluate) : evaluate(client);
}

/**
 * Evaluasi ambang untuk seluruh kaleng yang masih menerima tugas pada satu scope.
 * Dipakai oleh endpoint admin yang dipicu manual — penjadwalan otomatis belum
 * dinyalakan (sesuai larangan fase 0/1), jadi pemanggilnya harus eksplisit.
 */
export async function evaluateEmptyStreakForScope(
  scope: OverviewScopeInput,
  limit = 200,
) {
  const cans = await db
    .select({ id: schema.cans.id })
    .from(schema.cans)
    .where(and(
      scopeCondition(scope),
      eq(schema.cans.isActive, true),
      eq(schema.cans.condition, 'AKTIF'),
    ))
    .limit(limit);

  const results: Awaited<ReturnType<typeof evaluateEmptyStreakForCan>>[] = [];
  for (const can of cans) {
    results.push(await evaluateEmptyStreakForCan(can.id));
  }

  return {
    evaluated: results.length,
    auto_nonaktif: results.filter((r) => r.action === 'AUTO_NON_AKTIF').length,
    restored_active: results.filter((r) => r.action === 'RESTORED_ACTIVE').length,
    blocked_by_review: results.filter((r) => r.blocked_by_review).length,
    results,
  };
}