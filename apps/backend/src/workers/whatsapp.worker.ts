import { Worker, Job } from 'bullmq';
import { config } from '../config/env';
import { redisConnection } from '../config/redis';
import { gatewayRequestId, prepareGatewayNotification, sendWhatsAppNotificationSync } from '../services/whatsapp';
import { db } from '../config/database';
import * as schema from '../database/schema';
import { logger } from '../config/logger';
import { eq, sql } from 'drizzle-orm';

/**
 * Worker to process WhatsApp notifications
 */
export const whatsappWorker = new Worker(
  'whatsapp-notifications',
  async (job: Job) => {
    // Antrean lama mungkin masih berisi pesan staf; jangan kirim via WhatsApp.
    if (job.name === 'send-text') {
      logger.info({ jobId: job.id }, 'Legacy staff WhatsApp job skipped');
      return { status: 'SKIPPED', reason: 'staff_push_only' };
    }

    const { phone, ownerName, nominal, officerName, ...options } = job.data;

    if (config.WA_GATEWAY_QUEUE_URL || config.WA_GATEWAY_QUEUE_TOKEN) {
      if (!config.WA_GATEWAY_QUEUE_URL || !config.WA_GATEWAY_QUEUE_TOKEN || !options.branchId || !job.id) {
        throw new Error('Gateway queue configuration or branch ID missing');
      }
      // A stable UUID and body make BullMQ retries safe if the response is lost.
      const requestId = gatewayRequestId(job.id);
      const payload = await prepareGatewayNotification(job.id, job.timestamp, { phone, ownerName, nominal, officerName, ...options });
      // GW-03: deadline sudah lewat bukan kegagalan untuk diulang BullMQ.
      // prepareGatewayNotification menandai barisnya expired/FAILED;
      // selesaikan job tanpa mengirim dan tanpa retry.
      if (payload.expires_at <= Date.now()) return { status: 'EXPIRED', request_id: requestId };
      const endpoint = new URL(`/v1/branches/${encodeURIComponent(options.branchId)}/jobs`, config.WA_GATEWAY_QUEUE_URL);
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.WA_GATEWAY_QUEUE_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      if (response.status !== 202) throw new Error(`Gateway queue rejected request (HTTP ${response.status})`);
      // Accepted by the gateway is not proof of delivery.
      return { status: 'QUEUED', request_id: requestId };
    }
    
    // GW-11: jalur provider langsung tidak dapat memeriksa status berhenti
    // gateway maupun mencatat receipt gateway. Di luar development/test,
    // ketiadaan konfigurasi gateway adalah kegagalan jelas — bukan alasan
    // untuk melewati deadline dan protokol berhenti.
    if (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') {
      throw new Error('Gateway WhatsApp belum dikonfigurasi; pengiriman provider langsung dinonaktifkan');
    }

    logger.info({ jobId: job.id }, 'Processing WhatsApp job');

    return sendWhatsAppNotificationSync(
        phone, 
        ownerName, 
        BigInt(nominal), 
        officerName, 
        options
    );
  },
  {
    connection: redisConnection,
    limiter: {
      max: 2,
      duration: 1000,
    },
    concurrency: 1,
  }
);

whatsappWorker.on('completed', (job) => {
  logger.info({ jobId: job.id }, 'WhatsApp job completed');
});

whatsappWorker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, errMsg: err.message }, 'WhatsApp job failed');
  if (job) {
    void handleJobFailure(job, err);
  }
});

/**
 * Catat kegagalan job ke tabel notifications — HANYA pada attempt terakhir
 * (attemptsMade >= opts.attempts). Retry BullMQ memicu event 'failed' berulang,
 * tapi baris FAILED hanya boleh muncul 1x per job (P2-C3).
 */
export async function handleJobFailure(job: Job, err?: Error): Promise<void> {
  if (job.attemptsMade >= (job.opts.attempts || 1)) {
    if (job.name !== 'send-text' && job.id && (config.WA_GATEWAY_QUEUE_URL || config.WA_GATEWAY_QUEUE_TOKEN)) {
      const id = gatewayRequestId(job.id);
      const rows = await db.update(schema.notifications).set({ gatewayDeliveryStatus: sql`case when ${schema.notifications.gatewayDeliveryStatus} in ('submitted', 'server', 'delivered', 'read', 'rejected', 'expired', 'cancelled', 'blocked') then ${schema.notifications.gatewayDeliveryStatus} else 'unknown' end`, errorMessage: 'Hasil penyerahan ke gateway belum diketahui', updatedAt: new Date() }).where(eq(schema.notifications.gatewayRequestId, id)).returning({ id: schema.notifications.id }).catch(() => []);
      if (rows.length) return;
    }
    // C1-T11: job teks staf — catat ringkas dari body (tanpa nominal koleksi).
    if (job.name === 'send-text') {
      const { phone, body } = job.data as { phone: string; body: string };
      await db.insert(schema.notifications).values({
        collectionId: null,
        recipientPhone: phone,
        recipientName: null,
        messageTemplate: 'staff_notice',
        messageContent: typeof body === 'string' ? body.slice(0, 500) : 'staff text',
        status: 'FAILED',
        errorMessage: err?.message || 'Provider rejected or could not deliver the message',
      }).catch(() => {});
      return;
    }
    const { phone, ownerName, nominal, collectionId } = job.data;
    const formattedPhone = phone;
    const formattedAmount = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(BigInt(nominal));
    const messageContent = `Notifikasi gagal: ${formattedAmount}`;

    await db.insert(schema.notifications).values({
      collectionId: collectionId ?? null,
      recipientPhone: formattedPhone,
      recipientName: ownerName,
      messageTemplate: 'collection_receipt',
      messageContent,
      status: 'FAILED',
      errorMessage: err?.message || 'Provider rejected or could not deliver the message',
    }).catch(() => {});
  }
}

logger.info('WhatsApp Worker initialized and ready');

export default whatsappWorker;
