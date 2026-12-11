import { createHash } from 'crypto';
import { db } from '../config/database';
import { logger } from '../config/logger';
import * as schema from '../database/schema';
import { eq, and, or, inArray, sql, ExtractTablesWithRelations } from 'drizzle-orm';
import { alias, PgTransaction } from 'drizzle-orm/pg-core';
import { Errors } from '../utils/errorCatalog';
import { getPostgresError } from '../utils/error-guards';
import {
  buildPeriodBoundaries,
  periodKey,
} from './periodCalendar';
import { isOrdinaryBatchCondition, isTransitionAllowed, type CanConditionValue } from './conditionRules';
import { insertActivityLog } from './auditLogService';
import {
  CAN_STATE_SOURCE,
  lockCanRow,
  recordCanStateChange,
} from './canStateHistory';
import {
  deriveIsActive,
  deriveLegacyCondition,
  stateAfterCollection,
  type CanState,
} from './canState';

/**
 * C1-T2 (§14.3): toleransi selisih jam HP vs server. `collected_at` adalah
 * klaim petugas (diisi HP), `serverTimestamp` adalah bukti sah kapan data
 * sampai server.
 */
export const CLOCK_SKEW_MINUTES = 10;

type Transaction = PgTransaction<
  any,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

/** Baca dari luar transaksi agar keberhasilan callback saja tidak menjadi bukti commit. */
export async function readCommittedCollection(collectionId: string) {
  let collection;
  try {
    collection = await db.query.collections.findFirst({
      where: eq(schema.collections.id, collectionId),
      columns: { id: true, recipientPhoneSnapshot: true, recipientNameSnapshot: true },
      with: {
        can: {
          columns: { branchId: true, ownerWhatsapp: true, ownerName: true },
          with: { branch: { columns: { name: true } } },
        },
        officer: { columns: { fullName: true } },
      },
    });
  } catch (error) {
    logger.error({ collectionId, databaseCode: getPostgresError(error)?.code }, 'Gagal membaca ulang koleksi setelah transaksi');
    throw Errors.INTERNAL_ERROR('Penyimpanan penjemputan belum dapat dikonfirmasi. Silakan coba lagi.');
  }

  if (!collection) {
    logger.error({ collectionId }, 'Koleksi tidak ditemukan setelah transaksi selesai');
    throw Errors.INTERNAL_ERROR('Penyimpanan penjemputan belum dapat dikonfirmasi. Silakan coba lagi.');
  }
  return collection;
}

// ---------------------------------------------------------------------------
// C1-T12 (§2.2) — agregat uang per PERIODE ASSIGNMENT (bukan collected_at).
// collected_at 20 Sep–9 Okt milik assignment Sept = pemasukan Sept. Satu
// helper bersama untuk dashboard monthStats + stats-range (dulu 2 SQL duplikat
// berbasis bulan collected_at — sumber angka meleset lintas toleransi).
// ---------------------------------------------------------------------------

export interface PeriodSumFilter {
  officerId?: string;
  periods: Array<{ year: number; month: number }>;
}

export async function sumCollectionsByPeriod(
  dbOrTx: Transaction | typeof db,
  filter: PeriodSumFilter,
): Promise<{ collected: number; total_nominal: number }> {
  const conds = filter.periods.map((p) =>
    and(eq(schema.assignments.periodYear, p.year), eq(schema.assignments.periodMonth, p.month)),
  );
  if (conds.length === 0) return { collected: 0, total_nominal: 0 };
  const whereParts = [
    ...(filter.officerId ? [eq(schema.collections.officerId, filter.officerId)] : []),
    or(...conds),
    eq(schema.collections.syncStatus, 'COMPLETED'),
    getLatestCollectionCondition(),
  ];
  const [row] = await dbOrTx
    .select({
      collected: sql<number>`count(*)::int`,
      total_nominal: sql<number>`coalesce(sum(${schema.collections.nominal}), 0)::bigint`,
    })
    .from(schema.collections)
    .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
    .where(and(...whereParts));
  return { collected: row?.collected ?? 0, total_nominal: Number(row?.total_nominal ?? 0) };
}

export interface CollectionDateRange {
  start: Date;
  end: Date;
}

/**
 * Rentang tanggal penghimpunan (min–max `collected_at`) untuk sekumpulan
 * petugas pada satu periode assignment. Filter disamakan dengan total BA:
 * COMPLETED + versi submit terbaru. `null` bila belum ada koleksi.
 */
export async function getCollectionDateRange(filter: {
  officerId?: string;
  officerIds?: string[];
  year: number;
  month: number;
}): Promise<CollectionDateRange | null> {
  const officerCondition = filter.officerId
    ? eq(schema.collections.officerId, filter.officerId)
    : filter.officerIds && filter.officerIds.length > 0
      ? inArray(schema.collections.officerId, filter.officerIds)
      : undefined;
  if (filter.officerId === undefined && (!filter.officerIds || filter.officerIds.length === 0)) {
    return null;
  }

  const [row] = await db
    .select({
      start: sql<Date | string | null>`min(${schema.collections.collectedAt})`,
      end: sql<Date | string | null>`max(${schema.collections.collectedAt})`,
    })
    .from(schema.collections)
    .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
    .where(and(
      officerCondition,
      eq(schema.assignments.periodYear, filter.year),
      eq(schema.assignments.periodMonth, filter.month),
      eq(schema.collections.syncStatus, 'COMPLETED'),
      getLatestCollectionCondition(),
    ));

  if (!row?.start || !row?.end) return null;
  // postgres-js mengembalikan agregat MIN/MAX timestamp sebagai string tanpa
  // zona ("2026-11-05 03:00:00"). Nilai tersimpan UTC — parse sebagai UTC,
  // bukan waktu lokal server.
  const toDate = (value: Date | string): Date => {
    if (value instanceof Date) return value;
    const normalized = value.includes('T') ? value : value.replace(' ', 'T');
    const hasZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(normalized);
    return new Date(hasZone ? normalized : `${normalized}Z`);
  };
  return { start: toDate(row.start), end: toDate(row.end) };
}

// ---------------------------------------------------------------------------
// C1-T4 (§7.5, baris T4) — kunci pasca-FINAL di choke point submit/resubmit.
// Baris submission yang belum ada = terbuka (belum FINAL).
// C1-T7 (§14.8): + jendela reopen — DRAFT-dibuka-kembali yang lewat
// `reopened_until` terkunci lagi (minta reopen ulang = perpanjangan).
// ---------------------------------------------------------------------------

/**
 * C1-T7 (direvisi 2026-11-03): jendela koreksi 48 jam **bukan lagi gerbang**.
 * Tanggal hanya pengingat; koreksi boleh dilakukan kapan pun selama baris
 * submission belum FINAL. Fungsi dipertahankan agar seluruh call site tetap
 * kompatibel dan semantiknya hanya satu tempat.
 */
export function assertReopenWindowOpen(_sub: { reopenedUntil: Date | null }, _now: Date = new Date()): void {
  // Sengaja no-op: tidak ada penolakan berbasis waktu.
}

export async function assertSubmissionOpen(
  dbOrTx: Transaction | typeof db,
  officerId: string,
  year: number,
  month: number,
  now: Date = new Date(),
  correctedAt?: Date,
): Promise<void> {
  // Syarat review-T4 #2: kunci baris submission (SELECT … FOR UPDATE) agar
  // submit yang commit tepat setelah FINAL commit tidak lolos di READ
  // COMMITTED. Pemanggil yang menulis (termasuk skip) memakai transaksi;
  // "baris belum ada = terbuka" tetap berlaku.
  await dbOrTx.execute(sql`SELECT id FROM ppk_submissions WHERE officer_id = ${officerId} AND period_year = ${year} AND period_month = ${month} FOR UPDATE`);
  const sub = await dbOrTx.query.ppkSubmissions.findFirst({
    where: and(
      eq(schema.ppkSubmissions.officerId, officerId),
      eq(schema.ppkSubmissions.periodYear, year),
      eq(schema.ppkSubmissions.periodMonth, month),
    ),
    columns: { status: true, reopenedUntil: true, finalizedAt: true, updatedAt: true },
  });
  if (sub?.status === 'FINAL') {
    // GW-05 (keputusan pemilik 7 Des 2026): koreksi yang dicatat sebelum
    // FINAL tetap diterima walau sinkronisasinya tiba setelah FINAL.
    // Kelayakan 24 jam sejak penjemputan diperiksa pemanggil; di sini
    // correctedAt hanya dibandingkan dengan momen FINAL.
    const finalAt = sub.finalizedAt ?? sub.updatedAt;
    if (!correctedAt || !finalAt || correctedAt.getTime() > finalAt.getTime()) {
      throw Errors.QR_ALREADY_SUBMITTED(
        `Setoran periode ${periodKey(year, month)} sudah FINAL — hubungi Admin Ranting bila perlu reopen.`,
      );
    }
  }
  if (sub) assertReopenWindowOpen(sub, now);
}

/** Untuk rute skip: assignment ACTIVE milik petugas tak bisa di-skip bila FINAL. */
export async function assertAssignmentSkippable(
  dbOrTx: Transaction | typeof db,
  assignment: { officerId: string; periodYear: number; periodMonth: number },
  now: Date = new Date(),
): Promise<void> {
  await assertSubmissionOpen(dbOrTx, assignment.officerId, assignment.periodYear, assignment.periodMonth, now);
}

type ResubmitCollectionInput = {
  collectionId: string;
  nominal: number;
  alasanResubmit: string;
  requiredOfficerId?: string;
  requiredBranchId?: string;
  operationId?: string;
  /** GW-05: waktu koreksi dicatat di HP. Biaya kompatibilitas: bila
   * tidak diberikan (aplikasi lama), waktu penerimaan server dipakai. */
  correctedAt?: Date;
};

/**
 * Latest collection policy:
 * - collections are immutable financial records;
 * - correction/resubmit MUST INSERT a new row;
 * - the current/latest row is the row with MAX(submit_sequence)
 *   for the same assignment_id + can_id pair.
 */
export function getLatestCollectionCondition() {
  const c2 = alias(schema.collections, 'c2');
  return eq(
    schema.collections.submitSequence,
    db.select({ maxSeq: sql<number>`max(${c2.submitSequence})` })
      .from(c2)
      .where(and(
        eq(c2.assignmentId, schema.collections.assignmentId),
        eq(c2.canId, schema.collections.canId)
      ))
  );
}

/**
 * Validasi apakah assignment aktif, valid, dan dimiliki officer.
 *
 * Direvisi 2026-11-03: kunci periode berbasis tanggal DIHAPUS. Setoran untuk
 * periode lama tetap diterima (hanya ditandai terlambat); atribusi uang tetap
 * memakai periode assignment, bukan bulan `collected_at`.
 */
export async function validateAssignmentForSubmit(
  tx: Transaction,
  assignmentId: string,
  canId: string,
  officerId: string,
  _now: Date = new Date()
) {
  const assignment = await tx.query.assignments.findFirst({
    where: and(
      eq(schema.assignments.id, assignmentId),
      eq(schema.assignments.officerId, officerId),
      eq(schema.assignments.status, 'ACTIVE')
    ),
  });

  if (!assignment) {
    throw Errors.ASSIGNMENT_INVALID();
  }
  if (assignment.canId !== canId) {
    throw Errors.CAN_ID_MISMATCH();
  }

  return assignment;
}

/**
 * C1-T2 (direvisi 2026-11-03): jendela `collected_at` kini **penanda**, bukan
 * gerbang. Setoran di luar jendela [assign 20, toleransi tgl 9] tetap diterima
 * dan dihitung ke periode assignment-nya; keluarannya dipakai UI untuk badge
 * "terlambat". Hanya `collected_at` yang tidak valid yang ditolak.
 */
export interface CollectWindowStatus {
  late: boolean;
  period: string;
  collected_at: string;
  window_start: string;
  window_end: string;
}

export function collectWindowStatus(
  collectedAt: Date,
  periodYear: number,
  periodMonth: number
): CollectWindowStatus {
  const b = buildPeriodBoundaries(periodYear, periodMonth);
  const skewMs = CLOCK_SKEW_MINUTES * 60 * 1000;
  const t = collectedAt.getTime();
  const period = periodKey(periodYear, periodMonth);
  if (Number.isNaN(t)) {
    throw Errors.VALIDATION_ERROR(`collected_at tidak valid untuk periode ${period}.`, {
      reason: 'COLLECTED_AT_INVALID',
      period,
    });
  }
  const windowStart = new Date(b.assignDate.getTime() - skewMs);
  const windowEnd = new Date(b.toleranceEnd.getTime() + skewMs);
  return {
    late: t < windowStart.getTime() || t > windowEnd.getTime(),
    period,
    collected_at: collectedAt.toISOString(),
    window_start: windowStart.toISOString(),
    window_end: windowEnd.toISOString(),
  };
}

/** Alias lama — tidak lagi melempar untuk tanggal di luar jendela. */
export function assertCollectedAtInWindow(
  collectedAt: Date,
  periodYear: number,
  periodMonth: number
): CollectWindowStatus {
  return collectWindowStatus(collectedAt, periodYear, periodMonth);
}

async function assertNoExistingFirstSubmit(
  tx: Transaction,
  assignmentId: string,
  canId: string
) {
  const existing = await tx.query.collections.findFirst({
    where: and(
      eq(schema.collections.assignmentId, assignmentId),
      eq(schema.collections.canId, canId),
      eq(schema.collections.submitSequence, 1)
    ),
    columns: { id: true },
  });

  if (existing) {
    throw Errors.QR_ALREADY_SUBMITTED();
  }
}

/**
 * Melakukan submit koleksi pertama (insert collection + update assignment + update can).
 *
 * Catatan: submit pertama selalu submit_sequence = 1. Koreksi/resubmit tidak boleh
 * memakai fungsi ini; gunakan resubmitCollection() agar sequence dan audit nominal
 * tetap konsisten.
 */
export function hashCollectionOperationPayload(payload: {
  assignmentId: string;
  canId: string;
  nominal: number;
  collectedAt: Date | string;
  condition: CanConditionValue;
  physicalCondition: 'BAIK' | 'RUSAK' | 'HILANG';
  visitOutcome?: 'ISI';
}): string {
  const canonical = JSON.stringify([
    payload.assignmentId,
    payload.canId,
    payload.nominal,
    new Date(payload.collectedAt).toISOString(),
    payload.condition,
    payload.physicalCondition,
    payload.visitOutcome ?? null,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

export async function submitCollection(
  tx: Transaction,
  data: {
    assignmentId: string;
    canId: string;
    officerId: string;
    /** User login yang melakukan aksi; diutamakan dari officer.userId. */
    actorUserId?: string | null;
    /** Khusus kunjungan NON_AKTIF dengan nominal; ordinary submit tetap menolak lifecycle boundary. */
    allowNonActiveRestore?: boolean;
    visitOutcome?: 'ISI';
    nominal: number;
    collectedAt: Date;
    latitude?: string | null;
    longitude?: string | null;
    offlineId?: string | null;
    offlinePayloadHash?: string | null;
    deviceInfo?: any;
    /**
     * Kondisi kaleng menurut PPK saat menjemput (halaman submit:
     * baik/rusak/hilang). FINAL langsung: ditulis ke kaleng + audit.
     * Sama dengan kini = no-op. Transisi tak valid ditolak DI DEPAN
     * (sebelum uang tersimpan) — setelah lolos, uang dan kondisi
     * tersimpan satu paket (tanpa konsep "laporan gagal").
     */
    condition?: CanConditionValue | null;
  },
  now: Date = new Date(),
) {
  // Kunci baris kaleng sebelum membaca state/transisi. Semua jalur
  // state-changing memakai lock yang sama dan urutan konsisten.
  const lockedCan = await lockCanRow(tx, data.canId);
  const currentState: CanState = {
    lifecycleStatus: lockedCan.lifecycleStatus,
    physicalCondition: lockedCan.physicalCondition,
    physicalConditionSource: lockedCan.physicalConditionSource ?? 'OBSERVED',
  };

  // Validasi kondisi di depan: ngawur ditolak sebelum uang tersentuh.
  let conditionChange: { from: CanConditionValue; to: CanConditionValue; nextState: CanState } | null = null;
  if (data.condition) {
    if (!isOrdinaryBatchCondition(data.condition)) {
      throw Errors.VALIDATION_ERROR('Batch biasa hanya menerima kondisi AKTIF, RUSAK, atau HILANG');
    }
    const from = lockedCan.condition as CanConditionValue;
    if (data.visitOutcome && from !== 'NON_AKTIF') {
      throw Errors.VALIDATION_ERROR('Kunjungan ISI hanya dapat dilakukan pada kaleng NON_AKTIF');
    }
    if ((from === 'NON_AKTIF' || from === 'DIKEMBALIKAN') && !data.allowNonActiveRestore) {
      throw Errors.VALIDATION_ERROR('Kaleng NON_AKTIF/DIKEMBALIKAN harus memakai tindakan kunjungan khusus');
    }
    if (from !== data.condition && !isTransitionAllowed(from, data.condition)) {
      throw Errors.VALIDATION_ERROR(`Transisi kondisi ${from} → ${data.condition} tidak diizinkan`);
    }
    const physicalCondition = data.condition === 'AKTIF' ? 'BAIK' : data.condition;
    const nextState = stateAfterCollection(currentState, physicalCondition, {
      restoreLifecycle: data.visitOutcome === 'ISI',
    });
    conditionChange = { from, to: data.condition, nextState };
  }

  await assertNoExistingFirstSubmit(tx, data.assignmentId, data.canId);

  // C1-T4 (§7.5): setoran periode yang sudah FINAL terkunci penuh.
  // C1-T7: + jendela reopen (now diinjeksi agar uji deterministik).
  // Ulangi pemeriksaan setelah lock kaleng: aksi Tidak Dijemput dari
  // perangkat lain bisa commit sejak validasi awal di route/batch.
  const target = await validateAssignmentForSubmit(tx, data.assignmentId, data.canId, data.officerId);
  await assertSubmissionOpen(tx, data.officerId, target.periodYear, target.periodMonth, now);

  const [collection] = await tx.insert(schema.collections).values({
    assignmentId: data.assignmentId,
    canId: data.canId,
    officerId: data.officerId,
    nominal: BigInt(data.nominal),
    collectedAt: data.collectedAt,
    submittedAt: new Date(),
    syncedAt: new Date(),
    syncStatus: 'COMPLETED',
    serverTimestamp: new Date(),
    deviceInfo: data.deviceInfo,
    latitude: data.latitude,
    longitude: data.longitude,
    offlineId: data.offlineId,
    offlinePayloadHash: data.offlinePayloadHash,
    submitSequence: 1,
    // GW-06: bekukan penerima dari baris kaleng yang sudah terkunci dalam
    // transaksi ini — perubahan profil sesudah commit tidak mengubahnya.
    recipientPhoneSnapshot: lockedCan.ownerWhatsapp,
    recipientNameSnapshot: lockedCan.ownerName,
  }).returning();

  await tx.update(schema.assignments)
    .set({ status: 'COMPLETED', completedAt: new Date() })
    .where(eq(schema.assignments.id, data.assignmentId));

  await tx.update(schema.cans).set({
    lastCollectedAt: data.collectedAt,
    totalCollected: sql`${schema.cans.totalCollected} + ${BigInt(data.nominal)}`,
    collectionCount: sql`${schema.cans.collectionCount} + 1`
  }).where(eq(schema.cans.id, data.canId));

  if (conditionChange) {
    const nextState = conditionChange.nextState;
    const nextLegacy = deriveLegacyCondition(nextState.lifecycleStatus, nextState.physicalCondition);

    await tx.update(schema.cans).set({
      lifecycleStatus: nextState.lifecycleStatus,
      physicalCondition: nextState.physicalCondition,
      physicalConditionSource: nextState.physicalConditionSource,
      condition: nextLegacy,
      isActive: deriveIsActive(nextState.lifecycleStatus),
      updatedAt: new Date(),
    }).where(eq(schema.cans.id, data.canId));

    const officer = await tx.query.officers.findFirst({
      where: eq(schema.officers.id, data.officerId),
      columns: { userId: true },
    });
    const auditUserId = data.actorUserId ?? officer?.userId ?? null;
    if (!auditUserId) {
      throw Errors.VALIDATION_ERROR('Identitas login petugas tidak tersedia untuk audit');
    }

    // Event ledger memakai waktu kejadian (`collected_at`), bukan waktu sync.
    // Periode rekap berasal dari assignment asal, bukan bulan collected_at.
    await recordCanStateChange(tx, {
      canId: data.canId,
      before: { ...currentState, branchId: lockedCan.branchId },
      after: { ...nextState, branchId: lockedCan.branchId },
      effectiveAt: data.collectedAt,
      sourceType: CAN_STATE_SOURCE.COLLECTION,
      sourceId: collection.id,
      actorId: auditUserId,
      periodYear: target?.periodYear ?? null,
      periodMonth: target?.periodMonth ?? null,
      triggerCollectionId: collection.id,
      triggerAssignmentId: data.assignmentId,
    });

    // Audit memakai client transaksi yang sama. Jika insert audit gagal,
    // seluruh submit rollback; tidak ada kondisi bisnis tanpa jejak audit.
    await insertActivityLog({
      userId: auditUserId,
      officerId: data.officerId,
      actionType: 'CAN_CONDITION_RECORDED',
      entityType: 'can',
      entityId: data.canId,
      oldData: { from: conditionChange.from },
      newData: {
        to: conditionChange.to,
        collection_nominal: data.nominal,
        collected_at: data.collectedAt.toISOString(),
        changed: conditionChange.from !== conditionChange.to,
      },
      ipAddress: 'collection-submit',
      userAgent: null,
    }, tx);
  }

  return collection;
}

/**
 * Melakukan koreksi koleksi secara immutable: insert versi baru dengan
 * submit_sequence + 1 lalu update agregat kaleng berdasarkan selisih nominal.
 */
export async function resubmitCollection(
  tx: Transaction,
  input: ResubmitCollectionInput,
  now: Date = new Date(),
) {
  const oldCollection = await tx.query.collections.findFirst({
    where: eq(schema.collections.id, input.collectionId),
    with: {
      can: {
        with: { branch: true }
      }
    },
  });

  if (!oldCollection) {
    throw Errors.COLLECTION_NOT_FOUND();
  }

  if (input.requiredOfficerId && oldCollection.officerId !== input.requiredOfficerId) {
    throw Errors.COLLECTION_NOT_FOUND();
  }

  if (input.requiredBranchId && oldCollection.can?.branchId !== input.requiredBranchId) {
    throw Errors.FORBIDDEN();
  }

  // Serialize the operation key across cans as well as across processes.
  if (input.operationId) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${input.operationId}, 0))`);
  }
  const lockedCan = await lockCanRow(tx, oldCollection.canId);

  if (input.operationId) {
    const previous = await tx.query.collections.findFirst({
      where: eq(schema.collections.correctionOperationId, input.operationId),
    });
    if (previous) {
      if (previous.correctionSourceId !== oldCollection.id ||
          previous.officerId !== oldCollection.officerId ||
          previous.nominal !== BigInt(input.nominal) ||
          previous.alasanResubmit !== input.alasanResubmit) {
        throw Errors.CONFLICT('Identitas koreksi sudah digunakan untuk data lain');
      }
      return { oldCollection, newCollection: previous, replayed: true };
    }
  }

  // GW-05: kelayakan koreksi dinilai dari waktu koreksi dicatat di HP
  // (correctedAt), bukan waktu sinkronisasi. Penegakan jendela 24 jam
  // berlaku bila correctedAt dikirim klien; tanpa field itu (aplikasi
  // lama/pemanggil internal) tidak ada penolakan berbasis jendela dan
  // waktu penerimaan server dipakai sebagai correctedAt tersimpan —
  // transisi sampai field ini wajib di versi aplikasi berikutnya.
  if (input.correctedAt && !Number.isFinite(input.correctedAt.getTime())) {
    throw Errors.VALIDATION_ERROR('Waktu koreksi tidak valid.', { reason: 'CORRECTION_TIME_INVALID' });
  }
  const correctedAt = input.correctedAt ?? now;
  if (input.correctedAt) {
    if (correctedAt.getTime() < oldCollection.collectedAt.getTime()) {
      throw Errors.VALIDATION_ERROR('Waktu koreksi sebelum penjemputan dicatat.', { reason: 'CORRECTION_BEFORE_COLLECTION' });
    }
    if (correctedAt.getTime() > oldCollection.collectedAt.getTime() + 86_400_000) {
      throw Errors.CORRECTION_WINDOW_EXPIRED(undefined, {
        reason: 'CORRECTION_WINDOW_EXPIRED',
        collected_at: oldCollection.collectedAt.toISOString(),
        corrected_at: correctedAt.toISOString(),
      });
    }
    if (correctedAt.getTime() > now.getTime() + CLOCK_SKEW_MINUTES * 60_000) {
      throw Errors.VALIDATION_ERROR('Waktu koreksi berada di masa depan.', { reason: 'CORRECTION_TIME_FUTURE' });
    }
  }

  const [latestRecord] = await tx.select({ maxSeq: sql<number>`max(${schema.collections.submitSequence})` })
    .from(schema.collections)
    .where(and(
      eq(schema.collections.assignmentId, oldCollection.assignmentId),
      eq(schema.collections.canId, oldCollection.canId)
    ));

  const latestSequence = Number(latestRecord?.maxSeq || 0);
  if (oldCollection.submitSequence !== latestSequence) {
    throw Errors.NOT_LATEST();
  }

  // C1-T4 (§7.5): koreksi pasca-FINAL ditolak (ubah = reopen T7 dulu).
  // C1-T7: + jendela reopen.
  const resubmitTarget = await tx.query.assignments.findFirst({
    where: eq(schema.assignments.id, oldCollection.assignmentId),
    columns: { periodYear: true, periodMonth: true },
  });
  if (resubmitTarget) {
    await assertSubmissionOpen(tx, oldCollection.officerId, resubmitTarget.periodYear, resubmitTarget.periodMonth, now, correctedAt);
  }

  const nextSequence = latestSequence + 1;
  const newNominal = BigInt(input.nominal);
  const [newCollection] = await tx.insert(schema.collections).values({
    assignmentId: oldCollection.assignmentId,
    canId: oldCollection.canId,
    officerId: oldCollection.officerId,
    nominal: newNominal,
    collectedAt: oldCollection.collectedAt,
    submittedAt: new Date(),
    syncedAt: new Date(),
    syncStatus: 'COMPLETED',
    serverTimestamp: new Date(),
    submitSequence: nextSequence,
    alasanResubmit: input.alasanResubmit,
    correctionOperationId: input.operationId ?? null,
    correctionSourceId: input.operationId ? oldCollection.id : null,
    correctedAt,
    // GW-06: baris koreksi membekukan profil terkini saat koreksi dibuat
    // (dari baris yang terkunci), sesuai aturan pesan koreksi.
    recipientPhoneSnapshot: lockedCan.ownerWhatsapp,
    recipientNameSnapshot: lockedCan.ownerName,
    deviceInfo: oldCollection.deviceInfo,
    latitude: oldCollection.latitude,
    longitude: oldCollection.longitude,
    offlineId: oldCollection.offlineId ? `${oldCollection.offlineId}-rev-${nextSequence}` : null,
  }).returning();

  const diff = newNominal - oldCollection.nominal;
  await tx.update(schema.cans).set({
    totalCollected: sql`${schema.cans.totalCollected} + ${diff}`,
    updatedAt: new Date()
  }).where(eq(schema.cans.id, oldCollection.canId));

  return { oldCollection, newCollection, replayed: false };
}
