import { config } from '../config/env';

export type DeliveryStatus = 'waiting' | 'sending' | 'submitted' | 'server' | 'delivered' | 'read' | 'rejected' | 'unknown' | 'expired' | 'cancelled' | 'blocked';
export type GatewayAttempt = {
  id: string;
  started: number;
  result: 'running' | 'submitted' | 'unknown' | 'not_started';
  finished?: number;
  late?: 'submitted' | 'unknown';
  late_at?: number;
  receipt?: 'server' | 'rejected' | 'delivered' | 'read';
  receipt_at?: number;
};
type GatewayJob = { id: string; status: string; receipt?: string | null; unknown?: boolean; attempts?: GatewayAttempt[] };
export type GatewayJobSnapshot = {
  status: DeliveryStatus;
  terminalStatus: 'expired' | 'cancelled' | null;
  hadUnknown: boolean;
  lateSubmitted: boolean;
  attempts: GatewayAttempt[];
};

// GW-08/GW-07: batas respons daftar job per ranting harus menampung
// Gateway dapat memiliki 10.000 job dan 10.000 arsip metadata sementara.
// Plafon job gateway tetap 10.000; ini hanya batas pembacaan gabungannya.
export const MAX_GATEWAY_BRANCH_JOBS = 20_000;
export const MAX_GATEWAY_RESPONSE_BYTES = 16 * 1024 * 1024;

/** Tanda terima memiliki prioritas dibanding hasil percobaan pengiriman. */
export function deliveryStatus(job: GatewayJob): DeliveryStatus {
  if (job.receipt === 'read') return 'read';
  if (job.receipt === 'delivered') return 'delivered';
  if (job.receipt === 'server') return 'server';
  if (job.receipt === 'rejected' && (job.status === 'submitted' || job.status === 'unknown')) return 'rejected';
  if (job.attempts?.some((attempt) => attempt.late === 'submitted' || attempt.result === 'submitted')) return 'submitted';
  if (job.status === 'submitted') return 'submitted';
  if (job.status === 'sending') return 'sending';
  if (job.status === 'expired') return 'expired';
  if (job.status === 'cancelled') return 'cancelled';
  if (job.status === 'unknown' || job.unknown || job.status === 'waiting_retry') return 'unknown';
  if (job.status === 'blocked') return 'blocked';
  return 'waiting';
}

/** Simpan hasil dan konteks proses sebagai fakta terpisah. */
export function gatewayJobSnapshot(job: GatewayJob): GatewayJobSnapshot {
  return {
    status: deliveryStatus(job),
    terminalStatus: job.status === 'expired' || job.status === 'cancelled' ? job.status : null,
    hadUnknown: job.unknown === true || !!job.attempts?.some((attempt) => attempt.result === 'unknown' || attempt.late === 'unknown'),
    lateSubmitted: !!job.attempts?.some((attempt) => attempt.late === 'submitted'
      || ((job.status === 'expired' || job.status === 'cancelled') && attempt.result === 'submitted')),
    attempts: job.attempts ?? [],
  };
}

/** Gabungkan catatan per percobaan tanpa menurunkan bukti yang sudah ada. */
export function mergeGatewayAttempts(previous: GatewayAttempt[], incoming: GatewayAttempt[]): GatewayAttempt[] {
  const resultRank = { running: 0, not_started: 1, unknown: 2, submitted: 3 };
  const receiptRank = { server: 1, rejected: 2, delivered: 3, read: 4 };
  const merged = new Map(previous.map((attempt) => [attempt.id, { ...attempt }]));
  for (const attempt of incoming) {
    const prior = merged.get(attempt.id);
    if (!prior) { merged.set(attempt.id, { ...attempt }); continue; }
    const result = resultRank[attempt.result] > resultRank[prior.result] ? attempt.result : prior.result;
    const late = prior.late === 'submitted' || attempt.late === 'submitted' ? 'submitted' : prior.late ?? attempt.late;
    const receipt = !prior.receipt ? attempt.receipt : !attempt.receipt ? prior.receipt
      : receiptRank[attempt.receipt] > receiptRank[prior.receipt] ? attempt.receipt : prior.receipt;
    const receiptAt = receipt === attempt.receipt ? attempt.receipt_at ?? prior.receipt_at : prior.receipt_at;
    merged.set(attempt.id, {
      id: attempt.id,
      started: Math.min(prior.started, attempt.started),
      result,
      ...(prior.finished || attempt.finished ? { finished: Math.max(prior.finished ?? 0, attempt.finished ?? 0) } : {}),
      ...(late ? { late } : {}),
      ...(prior.late_at || attempt.late_at ? { late_at: Math.max(prior.late_at ?? 0, attempt.late_at ?? 0) } : {}),
      ...(receipt ? { receipt } : {}),
      ...(receiptAt ? { receipt_at: receiptAt } : {}),
    });
  }
  return [...merged.values()].sort((a, b) => a.started - b.started || a.id.localeCompare(b.id));
}

/** Kegagalan penyimpanan tidak boleh menurunkan bukti yang sudah tersimpan. */
export function mergeDeliveryStatus(previous: string | null, latest: DeliveryStatus): DeliveryStatus {
  if (previous === 'read' || latest === 'read') return 'read';
  if (previous === 'delivered' || latest === 'delivered') return 'delivered';
  if (previous === 'rejected' || latest === 'rejected') return 'rejected';
  if (previous === 'server' || latest === 'server') return 'server';
  if (previous === 'submitted') return 'submitted';
  if ((previous === 'expired' || previous === 'cancelled') && !['submitted', 'server', 'delivered', 'read'].includes(latest)) return previous;
  return latest;
}

/** Bukti positif pada satu percobaan tidak boleh hilang karena percobaan lain ditolak. */
export function deliveryFromMergedAttempts(previous: string | null, latest: DeliveryStatus, attempts: GatewayAttempt[]): DeliveryStatus {
  if (previous === 'read' || latest === 'read' || attempts.some((attempt) => attempt.receipt === 'read')) return 'read';
  if (previous === 'delivered' || latest === 'delivered' || attempts.some((attempt) => attempt.receipt === 'delivered')) return 'delivered';
  if (attempts.some((attempt) => attempt.receipt === 'server')) return 'server';
  return mergeDeliveryStatus(previous, latest);
}

const GATEWAY_JOB_STATES = new Set(['queued', 'sending', 'waiting_retry', 'waiting_event', 'waiting_directory', 'blocked', 'submitted', 'unknown', 'expired', 'cancelled']);

/** Memvalidasi satu record job gateway dan mengubahnya ke snapshot Monitor. */
export function parseGatewayJobSnapshot(raw: unknown): { id: string; snapshot: GatewayJobSnapshot } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.id !== 'string' || typeof record.status !== 'string' || !GATEWAY_JOB_STATES.has(record.status)
    || (record.receipt != null && !['server', 'delivered', 'read', 'rejected'].includes(record.receipt as string))
    || (record.unknown != null && typeof record.unknown !== 'boolean')) {
    return null;
  }
  const attemptIds = new Set<string>();
  if (record.attempts != null) {
    if (!Array.isArray(record.attempts) || record.attempts.length > 10_000) return null;
    for (const attempt of record.attempts) {
      if (!attempt || typeof attempt !== 'object' || Array.isArray(attempt)) return null;
      const value = attempt as Record<string, unknown>;
      if (typeof value.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.id) || attemptIds.has(value.id)) return null;
      attemptIds.add(value.id);
      const timestamps = [value.started, value.finished, value.late_at, value.receipt_at];
      if (!Number.isSafeInteger(value.started) || (value.started as number) < 0
        || timestamps.slice(1).some((timestamp) => timestamp != null && (!Number.isSafeInteger(timestamp) || (timestamp as number) < 0))
        || typeof value.result !== 'string' || !['running', 'submitted', 'unknown', 'not_started'].includes(value.result)
        || (value.late != null && !['submitted', 'unknown'].includes(value.late as string))
        || (value.receipt != null && !['server', 'rejected', 'delivered', 'read'].includes(value.receipt as string))) {
        return null;
      }
    }
  }
  const job = raw as GatewayJob;
  return {
    id: job.id,
    snapshot: gatewayJobSnapshot({
      ...job,
      attempts: job.attempts?.map(({ id, started, result: attemptResult, finished, late, late_at, receipt, receipt_at }) => ({
        id, started, result: attemptResult,
        ...(finished != null ? { finished } : {}),
        ...(late ? { late } : {}),
        ...(late_at != null ? { late_at } : {}),
        ...(receipt ? { receipt } : {}),
        ...(receipt_at != null ? { receipt_at } : {}),
      })),
    }),
  };
}

/** One bounded request per branch, used only for already-authorized log rows. */
export async function fetchGatewayBranchJobs(branchId: string): Promise<Map<string, GatewayJobSnapshot>> {
  if (!config.WA_GATEWAY_QUEUE_URL || !config.WA_GATEWAY_QUEUE_TOKEN) throw new Error('Gateway unavailable');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(branchId)) throw new Error('Invalid branch');
  const url = new URL(`/v1/branches/${branchId}/jobs`, config.WA_GATEWAY_QUEUE_URL);
  const response = await fetch(url, { headers: { authorization: `Bearer ${config.WA_GATEWAY_QUEUE_TOKEN}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!response.ok || !response.body) throw new Error('Gateway unavailable');
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let bytes = 0;
  try { for (;;) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.byteLength; if (bytes > MAX_GATEWAY_RESPONSE_BYTES) throw new Error('Gateway response too large'); chunks.push(chunk.value); } }
  finally { await reader.cancel().catch(() => {}); }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { jobs?: unknown };
  if (!Array.isArray(data.jobs) || data.jobs.length > MAX_GATEWAY_BRANCH_JOBS) throw new Error('Invalid gateway response');
  const result = new Map<string, GatewayJobSnapshot>();
  for (const raw of data.jobs) {
    const parsed = parseGatewayJobSnapshot(raw);
    if (!parsed || result.has(parsed.id)) throw new Error('Invalid gateway response');
    result.set(parsed.id, parsed.snapshot);
  }
  return result;
}

/** Periksa status berhenti hanya untuk nomor pada baris Monitor yang sudah diotorisasi. */
export async function fetchGatewayRecipientStops(branchId: string, phones: string[]): Promise<Map<string, boolean>> {
  if (!config.WA_GATEWAY_QUEUE_URL || !config.WA_GATEWAY_QUEUE_TOKEN) throw new Error('Gateway unavailable');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(branchId)
    || phones.length < 1 || phones.length > 100 || phones.some((phone) => !/^62\d{5,13}$/.test(phone))) {
    throw new Error('Invalid recipient lookup');
  }
  const url = new URL(`/v1/branches/${branchId}/recipients/stopped`, config.WA_GATEWAY_QUEUE_URL);
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.WA_GATEWAY_QUEUE_TOKEN}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ phones }),
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok || !response.body) throw new Error('Gateway unavailable');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 8192) throw new Error('Gateway response too large');
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { stopped?: unknown };
  if (!Array.isArray(data.stopped) || data.stopped.length !== phones.length || data.stopped.some((value) => typeof value !== 'boolean')) {
    throw new Error('Invalid gateway response');
  }
  const stopped = data.stopped as boolean[];
  return new Map(phones.map((phone, index) => [phone, stopped[index]]));
}

export type GatewayOtpSubmitOutcome = 'accepted' | 'rejected' | 'unknown';

/**
 * GW-10: serahkan job OTP ke antrean gateway (kind otp). 'accepted' hanya
 * bila gateway membalas 202; respons HTTP lain adalah penolakan pasti
 * ('rejected'); error jaringan/timeout setelah kemungkinan diterima adalah
 * 'unknown' (pemanggil tidak boleh menganggap pasti gagal). Isi teks OTP
 * hanya dikirim ke gateway dan tidak dicatat di sini.
 */
export async function submitGatewayOtpJob(input: {
  branchId: string;
  phone: string;
  text: string;
  expiresAt: number;
  requestId: string;
}): Promise<GatewayOtpSubmitOutcome> {
  if (!config.WA_GATEWAY_QUEUE_URL || !config.WA_GATEWAY_QUEUE_TOKEN) return 'rejected';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input.branchId)) return 'rejected';
  try {
    const url = new URL(`/v1/branches/${input.branchId}/jobs`, config.WA_GATEWAY_QUEUE_URL);
    const response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.WA_GATEWAY_QUEUE_TOKEN}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        request_id: input.requestId,
        phone: input.phone,
        text: input.text,
        kind: 'otp',
        expires_at: input.expiresAt,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel().catch(() => {});
    return response.status === 202 ? 'accepted' : 'rejected';
  } catch {
    return 'unknown';
  }
}

/**
 * GW-05: minta gateway membatalkan satu job yang belum terminal (nominal
 * lama yang sudah dikoreksi). Mengembalikan true hanya bila gateway
 * melaporkan status akhir `cancelled`. Job yang sudah submitted/unknown
 * terminal dibalas gateway apa adanya (false) — tidak diklaim batal.
 * 404 (job tidak pernah dibuat) juga false, bukan error.
 */
export async function cancelGatewayBranchJob(branchId: string, jobId: string): Promise<boolean> {
  if (!config.WA_GATEWAY_QUEUE_URL || !config.WA_GATEWAY_QUEUE_TOKEN) throw new Error('Gateway unavailable');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(branchId)) throw new Error('Invalid branch');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(jobId)) throw new Error('Invalid job');
  const url = new URL(`/v1/branches/${branchId}/jobs/${jobId}/cancel`, config.WA_GATEWAY_QUEUE_URL);
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.WA_GATEWAY_QUEUE_TOKEN}`, accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error('Gateway unavailable');
  const data = await response.json().catch(() => null) as { status?: unknown } | null;
  return data?.status === 'cancelled';
}
