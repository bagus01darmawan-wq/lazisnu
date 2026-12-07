import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { db } from '../config/database';
import * as schema from '../database/schema';
import { logger } from '../config/logger';
import { getLatestCollectionCondition } from './collectionSubmission';
import { normalizePhoneTo62 } from '../utils/phone';
import { sendWhatsAppNotification } from './whatsapp';

/**
 * GW-04: rekonsiliasi ucapan pemilik yang tugasnya gagal dibuat.
 *
 * Keputusan produk (Rencana Aplikasi §B): transaksi donasi yang sudah
 * tersimpan adalah sumber kebenaran; proses terpisah ini mencari transaksi
 * yang memenuhi syarat tetapi belum memiliki baris notifikasi, lalu membuat
 * tugasnya lewat jalur pengiriman yang sama. Outbox transaksional bukan
 * pendekatan yang dipilih.
 *
 * Kandidat dibatasi ketat agar pemindai tidak menghidupkan pesan lama:
 * - hanya urutan penjemputan terbaru per assignment+kaleng (getLatest…),
 *   dan hanya urutan pertama — kandidat hasil koreksi (sequence > 1)
 *   ditunda ke GW-05;
 * - nominal > 0 (penjemputan awal Rp0 memang tidak memicu WA);
 * - deadline ucapan `collectedAt + 24 jam` masih di masa depan (GW-03),
 *   sehingga riwayat lama tidak pernah terkirim ulang;
 * - belum ada baris notifikasi `collection_receipt` untuk penjemputan itu.
 *
 * Pembuatan tugas memakai ID deterministik yang sudah ada
 * (jobId `collection-{collectionId}` dan gatewayRequestId turunannya),
 * jadi pemanggilan ulang atau proses bersamaan tidak membuat tugas kedua.
 */

export interface ReconcileWhatsappOptions {
  now?: Date;
  limit?: number;
  dryRun?: boolean;
  sendNotification?: typeof sendWhatsAppNotification;
}

export interface ReconcileWhatsappResult {
  candidates: number;
  enqueued: number;
  failed: number;
  skippedInvalidPhone: number;
  deferredCorrections: number;
  dryRun: boolean;
}

interface CandidateRow {
  collectionId: string;
  collectedAt: Date;
  nominal: bigint | number | string;
  ownerWhatsapp: string | null;
  ownerName: string | null;
  branchId: string | null;
  branchName: string | null;
  officerName: string | null;
  submitSequence: number;
}

/** Nomor dinormalisasi 62… yang lolos pemeriksaan format gateway (`send-text`). */
export function isValidReconcilerPhone(phone: string | null | undefined): boolean {
  if (!phone) return false;
  return /^[1-9]\d{7,14}$/.test(normalizePhoneTo62(phone));
}

/** Pemeriksaan kedua di memori di luar filter SQL — pertahanan berlapis. */
export function isEligibleCandidate(row: CandidateRow, now: Date): boolean {
  if (row.submitSequence !== 1) return false;
  if (!(Number(row.nominal) > 0)) return false;
  if (row.collectedAt.getTime() + 86_400_000 <= now.getTime()) return false;
  return isValidReconcilerPhone(row.ownerWhatsapp);
}

const NO_NOTIFICATION_SQL = sql`not exists (
  select 1 from ${schema.notifications} n
  where n.collection_id = ${schema.collections.id}
    and n.message_template = 'collection_receipt'
)`;

export async function reconcileMissingWhatsappNotifications(
  options: ReconcileWhatsappOptions = {},
): Promise<ReconcileWhatsappResult> {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun ?? false;
  const limit = Math.min(500, Math.max(1, Math.floor(options.limit ?? 100)));
  const sendNotification = options.sendNotification ?? sendWhatsAppNotification;
  const deadlineCutoff = new Date(now.getTime() - 86_400_000);

  const candidateRows = await db
    .select({
      collectionId: schema.collections.id,
      collectedAt: schema.collections.collectedAt,
      nominal: schema.collections.nominal,
      ownerWhatsapp: schema.cans.ownerWhatsapp,
      ownerName: schema.cans.ownerName,
      branchId: schema.cans.branchId,
      branchName: schema.branches.name,
      officerName: schema.officers.fullName,
      submitSequence: schema.collections.submitSequence,
    })
    .from(schema.collections)
    .innerJoin(schema.cans, eq(schema.collections.canId, schema.cans.id))
    .innerJoin(schema.officers, eq(schema.collections.officerId, schema.officers.id))
    .leftJoin(schema.branches, eq(schema.cans.branchId, schema.branches.id))
    .where(and(
      getLatestCollectionCondition(),
      eq(schema.collections.submitSequence, 1),
      eq(schema.collections.syncStatus, 'COMPLETED'),
      sql`${schema.collections.nominal} > 0`,
      gt(schema.collections.collectedAt, deadlineCutoff),
      NO_NOTIFICATION_SQL,
    ))
    .orderBy(asc(schema.collections.collectedAt))
    .limit(limit);

  // Kandidat hasil koreksi yang belum memiliki notifikasi: hanya dihitung
  // dan dilaporkan pada tahap ini; pengirimannya menunggu kontrak
  // `corrected_at` pada GW-05.
  const deferredRows = await db.query.collections.findMany({
    where: and(
      getLatestCollectionCondition(),
      sql`${schema.collections.submitSequence} > 1`,
      eq(schema.collections.syncStatus, 'COMPLETED'),
      sql`${schema.collections.nominal} > 0`,
      gt(schema.collections.collectedAt, deadlineCutoff),
      NO_NOTIFICATION_SQL,
    ),
    columns: { id: true },
  });

  const result: ReconcileWhatsappResult = {
    candidates: 0,
    enqueued: 0,
    failed: 0,
    skippedInvalidPhone: 0,
    deferredCorrections: deferredRows.length,
    dryRun,
  };

  for (const row of candidateRows as CandidateRow[]) {
    if (!isValidReconcilerPhone(row.ownerWhatsapp)) {
      result.skippedInvalidPhone += 1;
      continue;
    }
    if (!isEligibleCandidate(row, now)) continue;
    result.candidates += 1;
    if (dryRun) continue;
    try {
      await sendNotification(row.ownerWhatsapp!, row.ownerName ?? '', BigInt(row.nominal), row.officerName || 'Petugas Lazisnu', {
        collectionId: row.collectionId,
        collectedAt: row.collectedAt.toISOString(),
        branchId: row.branchId ?? undefined,
        branchName: row.branchName ?? undefined,
      });
      result.enqueued += 1;
    } catch (err) {
      result.failed += 1;
      logger.warn({ err, collectionId: row.collectionId }, 'Rekonsiliasi: pembuatan tugas WA gagal, akan dicoba pada pemindaian berikut');
    }
  }

  return result;
}
