/**
 * Penutup periode PPK: tugas ACTIVE periode berjalan + ACTIVE kedaluwarsa
 * (< periode berjalan) menjadi UNCOLLECTED + satu baris audit.
 * Tanpa ini assignment lama abadi (tampil di daftar tapi semua aksi ditolak
 * kunci periode). Dipakai rute POST /mobile/periods/complete.
 */
import { db } from '../config/database';
import * as schema from '../database/schema';
import { and, eq, lt, or, sql } from 'drizzle-orm';
import { AppError } from '../utils/AppError';
import { insertActivityLog } from './auditLogService';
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

  const [activeCount, expiredCount] = await Promise.all([
    db.$count(schema.assignments, currentWhere),
    db.$count(schema.assignments, expiredWhere),
  ]);

  if (activeCount === 0 && expiredCount === 0) {
    return { period, skipped_count: 0, expired_closed_count: 0, message: 'Tidak ada tugas yang perlu ditandai' };
  }

  const stamp = new Date();

  // Periode yang terdampak (berjalan + kedaluwarsa): dilarang ditutup bila
  // salah satu sudah FINAL — butuh reopen sah (temuan 04).
  const affectedRows = await db
    .selectDistinct({
      periodYear: schema.assignments.periodYear,
      periodMonth: schema.assignments.periodMonth,
    })
    .from(schema.assignments)
    .where(or(currentWhere, expiredWhere));
  const affectedPeriods = affectedRows
    .map((row) => `${row.periodYear}-${String(row.periodMonth).padStart(2, '0')}`)
    .sort();
  if (affectedPeriods.length > 0) {
    for (const row of affectedRows) {
      const [sub] = await db
        .select({ status: schema.ppkSubmissions.status })
        .from(schema.ppkSubmissions)
        .where(and(
          eq(schema.ppkSubmissions.officerId, input.officerId),
          eq(schema.ppkSubmissions.periodYear, row.periodYear),
          eq(schema.ppkSubmissions.periodMonth, row.periodMonth),
        ))
        .limit(1);
      if (sub?.status === 'FINAL') {
        throw new AppError(
          'QR_ALREADY_SUBMITTED',
          `Setoran periode ${row.periodYear}-${String(row.periodMonth).padStart(2, '0')} sudah FINAL — reopen sah diperlukan sebelum Selesai Periode.`,
          409,
        );
      }
    }
  }

  const result = await db.transaction(async (tx) => {
    // Serialisasi identitas (petugas, periode) — protokol finalisasi yang sama.
    for (const row of [...affectedRows].sort((a, b) => a.periodYear - b.periodYear || a.periodMonth - b.periodMonth)) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`ppk-submission:${input.officerId}:${row.periodYear}:${row.periodMonth}`}, 0))`,
      );
      const [sub] = await tx
        .select({ status: schema.ppkSubmissions.status })
        .from(schema.ppkSubmissions)
        .where(and(
          eq(schema.ppkSubmissions.officerId, input.officerId),
          eq(schema.ppkSubmissions.periodYear, row.periodYear),
          eq(schema.ppkSubmissions.periodMonth, row.periodMonth),
        ))
        .limit(1);
      if (sub?.status === 'FINAL') {
        throw new AppError(
          'QR_ALREADY_SUBMITTED',
          `Setoran periode ${row.periodYear}-${String(row.periodMonth).padStart(2, '0')} sudah FINAL — reopen sah diperlukan sebelum Selesai Periode.`,
          409,
        );
      }
    }

    const closedCurrent = activeCount > 0
      ? await tx.update(schema.assignments)
          .set({ status: 'UNCOLLECTED', updatedAt: stamp, completedAt: stamp })
          .where(and(currentWhere, eq(schema.assignments.status, 'ACTIVE')))
          .returning({ id: schema.assignments.id })
      : [];
    const closedExpired = expiredCount > 0
      ? await tx.update(schema.assignments)
          .set({ status: 'UNCOLLECTED', updatedAt: stamp, completedAt: stamp })
          .where(and(expiredWhere, eq(schema.assignments.status, 'ACTIVE')))
          .returning({ id: schema.assignments.id })
      : [];
    return { closedCurrent: closedCurrent.length, closedExpired: closedExpired.length };
  });
  const updatedCurrentCount = result.closedCurrent;
  const updatedExpiredCount = result.closedExpired;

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
