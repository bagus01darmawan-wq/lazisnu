import { and, asc, eq, sql } from 'drizzle-orm';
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
 *   termasuk hasil koreksi (sequence > 1, GW-05) — nominal lama yang sudah
 *   digantikan tidak pernah dikirim ulang;
 * - nominal > 0 (penjemputan awal Rp0 tidak memicu WA; koreksi Rp0 juga
 *   sengaja tidak memicu WA sesuai keputusan pemilik pada GW-05);
 * - deadline pesan masih di masa depan: `collectedAt + 24 jam` untuk
 *   urutan pertama (GW-03), `correctedAt + 24 jam` untuk hasil koreksi
 *   (GW-05, fallback submittedAt untuk baris lama), sehingga riwayat lama
 *   tidak pernah terkirim ulang;
 * - belum ada baris notifikasi `collection_receipt` untuk penjemputan itu.
 * - GW-06: tujuan dibaca dari snapshot penerima pada baris penjemputan,
 *   bukan profil kaleng terkini — nomor kosong saat penjemputan tetap
 *   dilewati walau profilnya kemudian diperbaiki, dan perubahan profil
 *   sesudah penjemputan tidak mengalihkan pemulihan ke nomor baru.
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
  correctedAt: Date | null;
  submittedAt: Date | null;
  recipientPhoneSnapshot: string | null;
  recipientNameSnapshot: string | null;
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

/** Penerima efektif: snapshot baris penjemputan; profil terkini hanya
 * fallback untuk baris lama sebelum kolom snapshot terisi (null). */
export function effectiveRecipient(row: CandidateRow): { phone: string; name: string } {
  return {
    phone: row.recipientPhoneSnapshot ?? row.ownerWhatsapp ?? '',
    name: row.recipientNameSnapshot ?? row.ownerName ?? '',
  };
}

/** Pemeriksaan kedua di memori di luar filter SQL — pertahanan berlapis. */
export function isEligibleCandidate(row: CandidateRow, now: Date): boolean {
  if (row.submitSequence < 1) return false;
  if (!(Number(row.nominal) > 0)) return false;
  const deadlineBase = row.submitSequence > 1
    ? (row.correctedAt ?? row.submittedAt ?? row.collectedAt)
    : row.collectedAt;
  if (deadlineBase.getTime() + 86_400_000 <= now.getTime()) return false;
  return isValidReconcilerPhone(effectiveRecipient(row).phone);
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
      correctedAt: schema.collections.correctedAt,
      submittedAt: schema.collections.submittedAt,
      recipientPhoneSnapshot: schema.collections.recipientPhoneSnapshot,
      recipientNameSnapshot: schema.collections.recipientNameSnapshot,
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
      eq(schema.collections.syncStatus, 'COMPLETED'),
      sql`${schema.collections.nominal} > 0`,
      // Deadline pesan di masa depan: collectedAt+24 jam untuk urutan
      // pertama; correctedAt (fallback submittedAt) + 24 jam untuk koreksi.
      // Parameter tanggal untuk fragmen SQL mentah harus string ISO:
      // driver postgres.js menolak objek Date untuk parameter bertipe
      // tak-diketahui pada ekspresi coalesce/case ini.
      sql`coalesce(case when ${schema.collections.submitSequence} > 1 then ${schema.collections.correctedAt} else ${schema.collections.collectedAt} end, ${schema.collections.submittedAt}, ${schema.collections.collectedAt}) > ${deadlineCutoff.toISOString()}`,
      NO_NOTIFICATION_SQL,
    ))
    .orderBy(asc(schema.collections.collectedAt))
    .limit(limit);

  const result: ReconcileWhatsappResult = {
    candidates: 0,
    enqueued: 0,
    failed: 0,
    skippedInvalidPhone: 0,
    // Dipertahankan untuk kompatibilitas respons endpoint; sejak GW-05
    // kandidat koreksi ikut dipulihkan, tidak lagi ditunda.
    deferredCorrections: 0,
    dryRun,
  };

  for (const row of candidateRows as CandidateRow[]) {
    const recipient = effectiveRecipient(row);
    if (!isValidReconcilerPhone(recipient.phone)) {
      result.skippedInvalidPhone += 1;
      continue;
    }
    if (!isEligibleCandidate(row, now)) continue;
    result.candidates += 1;
    if (dryRun) continue;
    try {
      await sendNotification(recipient.phone, recipient.name, BigInt(row.nominal), row.officerName || 'Petugas Lazisnu', {
        collectionId: row.collectionId,
        collectedAt: row.collectedAt.toISOString(),
        correctedAt: row.submitSequence > 1 ? (row.correctedAt ?? row.submittedAt)?.toISOString() : undefined,
        isResubmit: row.submitSequence > 1,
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
