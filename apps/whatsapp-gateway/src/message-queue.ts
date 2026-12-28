import { randomUUID } from 'node:crypto';
import { generateMessageID } from '@whiskeysockets/baileys';
import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';
import type { ArchivedJobHistory, GatewayHistoryAttempt, GatewayHistoryHandoffItem, QueueAttempt, QueueJob, RecipientStopState, ReplyPurpose, TerminalQueueStatus } from './queue-types.js';
import { applyArchiveDeliveryReceipt, applyDeliveryReceipt, jobReceipt } from './delivery-receipts.js';
import { writeReceiptDiagnostic } from './receipt-trace.js';
import { chooseSender } from './sender-selection.js';
import { reserveBranch, validTextRequest } from './send-text.js';
import { QUEUE_MAX_ARCHIVES } from './session-store.js';

type Store = Awaited<ReturnType<typeof openSessionStore>>;
type Manager = ReturnType<typeof createConnectionManager>;
type Submission = { request_id: string; phone: string; text: string; kind: 'otp' | 'text'; expires_at: number };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const terminal = (job: QueueJob) => ['submitted', 'unknown', 'expired', 'cancelled'].includes(job.status);
// GW-07: retensi job terminal dihitung dari expires_at job itu sendiri.
// Job teks dipertahankan 60 hari sesudah kedaluwarsa; payload OTP hanya
// 5 detik sesudah kedaluwarsa karena memuat kode rahasia.
export const TEXT_QUEUE_RETENTION_MS = 60 * 24 * 60 * 60_000;
export const OTP_QUEUE_RETENTION_MS = 5_000;
export const QUEUE_CAPACITY_WARNING_JOBS = 7_000;
const PRUNE_BATCH_SIZE = 100;
// Penyimpanan backend memakai transaksi terpisah per job. Batch kecil
// mengurangi risiko timeout ketika basis data jauh/lambat.
const HANDOFF_BATCH_SIZE = 10;
const HANDOFF_RETRY_BACKOFF_MS = 5_000;
const HANDOFF_MAX_BYTES = 3 * 1024 * 1024;

/** Batas fallback hanya jika backend tidak mengenali job; bukan 90 hari tetap. */
export function archiveRetentionDeadline(created: number): number {
  const date = new Date(created);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid archive date');
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 3;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay),
    date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds());
}

function archiveExpired(entry: ArchivedJobHistory, now: number): boolean {
  return (entry.retainUntil ?? archiveRetentionDeadline(entry.created)) <= now;
}

export function isPrunableQueueJob(job: QueueJob, now = Date.now()): boolean {
  if (!terminal(job)) return false;
  const retentionMs = job.kind === 'otp' ? OTP_QUEUE_RETENTION_MS : TEXT_QUEUE_RETENTION_MS;
  return job.expires + retentionMs <= now;
}

// GW-09: teks balasan protokol berhenti. Wording butir 5/7 PRD dipakai apa adanya.
export const STOP_REPLY_TEXT: Record<ReplyPurpose, string> = {
  'verify-stop': 'Anda meminta berhenti menerima notifikasi dari ranting ini. Ketik SETUJU untuk melanjutkan, atau abaikan pesan ini bila tidak jadi berhenti.',
  'stop-hint': 'Notifikasi dari ranting ini sudah berhenti. Untuk menerima kembali, ketik AKTIFKAN.',
  'already-stopped': 'Notifikasi dari ranting ini sudah berhenti. Untuk menerima kembali, ketik AKTIFKAN.',
  'already-active': 'Notifikasi dari ranting ini sudah aktif.',
  activated: 'Notifikasi dari ranting ini sudah aktif kembali.',
  'stop-guidance': 'Tidak ada permintaan berhenti yang menunggu konfirmasi. Jika ingin berhenti menerima notifikasi, ketik BERHENTI.',
};

export function normalizePhoneDigits(raw: string): string | undefined {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return undefined;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits.startsWith('62') ? digits : `62${digits}`;
  return /^\d{7,15}$/.test(normalized) ? normalized : undefined;
}

export function normalizeRecipientPhone(remoteJid?: string): string | undefined {
  const match = remoteJid ? /^(\d+)@s\.whatsapp\.net$/.exec(remoteJid.trim()) : null;
  return match ? normalizePhoneDigits(match[1]) : undefined;
}

export function stopCommandOf(text?: string): 'BERHENTI' | 'SETUJU' | 'AKTIFKAN' | 'OTHER' {
  const value = text?.trim().toUpperCase();
  return value === 'BERHENTI' || value === 'SETUJU' || value === 'AKTIFKAN' ? value : 'OTHER';
}

export function replyPurposeMatches(record: { stopped: boolean; pending: boolean } | undefined, purpose?: ReplyPurpose): boolean {
  if (!purpose) return true;
  const stopped = record?.stopped === true;
  const pending = record?.pending === true;
  switch (purpose) {
    case 'verify-stop': return pending && !stopped;
    case 'stop-hint': case 'already-stopped': return stopped;
    case 'already-active': case 'activated': return !stopped && !pending;
    case 'stop-guidance': return !stopped && !pending;
  }
}

function voidPendingOnSentEvidence(stops: RecipientStopState, branch: string, phone: string): void {
  const record = stops[branch]?.[phone];
  if (record?.pending) record.pending = false;
}

function enqueueStopReply(jobs: QueueJob[], branch: string, phone: string, purpose: ReplyPurpose, now: number): QueueJob {
  const job: QueueJob = {
    id: randomUUID(), branch, phone, text: STOP_REPLY_TEXT[purpose], kind: 'service', replyPurpose: purpose,
    created: now, expires: now + 86_400_000, status: 'queued', nextAt: 0,
    activeSession: null, activeCount: 0, visited: [], eventSignature: '', eventSeen: false, attempts: [],
  };
  jobs.push(job);
  return job;
}

/** Job layak hapus, paling tua lebih dulu; batas batch menjaga penghapusan bertahap. */
export function selectPrunableQueueJobs(jobs: QueueJob[], now = Date.now(), limit = PRUNE_BATCH_SIZE): QueueJob[] {
  const priority = (job: QueueJob) => job.kind === 'otp' ? 0 : job.kind === 'service' ? 1 : job.redacted ? 3 : 2;
  return jobs
    .filter((job) => isPrunableQueueJob(job, now))
    .sort((a, b) => priority(a) - priority(b) || a.expires - b.expires || a.created - b.created || a.id.localeCompare(b.id))
    .slice(0, Math.max(0, limit));
}

/** Semua OTP yang melewati lima detik dibersihkan pada tick ini, tidak dibatasi batch teks. */
export function selectPruneBatch(jobs: QueueJob[], now: number): QueueJob[] {
  const otp = jobs.filter((job) => job.kind === 'otp' && isPrunableQueueJob(job, now));
  const others = selectPrunableQueueJobs(jobs.filter((job) => job.kind !== 'otp'), now);
  return [...otp, ...others];
}
const visible = (job: Pick<QueueJob, 'id' | 'kind' | 'status' | 'created' | 'expires' | 'attempts'> & Partial<Pick<QueueJob, 'phone' | 'nextAt' | 'eventSeen'>>) => ({
  id: job.id,
  kind: job.kind,
  status: job.status,
  created: job.created,
  expires: job.expires,
  recipient_masked: job.phone ? `••••${job.phone.slice(-4)}` : '••••',
  receipt: jobReceipt(job),
  receipt_tracking: job.attempts.some((item) => !!item.messageId),
  next_at: job.nextAt ?? 0,
  event_seen: job.eventSeen ?? false,
  unknown: job.attempts.some((attempt) => attempt.result === 'unknown'),
  attempts: job.attempts.map(({ id, started, finished, result, late, lateAt, receipt, receiptAt }) => ({ id, started, ...(finished ? { finished } : {}), result, ...(late ? { late, late_at: lateAt } : {}), ...(receipt ? { receipt, receipt_at: receiptAt } : {}) })),
});

function toArchivedHistory(job: QueueJob, now: number): ArchivedJobHistory {
  return {
    id: job.id,
    branch: job.branch,
    kind: 'text',
    status: job.status as TerminalQueueStatus,
    created: job.created,
    expires: job.expires,
    attempts: structuredClone(job.attempts),
    archivedAt: now,
    version: 1,
  };
}

function toHandoffAttempt(attempt: QueueAttempt): GatewayHistoryAttempt {
  return {
    id: attempt.id,
    started: attempt.started,
    result: attempt.result,
    ...(attempt.finished !== undefined ? { finished: attempt.finished } : {}),
    ...(attempt.late ? { late: attempt.late } : {}),
    ...(attempt.lateAt !== undefined ? { late_at: attempt.lateAt } : {}),
    ...(attempt.receipt ? { receipt: attempt.receipt } : {}),
    ...(attempt.receiptAt !== undefined ? { receipt_at: attempt.receiptAt } : {}),
  };
}

function toHandoffItem(entry: ArchivedJobHistory): GatewayHistoryHandoffItem {
  return {
    id: entry.id,
    branch_id: entry.branch,
    status: entry.status,
    receipt: jobReceipt(entry),
    unknown: entry.attempts.some((attempt) => attempt.result === 'unknown'),
    attempts: entry.attempts.map(toHandoffAttempt),
    version: entry.version,
  };
}
function issue(code: string) { const error = new Error('Queue operation failed') as NodeJS.ErrnoException; error.code = code; return error; }
function relevantChange(before: string, after: string) {
  const parse = (value: string) => value.split('|').map((part) => { const index = part.lastIndexOf(':'); return [part.slice(0, index), part.slice(index + 1)]; });
  const previous = parse(before); const current = parse(after);
  return current.some(([id, status], index) => id !== previous[index]?.[0] || (status === 'connected' && previous[index]?.[1] !== 'connected'));
}

export function createMessageQueue(store: Store, manager: Manager, directory: BranchDirectory) {
  const busy = new Set<string>(); const operations = new Set<Promise<void>>(); let stopped = false; let started = false; let timer: ReturnType<typeof setInterval> | undefined; let ticking = false; let capacityWarningSent = false; let archiveWarningSent = false; let handoffRetryAfter = 0; let handoffCursor = 0; let handoffOperation: Promise<void> | undefined;
  const receiptOperations = new Set<Promise<void>>();
  const unsubscribeObservation = manager.onReceiptObservation((sessionId, messageId, kind, traceId) => {
    if (stopped) {
      writeReceiptDiagnostic(`tahap=queue_stanza keputusan=buang alasan=queue_ditutup korelasi=${traceId ?? 'tidak_ada'}`);
      return;
    }
    const operation = Promise.all([
      store.getQueue(),
      store.getArchives ? store.getArchives() : Promise.resolve([] as ArchivedJobHistory[]),
    ]).then(([jobs, archives]) => {
      const hasMatch = (list: Array<Pick<QueueJob, 'attempts'>>) =>
        list.some((job) => job.attempts.some((attempt) => attempt.session === sessionId && attempt.messageId === messageId));
      const matched = !!messageId && (hasMatch(jobs) || hasMatch(archives));
      writeReceiptDiagnostic(`tahap=queue_stanza jenis=${kind} id=${messageId ? 'ada' : 'tidak'} cocok=${matched ? 'ya' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'}`);
    }).catch(() => { writeReceiptDiagnostic(`tahap=queue_stanza keputusan=gagal_baca_antrean korelasi=${traceId ?? 'tidak_ada'}`); }).finally(() => { receiptOperations.delete(operation); });
    receiptOperations.add(operation);
  });
  const unsubscribe = manager.onReceipt((sessionId, messageId, receipt, traceId) => {
    if (stopped) {
      writeReceiptDiagnostic(`tahap=queue_status keputusan=buang alasan=queue_ditutup korelasi=${traceId ?? 'tidak_ada'}`);
      return;
    }
    const operation = store.mutateQueue((jobs, stops, archives = []) => {
      const matched = applyDeliveryReceipt(jobs, sessionId, messageId, receipt, Date.now());
      if (matched) {
        // GW-09/FR-07A(7): bukti terkirim yang diproses saat permintaan berhenti
        // menunggu membuat permintaan itu hangus.
        if (receipt !== 'rejected') {
          const job = jobs.find((entry) => entry.attempts.some((attempt) => attempt.session === sessionId && attempt.messageId === messageId));
          if (job?.kind === 'text' && job.phone) voidPendingOnSentEvidence(stops, job.branch, job.phone);
        }
        return true;
      }
      return applyArchiveDeliveryReceipt(archives, sessionId, messageId, receipt, Date.now());
    }).then((matched) => {
      writeReceiptDiagnostic(`tahap=queue_status status=${receipt} cocok=${matched ? 'ya' : 'tidak'} tersimpan=${matched ? 'ya' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'}`);
    }).catch(() => { writeReceiptDiagnostic(`tahap=queue_status keputusan=gagal_simpan status=${receipt} korelasi=${traceId ?? 'tidak_ada'}`); }).finally(() => { receiptOperations.delete(operation); });
    receiptOperations.add(operation);
  });
  async function signature(branch: string) {
    const { mapping } = await store.getBranchMappingVersion(branch);
    return `${mapping.primary ?? '-'}:${mapping.primary ? manager.status(mapping.primary) : '-'}|${mapping.backup ?? '-'}:${mapping.backup ? manager.status(mapping.backup) : '-'}`;
  }
  async function update(id: string, change: (job: QueueJob, stops: RecipientStopState) => void) {
    return store.mutateQueue((jobs, stops) => { const job = jobs.find((entry) => entry.id === id); if (job) change(job, stops); });
  }
  async function pruneOldJobs(now = Date.now(), snapshot?: QueueJob[]): Promise<number> {
    const knownJobs = snapshot ?? await store.getQueue();
    if (knownJobs.length >= QUEUE_CAPACITY_WARNING_JOBS) {
      if (!capacityWarningSent) {
        capacityWarningSent = true;
        try { globalThis.process.stderr.write(`Peringatan kapasitas antrean gateway: jumlah=${knownJobs.length} ambang=${QUEUE_CAPACITY_WARNING_JOBS} plafon=10000.\n`); } catch { /* diagnostik saja */ }
      }
    } else {
      capacityWarningSent = false;
    }
    if (!selectPrunableQueueJobs(knownJobs, now, 1).length) return 0;
    const warnArchiveFullEarly = (count: number) => {
      if (archiveWarningSent) return;
      archiveWarningSent = true;
      try { globalThis.process.stderr.write(`Peringatan kapasitas arsip riwayat gateway: tertahan=${count} plafon=${QUEUE_MAX_ARCHIVES}.\n`); } catch { /* diagnostik saja */ }
    };
    try {
      const hasPrunableOtp = knownJobs.some((job) => job.kind === 'otp' && isPrunableQueueJob(job, now));
      const nonOtpBatch = selectPrunableQueueJobs(knownJobs, now);
      const onlyBlockedRedactedText = !hasPrunableOtp && nonOtpBatch.length > 0 && nonOtpBatch.every((job) =>
        job.kind === 'text' && !job.direct && job.redacted);
      if (onlyBlockedRedactedText && store.getArchives) {
        const archives = await store.getArchives();
        if (archives.length >= QUEUE_MAX_ARCHIVES && !archives.some((entry) => archiveExpired(entry, now))) {
          warnArchiveFullEarly(archives.length);
          return 0;
        }
      }
    } catch { /* Jalur mutasi di bawah tetap menjadi pencoba terakhir. */ }
    const warnArchiveFull = (count: number) => {
      if (archiveWarningSent) return;
      archiveWarningSent = true;
      try { globalThis.process.stderr.write(`Peringatan kapasitas arsip riwayat gateway: tertahan=${count} plafon=${QUEUE_MAX_ARCHIVES}.\n`); } catch { /* diagnostik saja */ }
    };
    const pruneArchiveCandidate = (jobs: QueueJob[], archives: ArchivedJobHistory[]) => {
      const prunable = selectPruneBatch(jobs, now);
      if (!prunable.length) return 0;
      const removeIds = new Set<string>();
      const existingArchiveIds = new Set(archives.map((entry) => entry.id));
      let redacted = 0;
      const redact = (job: QueueJob) => {
        if (job.redacted) return;
        job.text = '';
        job.phone = '';
        job.redacted = true;
        redacted += 1;
      };
      for (const job of prunable) {
        if (job.kind !== 'text' || job.direct) {
          removeIds.add(job.id);
          continue;
        }
        if (existingArchiveIds.has(job.id)) {
          // Jangan hapus metadata job yang mungkin lebih baru dari arsip.
          redact(job);
          continue;
        }
        if (job.redacted && archiveRetentionDeadline(job.created) <= now) {
          removeIds.add(job.id);
          continue;
        }
        if (archives.length >= QUEUE_MAX_ARCHIVES) {
          const oldestExpiredIdx = archives
            .map((entry, idx) => ({ entry, idx }))
            .filter(({ entry }) => archiveExpired(entry, now))
            .sort((a, b) => a.entry.created - b.entry.created || a.entry.archivedAt - b.entry.archivedAt)[0]?.idx;
          if (oldestExpiredIdx !== undefined) {
            existingArchiveIds.delete(archives[oldestExpiredIdx].id);
            archives.splice(oldestExpiredIdx, 1);
          } else {
            warnArchiveFull(archives.length);
            // Batas teks 60 hari tetap berlaku walaupun arsip penuh. Simpan
            // metadata dalam job terminal tanpa nomor/teks sampai ada ruang.
            redact(job);
            continue;
          }
        }
        archives.push(toArchivedHistory(job, now));
        existingArchiveIds.add(job.id);
        removeIds.add(job.id);
      }
      if (!removeIds.size && !redacted) return 0;
      if (archives.length < QUEUE_MAX_ARCHIVES) archiveWarningSent = false;
      jobs.splice(0, jobs.length, ...jobs.filter((job) => !removeIds.has(job.id)));
      return removeIds.size + redacted;
    };
    try {
      return await store.mutateQueue((jobs, _stops, archives = []) => pruneArchiveCandidate(jobs, archives));
    } catch (error) {
      if ((error as Error)?.message !== 'Queue full') throw error;
      warnArchiveFull(QUEUE_MAX_ARCHIVES);
      // Redaksi dan pemangkasan OTP tetap dicoba meskipun file arsip penuh.
      return store.mutateQueue((jobs) => {
        const batch = selectPruneBatch(jobs, now);
        const directPrune = batch.filter((job) => job.kind !== 'text' || job.direct);
        const ids = new Set(directPrune.map((job) => job.id));
        let redacted = 0;
        for (const job of batch) {
          if (job.kind === 'text' && !job.direct && !job.redacted) {
            job.text = '';
            job.phone = '';
            job.redacted = true;
            redacted += 1;
          }
        }
        jobs.splice(0, jobs.length, ...jobs.filter((job) => !ids.has(job.id)));
        return ids.size + redacted;
      });
    }
  }

  async function runHistoryHandoff(force = false): Promise<void> {
    if (stopped) return;
    if (!store.getArchives) return;
    for (let batchIndex = 0; batchIndex < 20; batchIndex += 1) {
      if (stopped) return;
      let allArchives = await store.getArchives();
      if (!allArchives.length) return;
      const now = Date.now();
      if (allArchives.some((entry) => archiveExpired(entry, now))) {
        await store.mutateQueue((_jobs, _stops, archives = []) => {
          for (let i = archives.length - 1; i >= 0; i -= 1) {
            if (archiveExpired(archives[i], now)) archives.splice(i, 1);
          }
        });
        allArchives = await store.getArchives();
      }
      if (!directory.acknowledgeHistory || (!force && now < handoffRetryAfter)) return;
      const pending = allArchives.filter((entry) => entry.acknowledgedVersion !== entry.version)
        .sort((a, b) => a.archivedAt - b.archivedAt || a.created - b.created || a.id.localeCompare(b.id));
      if (!pending.length) return;
      const start = handoffCursor % pending.length;
      const ordered = [...pending.slice(start), ...pending.slice(0, start)];
      const batch: ArchivedJobHistory[] = [];
      let bytes = Buffer.byteLength('{"items":[]}');
      let scanned = 0;
      for (const entry of ordered) {
        const size = Buffer.byteLength(JSON.stringify(toHandoffItem(entry))) + 1;
        scanned += 1;
        if (size + bytes > HANDOFF_MAX_BYTES) {
          // Satu arsip yang sendiri melebihi batas handoff dilewati pada
          // putaran ini agar tidak menghalangi arsip lain. Arsip tersebut
          // tetap ditahan sampai batas fallback-nya.
          if (batch.length === 0) continue;
          break;
        }
        batch.push(entry);
        bytes += size;
        if (batch.length >= HANDOFF_BATCH_SIZE) break;
      }
      if (!batch.length) { handoffRetryAfter = Date.now() + HANDOFF_RETRY_BACKOFF_MS; return; }
      handoffCursor = (start + scanned) % pending.length;
      let acked;
      try {
        acked = await directory.acknowledgeHistory(batch.map(toHandoffItem));
        handoffRetryAfter = 0;
      } catch {
        handoffRetryAfter = Date.now() + HANDOFF_RETRY_BACKOFF_MS;
        return;
      }
      if (!acked.length) { handoffRetryAfter = Date.now() + HANDOFF_RETRY_BACKOFF_MS; return; }
      const ackByKey = new Map(acked.map((item) => [`${item.branch_id}:${item.id}`, item]));
      const saved = await store.mutateQueue((_jobs, _stops, archives = []) => {
        let count = 0;
        for (let i = archives.length - 1; i >= 0; i -= 1) {
          const entry = archives[i];
          const ack = ackByKey.get(`${entry.branch}:${entry.id}`);
          if (ack && ack.version === entry.version && ack.outcome === 'saved'
            && Number.isSafeInteger(ack.retain_until) && (ack.retain_until as number) >= 0) {
            entry.acknowledgedVersion = entry.version;
            entry.retainUntil = ack.retain_until as number;
            if (archiveExpired(entry, Date.now())) archives.splice(i, 1);
            count += 1;
          }
        }
        return count;
      });
      if (saved === 0 || batch.length < HANDOFF_BATCH_SIZE) {
        handoffRetryAfter = Date.now() + HANDOFF_RETRY_BACKOFF_MS;
        return;
      }
    }
  }

  function flushArchivedHistory(force = false): Promise<void> {
    if (handoffOperation) return handoffOperation;
    const op = runHistoryHandoff(force).finally(() => {
      if (handoffOperation === op) handoffOperation = undefined;
    });
    handoffOperation = op;
    return op;
  }

  async function late(id: string, attemptId: string, result: 'submitted' | 'unknown') {
    await store.mutateQueue((jobs, stops, archives = []) => {
      const job = jobs.find((entry) => entry.id === id);
      if (job) {
        const attempt = job.attempts.find((item) => item.id === attemptId); if (!attempt) return;
        if (attempt.late === 'submitted' || attempt.late === result) return;
        attempt.late = result; attempt.lateAt = Date.now();
        if (result === 'submitted' && job.kind === 'text' && job.phone) voidPendingOnSentEvidence(stops, job.branch, job.phone);
        if (result === 'submitted' && (!terminal(job) || job.status === 'unknown')) { job.status = 'submitted'; job.nextAt = 0; }
        return;
      }
      const archived = archives.find((entry) => entry.id === id);
      if (!archived) return;
      const attempt = archived.attempts.find((item) => item.id === attemptId);
      if (!attempt) return;
      if (attempt.late === 'submitted' || attempt.late === result) return;
      attempt.late = result;
      attempt.lateAt = Date.now();
      if (result === 'submitted' && archived.status === 'unknown') archived.status = 'submitted';
      archived.version += 1;
    });
  }

  async function handleInboundMessage(sessionId: string, message: { id?: string; remoteJid?: string; fromMe?: boolean; text?: string }): Promise<void> {
    if (stopped || message.fromMe) return;
    const phone = normalizeRecipientPhone(message.remoteJid);
    if (!phone || !message.id || !message.text) return;
    const branchId = await store.findBranchBySession(sessionId).catch(() => undefined);
    if (!branchId) return;
    const command = stopCommandOf(message.text);
    const commandKey = `${sessionId}:${message.id}`;
    let eligible = false;
    const stopsSnapshot = await store.getStops().catch(() => undefined);
    if (!stopsSnapshot) return;
    const existingRecord = stopsSnapshot[branchId]?.[phone];
    eligible = existingRecord?.stopped === true || existingRecord?.pending === true;
    if (!eligible && command !== 'OTHER') {
      const jobsSnapshot = await store.getQueue().catch(() => [] as QueueJob[]);
      eligible = jobsSnapshot.some((job) => job.branch === branchId && job.phone === phone && job.kind === 'text');
      if (!eligible && directory.recipientEligible) {
        try { eligible = await directory.recipientEligible(branchId, phone); } catch { eligible = false; }
      }
    }
    await store.mutateQueue((jobs, stops) => {
      const branchStops = stops[branchId] ?? (stops[branchId] = {});
      let record = branchStops[phone];
      if (record?.lastCommand === commandKey) return;
      const eligibleNow = eligible || record?.stopped === true || record?.pending === true;
      const now = Date.now();
      if (command === 'OTHER') {
        if (record?.pending) { record.pending = false; record.lastCommand = commandKey; }
        return;
      }
      if (!eligibleNow) return;
      record ??= { stopped: false, pending: false };
      branchStops[phone] = record;
      record.lastCommand = commandKey;
      if (command === 'BERHENTI') {
        if (record.stopped) { enqueueStopReply(jobs, branchId, phone, 'already-stopped', now); return; }
        record.pending = true;
        enqueueStopReply(jobs, branchId, phone, 'verify-stop', now);
        return;
      }
      if (command === 'SETUJU') {
        if (record.pending && !record.stopped) {
          record.pending = false;
          record.stopped = true;
          for (const job of jobs) {
            if (job.branch === branchId && job.phone === phone && job.kind === 'text' && !terminal(job)) {
              job.status = 'cancelled'; job.nextAt = 0;
            }
          }
          enqueueStopReply(jobs, branchId, phone, 'stop-hint', now);
          return;
        }
        enqueueStopReply(jobs, branchId, phone, record.stopped ? 'already-stopped' : 'stop-guidance', now);
        return;
      }
      // AKTIFKAN: pending yang menunggu hangus sebagai pesan lain (butir 5).
      const wasStopped = record.stopped;
      record.pending = false;
      record.stopped = false;
      enqueueStopReply(jobs, branchId, phone, wasStopped ? 'activated' : 'already-active', now);
    });
  }

  const unsubscribeMessage = manager.onMessage?.((sessionId, message) => {
    void handleInboundMessage(sessionId, message).catch(() => {});
  });
  async function waitForEvent(job: QueueJob, baseline: string) {
    const sig = await signature(job.branch);
    await update(job.id, (current) => { if (!terminal(current)) { current.status = 'waiting_event'; current.nextAt = Date.now() + 300_000; current.eventSignature = sig; current.eventSeen = relevantChange(baseline, sig); } });
  }
  async function process(id: string) {
    let job = (await store.getQueue()).find((entry) => entry.id === id); if (!job || terminal(job) || job.status === 'sending') return;
    const release = reserveBranch(store, job.branch); if (!release) return;
    try {
      const now = Date.now();
      if (now >= job.expires) { await update(id, (current) => { if (!terminal(current)) current.status = 'expired'; }); return; }
      if (job.status === 'waiting_event') {
        const sig = await signature(job.branch);
        if (sig !== job.eventSignature) { const relevant = relevantChange(job.eventSignature, sig); await update(id, (current) => { current.eventSignature = sig; current.eventSeen ||= relevant; }); job.eventSeen ||= relevant; }
        if (!job.eventSeen || now < job.nextAt) return;
        // An event during the delay may have been followed by another outage.
        // Do not start a new five-minute delay until a new cycle actually runs.
        const available = await store.getBranchMappingVersion(job.branch);
        let connected = false;
        for (const sessionId of [available.mapping.primary, available.mapping.backup]) {
          if (!sessionId || manager.status(sessionId) !== 'connected') continue;
          const link = await store.getLinkStatus(sessionId);
          if (link.registered && link.structurally_linked && !link.retired) { connected = true; break; }
        }
        if (!connected) {
          const currentSig = await signature(job.branch);
          await update(id, (current) => { if (current.status === 'waiting_event') { current.eventSignature = currentSig; current.eventSeen = relevantChange(sig, currentSig); } });
          return;
        }
        await update(id, (current) => { if (!terminal(current)) { current.status = 'queued'; current.activeSession = null; current.activeCount = 0; current.visited = []; current.eventSeen = false; current.nextAt = 0; } });
        job = (await store.getQueue()).find((entry) => entry.id === id); if (!job || terminal(job)) return;
      }
      if (job.nextAt > now) {
        const waiting = job.status === 'waiting_retry' ? job.activeSession : null;
        if (!waiting || manager.status(waiting) === 'connected') return;
      }
      try { if (!await directory.find(job.branch)) { await update(id, (current) => { if (!terminal(current)) { current.status = 'waiting_directory'; current.nextAt = Date.now() + 5000; } }); return; } }
      catch { await update(id, (current) => { if (!terminal(current)) { current.status = 'waiting_directory'; current.nextAt = Date.now() + 5000; } }); return; }
      if (job.status === 'waiting_directory') await update(id, (current) => { if (!terminal(current)) { current.status = 'queued'; current.nextAt = 0; } });
      const state = await store.getBranchMappingVersion(job.branch); const primary = state.mapping.primary; const backup = state.mapping.backup;
      const baseline = `${primary ?? '-'}:${primary ? manager.status(primary) : '-'}|${backup ?? '-'}:${backup ? manager.status(backup) : '-'}`;
      const available = new Set<string>();
      for (const sessionId of [primary, backup]) {
        if (!sessionId || manager.status(sessionId) !== 'connected') continue;
        const link = await store.getLinkStatus(sessionId);
        if (link.registered && link.structurally_linked && !link.retired) available.add(sessionId);
      }
      const choice = chooseSender(state.mapping, job.activeSession, job.visited, job.activeCount >= 3, available);
      if (!choice) { await waitForEvent(job, baseline); return; }
      if (choice.previous) {
        await update(id, (current) => { if (!terminal(current)) { if (!current.visited.includes(choice.previous!)) current.visited.push(choice.previous!); current.nextAt = 0; } });
      }
      const sender = choice.sender;
      if ((await store.getBranchMappingVersion(job.branch)).revision !== state.revision) return;
      const attempt: QueueAttempt = { id: randomUUID(), session: sender, messageId: generateMessageID(), started: Date.now(), result: 'running' };
      const allowed = await store.mutateQueue((jobs, stops) => {
        const current = jobs.find((entry) => entry.id === id);
        if (!current || terminal(current) || current.status === 'sending' || current.nextAt > Date.now() || current.expires <= Date.now()) return false;
        // GW-09: pemeriksaan berhenti atomik dengan pembuatan attempt.
        // OTP dikecualikan; balasan layanan wajib masih sesuai status terbaru.
        const stopRecord = stops[current.branch]?.[current.phone];
        if (current.kind === 'service') {
          if (!replyPurposeMatches(stopRecord, current.replyPurpose)) { current.status = 'cancelled'; return false; }
        } else if (current.kind === 'text' && stopRecord?.stopped) {
          current.status = 'cancelled'; return false;
        }
        if (current.activeSession !== sender) { current.activeSession = sender; current.activeCount = 0; }
        current.activeCount += 1; current.status = 'sending'; current.attempts.push(attempt); return true;
      });
      if (!allowed) return;
      if (stopped) { await update(id, (current) => { const record = current.attempts.find((item) => item.id === attempt.id); if (record) { record.result = 'not_started'; record.finished = Date.now(); } if (!terminal(current)) { current.status = 'queued'; current.activeCount = Math.max(0, current.activeCount - 1); } }); return; }
      const latest = (await store.getQueue()).find((entry) => entry.id === id);
      if (!latest || terminal(latest) || latest.expires <= Date.now()) {
        await update(id, (current) => { const record = current.attempts.find((item) => item.id === attempt.id); if (record) { record.result = 'not_started'; record.finished = Date.now(); } if (!terminal(current)) current.status = 'expired'; });
        return;
      }
      if ((await store.getBranchMappingVersion(job.branch)).revision !== state.revision || manager.status(sender) !== 'connected') {
        await update(id, (current) => { const record = current.attempts.find((item) => item.id === attempt.id); if (record) { record.result = 'not_started'; record.finished = Date.now(); } if (!terminal(current)) { current.status = 'queued'; current.activeCount = Math.max(0, current.activeCount - 1); current.nextAt = 0; } });
        return;
      }
      const ready = (await store.getQueue()).find((entry) => entry.id === id);
      if (!ready || terminal(ready) || ready.expires <= Date.now()) {
        await update(id, (current) => { const record = current.attempts.find((item) => item.id === attempt.id); if (record) { record.result = 'not_started'; record.finished = Date.now(); } if (!terminal(current)) current.status = 'expired'; });
        return;
      }
      const result = await manager.sendText(sender, job.phone, job.text, (outcome) => { void late(id, attempt.id, outcome).catch(() => {}); }, attempt.messageId);
      await update(id, (current, stops) => {
        const record = current.attempts.find((item) => item.id === attempt.id); if (!record) return;
        record.result = result === 'submitted' ? 'submitted' : result === 'unknown' ? 'unknown' : 'not_started'; record.finished = Date.now();
        if (current.kind === 'text' && (result === 'submitted' || record.late === 'submitted')) voidPendingOnSentEvidence(stops, current.branch, current.phone);
        if (terminal(current)) return;
        if (result === 'submitted' || record.late === 'submitted') { current.status = 'submitted'; current.nextAt = 0; return; }
        if (result === 'busy' || result === 'unavailable') { current.activeCount = Math.max(0, current.activeCount - 1); current.status = 'queued'; current.nextAt = Date.now() + 2000; return; }
        // GW-10: OTP hanya satu percobaan per pengirim per siklus dalam TTL
        // 5 menit. Tandai pengirim ini habis agar siklus berikut langsung
        // failover ke pengirim lain, bukan menunggu jeda retry teks 60 detik.
        if (current.kind === 'otp' && result === 'unknown') {
          current.activeCount = Math.max(current.activeCount, 3);
          current.status = 'waiting_retry'; current.nextAt = Date.now(); return;
        }
        current.status = 'waiting_retry'; current.nextAt = current.activeCount >= 3 || manager.status(sender) !== 'connected' ? Date.now() : Date.now() + 60_000;
      });
    } finally { release(); }
  }
  async function tick() {
    if (stopped || !started || ticking) return; ticking = true;
    try {
      const now = Date.now(); const allJobs = await store.getQueue();
      // GW-07: bersihkan job terminal melewati retensinya, tertua lebih dulu
      // dan hanya satu batch per tick. Kegagalan pemangkasan tidak boleh
      // menghentikan pemrosesan job aktif.
      await pruneOldJobs(now, allJobs).catch(() => {});
      void flushArchivedHistory().catch(() => {});
      const jobs = allJobs.filter((job) => !terminal(job)).sort((a, b) => Number(b.kind === 'otp') - Number(a.kind === 'otp') || a.created - b.created);
      for (const job of jobs) {
        if (stopped) return;
        if (job.expires <= now) { await update(job.id, (current) => { if (!terminal(current)) current.status = 'expired'; }); continue; }
        if (busy.has(job.branch) || job.status === 'sending' || job.status === 'blocked') continue;
        if (job.status === 'waiting_event') {
          const sig = await signature(job.branch);
          if (sig !== job.eventSignature) { const relevant = relevantChange(job.eventSignature, sig); await update(job.id, (current) => { current.eventSignature = sig; current.eventSeen ||= relevant; }); job.eventSeen ||= relevant; }
          if (!job.eventSeen || job.nextAt > now) continue;
        } else if (job.nextAt > now) {
          const active = job.status === 'waiting_retry' ? job.activeSession : null;
          if (!active || manager.status(active) === 'connected') continue;
        }
        busy.add(job.branch);
        const operation = process(job.id).catch(async () => { try { await update(job.id, (current) => { if (!terminal(current)) current.status = 'blocked'; }); } catch { /* The queue read endpoint reports storage failure. */ } }).finally(() => { busy.delete(job.branch); operations.delete(operation); });
        operations.add(operation);
      }
    } finally { ticking = false; }
  }
  return {
    isRunning() { return started && !stopped; },
    async start() {
      if (started || stopped) return;
      await store.mutateQueue((jobs) => { for (const job of jobs) if (job.status === 'sending') { const last = job.attempts.at(-1); if (last?.result === 'running') { last.result = 'unknown'; last.finished = Date.now(); } job.status = job.direct ? 'unknown' : 'waiting_retry'; job.nextAt = job.direct ? 0 : Math.max(Date.now(), (last?.started ?? Date.now()) + 60_000); } });
      if (stopped) return;
      await pruneOldJobs().catch(() => {});
      if (stopped) return;
      // Kegagalan atau lambatnya backend tidak boleh menahan pemrosesan OTP.
      void flushArchivedHistory(true).catch(() => {});
      if (stopped) return;
      started = true;
      timer = setInterval(() => { void tick().catch(() => {}); }, 1000); timer.unref(); void tick().catch(() => {});
    },
    async submit(branch: string, data: Submission) {
      if (!ID.test(data.request_id) || !validTextRequest(branch, { phone: data.phone, text: data.text }) || !['otp', 'text'].includes(data.kind) || !Number.isSafeInteger(data.expires_at) || data.expires_at < 1) throw issue('INVALID_REQUEST');
      const found = await store.mutateQueue((jobs, stops, archives = []) => {
        const existing = jobs.find((item) => item.id === data.request_id);
        if (existing) { if (existing.branch !== branch || existing.phone !== data.phone || existing.text !== data.text || existing.kind !== data.kind || existing.expires !== data.expires_at) throw issue('REQUEST_CONFLICT'); return existing; }
        if (archives.some((item) => item.id === data.request_id)) throw issue('REQUEST_CONFLICT');
        if (data.expires_at <= Date.now()) throw issue('INVALID_REQUEST');
        const stopPhone = normalizePhoneDigits(data.phone);
        const stopped = data.kind === 'text' && stopPhone !== undefined && stops[branch]?.[stopPhone]?.stopped === true;
        const job: QueueJob = { id: data.request_id, branch, phone: data.phone, text: data.text, kind: data.kind, created: Date.now(), expires: data.expires_at, status: stopped ? 'cancelled' : 'queued', nextAt: 0, activeSession: null, activeCount: 0, visited: [], eventSignature: '', eventSeen: false, attempts: [] };
        jobs.push(job); return job;
      });
      void tick().catch(() => {}); return visible(found);
    },
    async list(branch: string) {
      const [jobs, archives] = await Promise.all([
        store.getQueue(),
        store.getArchives ? store.getArchives() : Promise.resolve([] as ArchivedJobHistory[]),
      ]);
      const byId = new Map<string, ReturnType<typeof visible>>();
      for (const item of jobs) {
        if (item.branch === branch) byId.set(item.id, visible(item));
      }
      for (const item of archives) {
        if (item.branch === branch && !byId.has(item.id)) byId.set(item.id, visible(item));
      }
      return [...byId.values()];
    },
    flushHistory() { return flushArchivedHistory(true); },
    async beginDirect(branch: string, input: { phone: string; text: string }, session: string, jobId?: string) {
      const id = jobId ?? randomUUID(); const attempt: QueueAttempt = { id: randomUUID(), session, messageId: generateMessageID(), started: Date.now(), result: 'running' };
      return store.mutateQueue((jobs, _stops, archives = []) => {
        if (archives.some((item) => item.id === id)) throw issue('REQUEST_CONFLICT');
        let job = jobs.find((item) => item.id === id);
        if (job?.status === 'submitted') return { id, attempt: null };
        if (!job) { job = { id, branch, phone: input.phone, text: input.text, kind: 'text', created: Date.now(), expires: Date.now() + 86_400_000, status: 'sending', direct: true, nextAt: 0, activeSession: session, activeCount: 0, visited: [], eventSignature: '', eventSeen: false, attempts: [] }; jobs.push(job); }
        job.status = 'sending'; job.attempts.push(attempt); return { id, attempt };
      });
    },
    async finishDirect(id: string, attemptId: string, result: 'submitted' | 'unknown' | 'unavailable' | 'busy') {
      await update(id, (job) => { const attempt = job.attempts.find((item) => item.id === attemptId); if (!attempt) return; attempt.result = result === 'submitted' ? 'submitted' : result === 'unknown' ? 'unknown' : 'not_started'; attempt.finished = Date.now(); if (job.status === 'submitted') return; job.status = result === 'submitted' ? 'submitted' : job.attempts.some((item) => item.result === 'unknown') ? 'unknown' : 'cancelled'; job.nextAt = 0; });
    },
    async lateDirect(id: string, attemptId: string, result: 'submitted' | 'unknown') { await late(id, attemptId, result); },
    async cancel(branch: string, id: string) {
      return store.mutateQueue((jobs) => { const job = jobs.find((item) => item.branch === branch && item.id === id); if (!job) throw issue('NOT_FOUND'); if (!terminal(job)) job.status = 'cancelled'; return visible(job); });
    },
    async close() { stopped = true; unsubscribe(); unsubscribeObservation(); unsubscribeMessage?.(); if (timer) clearInterval(timer); await Promise.allSettled([...operations, ...receiptOperations, ...(handoffOperation ? [handoffOperation] : [])]); },
  };
}
