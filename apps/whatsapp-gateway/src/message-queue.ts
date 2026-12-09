import { randomUUID } from 'node:crypto';
import { generateMessageID } from '@whiskeysockets/baileys';
import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';
import type { QueueAttempt, QueueJob, RecipientStopState, ReplyPurpose } from './queue-types.js';
import { applyDeliveryReceipt, jobReceipt } from './delivery-receipts.js';
import { writeReceiptDiagnostic } from './receipt-trace.js';
import { chooseSender } from './sender-selection.js';
import { reserveBranch, validTextRequest } from './send-text.js';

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
  return jobs
    .filter((job) => isPrunableQueueJob(job, now))
    .sort((a, b) => a.expires - b.expires || a.created - b.created || a.id.localeCompare(b.id))
    .slice(0, Math.max(0, limit));
}
const visible = (job: QueueJob) => ({ id: job.id, kind: job.kind, status: job.status, created: job.created, expires: job.expires, recipient_masked: `••••${job.phone.slice(-4)}`,
  receipt: jobReceipt(job), receipt_tracking: job.attempts.some((item) => !!item.messageId),
  next_at: job.nextAt, event_seen: job.eventSeen, unknown: job.attempts.some((attempt) => attempt.result === 'unknown'),
  attempts: job.attempts.map(({ id, started, finished, result, late, lateAt, receipt, receiptAt }) => ({ id, started, ...(finished ? { finished } : {}), result, ...(late ? { late, late_at: lateAt } : {}), ...(receipt ? { receipt, receipt_at: receiptAt } : {}) })) });
function issue(code: string) { const error = new Error('Queue operation failed') as NodeJS.ErrnoException; error.code = code; return error; }
function relevantChange(before: string, after: string) {
  const parse = (value: string) => value.split('|').map((part) => { const index = part.lastIndexOf(':'); return [part.slice(0, index), part.slice(index + 1)]; });
  const previous = parse(before); const current = parse(after);
  return current.some(([id, status], index) => id !== previous[index]?.[0] || (status === 'connected' && previous[index]?.[1] !== 'connected'));
}

export function createMessageQueue(store: Store, manager: Manager, directory: BranchDirectory) {
  const busy = new Set<string>(); const operations = new Set<Promise<void>>(); let stopped = false; let started = false; let timer: ReturnType<typeof setInterval> | undefined; let ticking = false; let capacityWarningSent = false;
  const receiptOperations = new Set<Promise<void>>();
  const unsubscribeObservation = manager.onReceiptObservation((sessionId, messageId, kind, traceId) => {
    if (stopped) {
      writeReceiptDiagnostic(`tahap=queue_stanza keputusan=buang alasan=queue_ditutup korelasi=${traceId ?? 'tidak_ada'}`);
      return;
    }
    const operation = store.getQueue().then((jobs) => {
      const matched = !!messageId && jobs.some((job) => job.attempts.some((attempt) => attempt.session === sessionId && attempt.messageId === messageId));
      writeReceiptDiagnostic(`tahap=queue_stanza jenis=${kind} id=${messageId ? 'ada' : 'tidak'} cocok=${matched ? 'ya' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'}`);
    }).catch(() => { writeReceiptDiagnostic(`tahap=queue_stanza keputusan=gagal_baca_antrean korelasi=${traceId ?? 'tidak_ada'}`); }).finally(() => { receiptOperations.delete(operation); });
    receiptOperations.add(operation);
  });
  const unsubscribe = manager.onReceipt((sessionId, messageId, receipt, traceId) => {
    if (stopped) {
      writeReceiptDiagnostic(`tahap=queue_status keputusan=buang alasan=queue_ditutup korelasi=${traceId ?? 'tidak_ada'}`);
      return;
    }
    const operation = store.mutateQueue((jobs, stops) => {
      const matched = applyDeliveryReceipt(jobs, sessionId, messageId, receipt, Date.now());
      // GW-09/FR-07A(7): bukti terkirim yang diproses saat permintaan berhenti
      // menunggu membuat permintaan itu hangus.
      if (matched && receipt !== 'rejected') {
        const job = jobs.find((entry) => entry.attempts.some((attempt) => attempt.session === sessionId && attempt.messageId === messageId));
        if (job?.kind === 'text') voidPendingOnSentEvidence(stops, job.branch, job.phone);
      }
      return matched;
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
    let removed = 0;
    await store.mutateQueue((jobs) => {
      const prunable = selectPrunableQueueJobs(jobs, now);
      if (!prunable.length) return 0;
      const ids = new Set(prunable.map((job) => job.id));
      jobs.splice(0, jobs.length, ...jobs.filter((job) => !ids.has(job.id)));
      removed = prunable.length;
      return removed;
    });
    return removed;
  }

  async function late(id: string, attemptId: string, result: 'submitted' | 'unknown') {
    await update(id, (job, stops) => {
      const attempt = job.attempts.find((item) => item.id === attemptId); if (!attempt) return;
      attempt.late = result; attempt.lateAt = Date.now();
      if (result === 'submitted' && job.kind === 'text') voidPendingOnSentEvidence(stops, job.branch, job.phone);
      if (result === 'submitted' && (!terminal(job) || job.status === 'unknown')) { job.status = 'submitted'; job.nextAt = 0; }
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
    async start() {
      if (started || stopped) return;
      await store.mutateQueue((jobs) => { for (const job of jobs) if (job.status === 'sending') { const last = job.attempts.at(-1); if (last?.result === 'running') { last.result = 'unknown'; last.finished = Date.now(); } job.status = job.direct ? 'unknown' : 'waiting_retry'; job.nextAt = job.direct ? 0 : Math.max(Date.now(), (last?.started ?? Date.now()) + 60_000); } });
      if (stopped) return;
      await pruneOldJobs().catch(() => {});
      if (stopped) return;
      started = true;
      timer = setInterval(() => { void tick().catch(() => {}); }, 1000); timer.unref(); void tick().catch(() => {});
    },
    async submit(branch: string, data: Submission) {
      if (!ID.test(data.request_id) || !validTextRequest(branch, { phone: data.phone, text: data.text }) || !['otp', 'text'].includes(data.kind) || !Number.isSafeInteger(data.expires_at) || data.expires_at < 1) throw issue('INVALID_REQUEST');
      const found = await store.mutateQueue((jobs, stops) => {
        const existing = jobs.find((item) => item.id === data.request_id);
        if (existing) { if (existing.branch !== branch || existing.phone !== data.phone || existing.text !== data.text || existing.kind !== data.kind || existing.expires !== data.expires_at) throw issue('REQUEST_CONFLICT'); return existing; }
        if (data.expires_at <= Date.now()) throw issue('INVALID_REQUEST');
        const stopPhone = normalizePhoneDigits(data.phone);
        const stopped = data.kind === 'text' && stopPhone !== undefined && stops[branch]?.[stopPhone]?.stopped === true;
        const job: QueueJob = { id: data.request_id, branch, phone: data.phone, text: data.text, kind: data.kind, created: Date.now(), expires: data.expires_at, status: stopped ? 'cancelled' : 'queued', nextAt: 0, activeSession: null, activeCount: 0, visited: [], eventSignature: '', eventSeen: false, attempts: [] };
        jobs.push(job); return job;
      });
      void tick().catch(() => {}); return visible(found);
    },
    async list(branch: string) { return (await store.getQueue()).filter((item) => item.branch === branch).map(visible); },
    async beginDirect(branch: string, input: { phone: string; text: string }, session: string, jobId?: string) {
      const id = jobId ?? randomUUID(); const attempt: QueueAttempt = { id: randomUUID(), session, messageId: generateMessageID(), started: Date.now(), result: 'running' };
      return store.mutateQueue((jobs) => {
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
    async close() { stopped = true; unsubscribe(); unsubscribeObservation(); unsubscribeMessage?.(); if (timer) clearInterval(timer); await Promise.allSettled([...operations, ...receiptOperations]); },
  };
}
