// WhatsApp Notification Service
// Satu-satunya jalur pengiriman: gateway Baileys self-hosted melalui antrean
// BullMQ dan konfigurasi WA_GATEWAY_QUEUE_URL/WA_GATEWAY_QUEUE_TOKEN.
// Semua pesan dicatat ke tabel Notification.

import { db } from '../config/database';
import * as schema from '../database/schema';
import { config } from '../config/env';
import { addWhatsAppJob, whatsappQueue } from './queues';
import { logger } from '../config/logger';
import { normalizePhoneTo62 } from '../utils/phone';
import { createHash } from 'node:crypto';
import { and, eq, isNull, or } from 'drizzle-orm';

/**
 * Construct Indonesian thank-you message for can collection
 */
export function buildCollectionMessage(
  ownerName: string,
  nominal: number | bigint,
  officerName: string,
  collectedAt?: string,
  isResubmit: boolean = false,
  branchName?: string
): string {
  const dateStr = new Date(collectedAt || Date.now()).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const formattedAmount = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(BigInt(nominal));

  const branchDisplay = branchName ? `Ranting ${branchName}` : '';
  let message = `_*Assalamualaikum warahmatullahi wabarakatuh*_, Bapak/Ibu *${ownerName}*.

Kami dari Lazisnu ${branchDisplay}`.trim() + ` telah menjemput kotak infaq/sodaqoh Bapak/Ibu.
Nominal yang diterima: *${formattedAmount}*
Tanggal: _${dateStr}_

Semoga  setiap rupiah yang disedekahkan menjadi amal jariyah, membawa keberkahan, serta diganti dengan rezeki yang berlipat ganda oleh Allah SWT. _Jazakumullahu khairan._`;

  if (isResubmit) {
    message += '\n\n_*Catatan:* Pesan ini menggantikan pesan sebelumnya sebagai data yang berlaku._';
  }

  // GW-09: petunjuk berhenti wajib ada pada setiap ucapan/koreksi.
  message += '\n\nUntuk berhenti menerima pesan dari ranting ini, balas BERHENTI.';

  return message;
}

export function gatewayRequestId(jobId: string): string {
  const bytes = createHash('sha256').update(`collection-notification:${jobId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function prepareGatewayNotification(jobId: string, timestamp: number, data: { phone: string; ownerName: string; nominal: string | number | bigint; officerName: string; branchId?: string; collectionId?: string; collectedAt?: string; correctedAt?: string; isResubmit?: boolean; branchName?: string }) {
  if (!data.branchId) throw new Error('Gateway notification branch missing');
  const requestId = gatewayRequestId(jobId);
  // GW-03/GW-05: batas ucapan normal dihitung dari waktu penjemputan di HP
  // (collectedAt), bukan dari waktu job dibuat — termasuk sinkronisasi
  // offline yang terlambat. Pesan koreksi/resubmit memakai waktu koreksi
  // dicatat di HP (correctedAt) — bukan waktu sinkronisasi — dengan
  // fallback timestamp job untuk data lama yang belum membawanya.
  // `timestamp` adalah waktu pembuatan job BullMQ dan tidak berubah pada
  // retry, jadi payload — termasuk expires_at — stabil antar-percobaan.
  const collectedMs = data.collectedAt ? Date.parse(data.collectedAt) : NaN;
  const correctedMs = data.correctedAt ? Date.parse(data.correctedAt) : NaN;
  const eventMs = Number.isFinite(collectedMs) ? collectedMs : timestamp;
  const resubmitBaseMs = Number.isFinite(correctedMs) ? correctedMs : timestamp;
  const expiresAt = (data.isResubmit ? resubmitBaseMs : eventMs) + 86_400_000;
  const now = Date.now();
  const alreadyExpired = expiresAt <= now;
  const payload = { request_id: requestId, phone: normalizePhoneTo62(data.phone), text: buildCollectionMessage(data.ownerName, BigInt(data.nominal), data.officerName, data.collectedAt || new Date(timestamp).toISOString(), data.isResubmit, data.branchName), kind: 'text', expires_at: expiresAt };
  const payloadHash = createHash('sha256').update(JSON.stringify([data.branchId, payload])).digest('hex');
  await db.insert(schema.notifications).values({ collectionId: data.collectionId ?? null, recipientPhone: payload.phone, recipientName: data.ownerName, messageTemplate: 'collection_receipt', messageContent: payload.text, status: alreadyExpired ? 'FAILED' : 'PENDING', gatewayRequestId: requestId, gatewayBranchId: data.branchId, gatewayPayloadHash: payloadHash, gatewayDeliveryStatus: alreadyExpired ? 'expired' : 'waiting', gatewayTerminalStatus: alreadyExpired ? 'expired' : null, gatewayCheckedAt: alreadyExpired ? new Date(now) : null }).onConflictDoNothing({ target: schema.notifications.gatewayRequestId });
  const existing = await db.query.notifications.findFirst({ where: eq(schema.notifications.gatewayRequestId, requestId), columns: { gatewayPayloadHash: true, gatewayDeliveryStatus: true } });
  if (existing?.gatewayPayloadHash !== payloadHash) throw new Error('Gateway request identity conflicts with existing notification');
  // Baris yang dibuat sebelum deadline (atau oleh versi lama) ditandai
  // kedaluwarsa saat persiapan ulang melewati batas — kecuali gateway
  // sudah memberi bukti lebih kuat dari 'waiting'.
  if (alreadyExpired && (!existing.gatewayDeliveryStatus || existing.gatewayDeliveryStatus === 'waiting')) {
    await db.update(schema.notifications)
      .set({ status: 'FAILED', gatewayDeliveryStatus: 'expired', gatewayTerminalStatus: 'expired', gatewayCheckedAt: new Date(now) })
      // Status dapat berubah setelah findFirst. Jangan menimpa bukti gateway
      // yang masuk bersamaan saat worker memeriksa kedaluwarsa.
      .where(and(
        eq(schema.notifications.gatewayRequestId, requestId),
        or(isNull(schema.notifications.gatewayDeliveryStatus), eq(schema.notifications.gatewayDeliveryStatus, 'waiting')),
      ));
  }
  return payload;
}

/**
 * Public function to queue a WhatsApp notification (Asynchronous)
 */
export async function sendWhatsAppNotification(
  phone: string,
  ownerName: string,
  nominal: number | bigint,
  officerName: string,
  options?: {
    collectionId?: string;
    collectedAt?: string;
    correctedAt?: string;
    isResubmit?: boolean;
    branchName?: string;
    branchId?: string;
  }
): Promise<any> {
  if (!config.WA_GATEWAY_QUEUE_URL || !config.WA_GATEWAY_QUEUE_TOKEN) {
    throw new Error('Gateway WhatsApp belum dikonfigurasi');
  }
  const data = {
    phone,
    ownerName,
    nominal,
    officerName,
    ...options
  };
  const job = await addWhatsAppJob(data);
  if (!job.id) throw new Error('Gateway notification job ID missing');
  // A duplicate BullMQ add may return a new Job object for an existing job.
  // Use the persisted timestamp and payload, not the duplicate caller's copy.
  const persisted = await whatsappQueue.getJob(job.id);
  if (persisted) await prepareGatewayNotification(job.id, persisted.timestamp, persisted.data);
  else {
    // The worker can finish and remove a job before this lookup.
    const existing = await db.query.notifications.findFirst({ where: eq(schema.notifications.gatewayRequestId, gatewayRequestId(job.id)), columns: { id: true } });
    if (!existing) throw new Error('Gateway notification state unavailable');
  }
  return job;
}

/**
 * Send bulk WhatsApp notifications with rate limiting (1 per second)
 */
export function getWhatsAppQueue() {
  const { whatsappQueue } = require('./queues');
  return whatsappQueue;
}

export async function sendBulkNotifications(
  messages: Array<{
    phone: string;
    ownerName: string;
    nominal: number | bigint;
    officerName: string;
    collectionId?: string;
    collectedAt?: string;
  }>
): Promise<{ enqueued: number }> {
  let enqueued = 0;

  for (const msg of messages) {
    try {
      await sendWhatsAppNotification(
        msg.phone,
        msg.ownerName,
        msg.nominal,
        msg.officerName,
        { collectionId: msg.collectionId, collectedAt: msg.collectedAt }
      );
      enqueued++;
    } catch (err) {
      logger.error({ err }, 'Failed to enqueue bulk message');
    }
  }

  return { enqueued };
}

export default {
  sendWhatsAppNotification,
  sendBulkNotifications,
};

export function buildOtpMessage(otp: string): string {
  return `Kode OTP Lazisnu Anda: *${otp}*\n\nKode berlaku 5 menit. JANGAN berikan kode ini kepada siapa pun, termasuk pihak Lazisnu.`;
}
