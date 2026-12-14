import { and, eq, sql } from 'drizzle-orm';
import { db } from '../config/database';
import * as schema from '../database/schema';
import { AppError } from '../utils/AppError';

type Tx = Pick<typeof db, 'insert' | 'select' | 'update' | 'query' | 'execute'>;

function taskKey(canId: string, year: number, month: number): string {
  return `${canId}:${year}:${month}`;
}

/**
 * Pastikan baris tugas logis (kaleng, periode) ada. Semua writer assignment
 * memakai fungsi ini agar transfer tidak membuat target baru.
 */
export async function ensurePeriodCanTask(
  tx: Tx,
  canId: string,
  year: number,
  month: number,
): Promise<string> {
  await tx
    .insert(schema.periodCanTasks)
    .values({ canId, periodYear: year, periodMonth: month })
    .onConflictDoNothing({
      target: [
        schema.periodCanTasks.canId,
        schema.periodCanTasks.periodYear,
        schema.periodCanTasks.periodMonth,
      ],
    });

  const [task] = await tx
    .select({ id: schema.periodCanTasks.id })
    .from(schema.periodCanTasks)
    .where(and(
      eq(schema.periodCanTasks.canId, canId),
      eq(schema.periodCanTasks.periodYear, year),
      eq(schema.periodCanTasks.periodMonth, month),
    ))
    .limit(1);

  if (!task) {
    throw new Error(`Gagal membuat tugas periode ${year}-${month} untuk kaleng ${canId}`);
  }
  return task.id;
}

/**
 * Petakan sekumpulan assignment ke task id. Dipakai sebelum batch insert agar
 * setiap segmen menunjuk tugas logis yang sama.
 */
export async function ensureTaskIdsForAssignments(
  tx: Tx,
  assignments: Array<{ canId: string; periodYear: number; periodMonth: number }>,
): Promise<Map<string, string>> {
  const unique = new Map<string, { canId: string; periodYear: number; periodMonth: number }>();
  for (const item of assignments) {
    unique.set(taskKey(item.canId, item.periodYear, item.periodMonth), item);
  }

  const ids = new Map<string, string>();
  for (const [key, item] of unique) {
    ids.set(key, await ensurePeriodCanTask(tx, item.canId, item.periodYear, item.periodMonth));
  }
  return ids;
}

/**
 * Tutup seluruh segmen aktif satu kaleng. Dipakai saat kaleng menjadi
 * Nonaktif/pengembalian fisik; tugas yang sudah selesai tidak diubah.
 *
 * Menolak mutasi segmen yang periodenya FINAL — pemanggil harus reopen sah
 * lebih dulu. TIDAK mengubah tugas historis nonaktif.
 */
export interface AssignmentClosureMeta {
  outcome: string;
  sourceId: string;
  closedBy: string | null;
  reasonCode?: string | null;
  /** true = izinkan penutupan meski setoran terkait FINAL. */
  allowFinalOverride?: boolean;
}

export async function closeActiveAssignmentsForCan(
  tx: Tx,
  canId: string,
  now: Date = new Date(),
  status: 'COMPLETED' | 'UNCOLLECTED' = 'COMPLETED',
  closure?: AssignmentClosureMeta,
): Promise<void> {
  const active = await tx
    .select({
      id: schema.assignments.id,
      officerId: schema.assignments.officerId,
      periodYear: schema.assignments.periodYear,
      periodMonth: schema.assignments.periodMonth,
    })
    .from(schema.assignments)
    .where(and(
      eq(schema.assignments.canId, canId),
      eq(schema.assignments.status, 'ACTIVE'),
    ));

  // Serialisasi dengan finalisasi: kunci identitas stabil (petugas, periode)
  // — protokol yang sama dengan assertSubmissionOpen/finalisasi, dan tetap
  // bekerja ketika baris ppk_submissions belum ada.
  const lockKeys = [...new Set(active.map(row => `${row.officerId}|${row.periodYear}|${row.periodMonth}`))].sort();
  for (const key of lockKeys) {
    const [officerId, y, m] = key.split('|');
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`ppk-submission:${officerId}:${y}:${m}`}, 0))`,
    );
  }

  // FINAL guard: tolak penutupan tugas apa pun yang periodenya terkunci.
  for (const row of active) {
    const [sub] = await tx
      .select({ status: schema.ppkSubmissions.status })
      .from(schema.ppkSubmissions)
      .where(and(
        eq(schema.ppkSubmissions.officerId, row.officerId),
        eq(schema.ppkSubmissions.periodYear, row.periodYear),
        eq(schema.ppkSubmissions.periodMonth, row.periodMonth),
      ))
      .limit(1);
    if (sub?.status === 'FINAL' && !closure?.allowFinalOverride) {
      throw new AppError(
        'QR_ALREADY_SUBMITTED',
        `Setoran periode ${row.periodYear}-${String(row.periodMonth).padStart(2, '0')} sudah FINAL — reopen sah diperlukan sebelum menutup tugas.`,
        409,
      );
    }
  }

  // Penutupan atomik: baris yang tidak lagi ACTIVE (kalah dengan writer lain)
  // tidak boleh "berhasil tercatat tertutup"; transaksi kalah dibatalkan utuh.
  const closed = await tx
    .update(schema.assignments)
    .set({
      status,
      completedAt: now,
      updatedAt: now,
      ...(status === 'COMPLETED' && closure
        ? {
            closureOutcome: closure.outcome,
            closureSourceId: closure.sourceId,
            closedBy: closure.closedBy,
            closureReason: closure.reasonCode ?? null,
            closedAt: now,
          }
        : {}),
    })
    .where(and(
      eq(schema.assignments.canId, canId),
      eq(schema.assignments.status, 'ACTIVE'),
    ))
    .returning({ id: schema.assignments.id });
  if (closed.length !== active.length) {
    throw new AppError(
      'CONFLICT',
      'Tugas ini sudah diselesaikan atau dipindahkan pihak lain. Muat ulang daftar tugas.',
      409,
    );
  }
}
