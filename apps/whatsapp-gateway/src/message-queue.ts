import { randomUUID } from 'node:crypto';
import { generateMessageID } from '@whiskeysockets/baileys';
import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';
import type { QueueAttempt, QueueJob } from './queue-types.js';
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
    const operation = store.mutateQueue((jobs) => applyDeliveryReceipt(jobs, sessionId, messageId, receipt, Date.now())).then((matched) => {
      writeReceiptDiagnostic(`tahap=queue_status status=${receipt} cocok=${matched ? 'ya' : 'tidak'} tersimpan=${matched ? 'ya' : 'tidak'} korelasi=${traceId ?? 'tidak_ada'}`);
    }).catch(() => { writeReceiptDiagnostic(`tahap=queue_status keputusan=gagal_simpan status=${receipt} korelasi=${traceId ?? 'tidak_ada'}`); }).finally(() => { receiptOperations.delete(operation); });
    receiptOperations.add(operation);
  });
  async function signature(branch: string) {
    const { mapping } = await store.getBranchMappingVersion(branch);
    return `${mapping.primary ?? '-'}:${mapping.primary ? manager.status(mapping.primary) : '-'}|${mapping.backup ?? '-'}:${mapping.backup ? manager.status(mapping.backup) : '-'}`;
  }
  async function update(id: string, change: (job: QueueJob) => void) {
    return store.mutateQueue((jobs) => { const job = jobs.find((entry) => entry.id === id); if (job) change(job); });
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
    await update(id, (job) => {
      const attempt = job.attempts.find((item) => item.id === attemptId); if (!attempt) return;
      attempt.late = result; attempt.lateAt = Date.now();
      if (result === 'submitted' && (!terminal(job) || job.status === 'unknown')) { job.status = 'submitted'; job.nextAt = 0; }
    });
  }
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
      const allowed = await store.mutateQueue((jobs) => {
        const current = jobs.find((entry) => entry.id === id);
        if (!current || terminal(current) || current.status === 'sending' || current.nextAt > Date.now() || current.expires <= Date.now()) return false;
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
      await update(id, (current) => {
        const record = current.attempts.find((item) => item.id === attempt.id); if (!record) return;
        record.result = result === 'submitted' ? 'submitted' : result === 'unknown' ? 'unknown' : 'not_started'; record.finished = Date.now();
        if (terminal(current)) return;
        if (result === 'submitted' || record.late === 'submitted') { current.status = 'submitted'; current.nextAt = 0; return; }
        if (result === 'busy' || result === 'unavailable') { current.activeCount = Math.max(0, current.activeCount - 1); current.status = 'queued'; current.nextAt = Date.now() + 2000; return; }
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
      const found = await store.mutateQueue((jobs) => {
        const existing = jobs.find((item) => item.id === data.request_id);
        if (existing) { if (existing.branch !== branch || existing.phone !== data.phone || existing.text !== data.text || existing.kind !== data.kind || existing.expires !== data.expires_at) throw issue('REQUEST_CONFLICT'); return existing; }
        if (data.expires_at <= Date.now()) throw issue('INVALID_REQUEST');
        const job: QueueJob = { id: data.request_id, branch, phone: data.phone, text: data.text, kind: data.kind, created: Date.now(), expires: data.expires_at, status: 'queued', nextAt: 0, activeSession: null, activeCount: 0, visited: [], eventSignature: '', eventSeen: false, attempts: [] };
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
    async close() { stopped = true; unsubscribe(); unsubscribeObservation(); if (timer) clearInterval(timer); await Promise.allSettled([...operations, ...receiptOperations]); },
  };
}
