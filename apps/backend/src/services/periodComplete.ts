/**
 * Penutup periode PPK: tugas ACTIVE periode berjalan + ACTIVE kedaluwarsa
 * (< periode berjalan) menjadi UNCOLLECTED + satu baris audit.
 * Tanpa ini assignment lama abadi (tampil di daftar tapi semua aksi ditolak
 * kunci periode). Dipakai rute POST /mobile/periods/complete.
 */
import { db } from '../config/database';
import * as schema from '../database/schema';
import { and, eq, inArray, lt, or } from 'drizzle-orm';
import { insertActivityLog } from './auditLogService';
import { assertSubmissionOpen } from './collectionSubmission';
import { currentOperationalPeriod } from '../utils/operationalTimeZone';
import type { PeriodRef } from './periodState';

export interface PeriodCompleteResult {
  period: string;
  skipped_count: number;
  expired_closed_count: number;
  message: string;
}

export async function completeOfficerPeriod(
  input: { officerId: string; userId: string | null; ipAddress: string | null; userAgent: string | null },
  now: Date = new Date(),
  target?: PeriodRef,
): Promise<PeriodCompleteResult> {
  const targetPeriod = target ?? currentOperationalPeriod(now);
  const periodYear = targetPeriod.year;
  const periodMonth = targetPeriod.month;
  const period = `${periodYear}-${String(periodMonth).padStart(2, '0')}`;

  const currentWhere = and(
    eq(schema.assignments.officerId, input.officerId),
    eq(schema.assignments.periodYear, periodYear),
    eq(schema.assignments.periodMonth, periodMonth),
    eq(schema.assignments.status, 'ACTIVE'),
  );
  const expiredWhere = and(
    eq(schema.assignments.officerId, input.officerId),
    eq(schema.assignments.status, 'ACTIVE'),
    or(
      lt(schema.assignments.periodYear, periodYear),
      and(eq(schema.assignments.periodYear, periodYear), lt(schema.assignments.periodMonth, periodMonth)),
    ),
  );

  const result = await db.transaction(async (tx) => {
    // Sama dengan skip/reopen/submit: kunci assignment sebelum setoran.
    // Hanya ubah baris yang betul-betul terkunci dan diperiksa; tugas yang
    // baru aktif di tengah penutupan tidak boleh ikut sweep tanpa guard.
    const rows = await tx.select({
      id: schema.assignments.id,
      periodYear: schema.assignments.periodYear,
      periodMonth: schema.assignments.periodMonth,
    }).from(schema.assignments).where(or(currentWhere, expiredWhere))
      .orderBy(schema.assignments.periodYear, schema.assignments.periodMonth, schema.assignments.id)
      .for('update');
    if (rows.length === 0) return { closedCurrent: 0, closedExpired: 0 };

    let lastPeriod = '';
    let closedCurrent = 0;
    for (const row of rows) {
      const key = `${row.periodYear}-${row.periodMonth}`;
      if (lastPeriod !== key) {
        await assertSubmissionOpen(tx, input.officerId, row.periodYear, row.periodMonth);
        lastPeriod = key;
      }
      if (row.periodYear === periodYear && row.periodMonth === periodMonth) closedCurrent += 1;
    }

    const stamp = new Date();
    await tx.update(schema.assignments)
      .set({
        status: 'UNCOLLECTED', updatedAt: stamp, completedAt: stamp,
        // Penutupan periode adalah kejadian baru, bukan ACK skip sebelumnya.
        // Pertahankan notes historis; metadata ini hanya identitas status terkini.
        skipReasonCode: null, skipOperationId: null, skipBaseRevision: null,
      })
      .where(inArray(schema.assignments.id, rows.map(row => row.id)));
    return { closedCurrent, closedExpired: rows.length - closedCurrent };
  });
  const updatedCurrentCount = result.closedCurrent;
  const updatedExpiredCount = result.closedExpired;
  if (updatedCurrentCount === 0 && updatedExpiredCount === 0) {
    return { period, skipped_count: 0, expired_closed_count: 0, message: 'Tidak ada tugas yang perlu ditandai' };
  }

  try {
    await insertActivityLog({
      userId: input.userId,
      officerId: input.officerId,
      actionType: 'PERIOD_COMPLETED',
      entityType: 'assignment',
      entityId: null,
      oldData: null,
      newData: {
        period,
        skipped_count: updatedCurrentCount,
        expired_closed_count: updatedExpiredCount,
      },
      ipAddress: input.ipAddress ?? 'period-complete',
      userAgent: input.userAgent,
    });
  } catch {
    // Audit tidak boleh menggagalkan tutup periode yang sah.
  }

  return {
    period,
    skipped_count: updatedCurrentCount,
    expired_closed_count: updatedExpiredCount,
    message: updatedExpiredCount > 0
      ? `${updatedCurrentCount} tugas periode berjalan + ${updatedExpiredCount} tugas kedaluwarsa ditandai tidak selesai`
      : `${updatedCurrentCount} tugas ditandai tidak selesai untuk periode berjalan`,
  };
}
