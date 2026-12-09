import { config } from '../config/env';

export type DeliveryStatus = 'waiting' | 'sending' | 'submitted' | 'server' | 'delivered' | 'read' | 'rejected' | 'unknown' | 'expired' | 'cancelled' | 'blocked';
type GatewayJob = { id: string; status: string; receipt?: string | null; unknown?: boolean };

// GW-08/GW-07: batas respons daftar job per ranting harus menampung
// retensi penuh gateway (10.000 job). Tanpa ini, ranting dengan lebih
// dari 1000 job tertahan akan selalu gagal dibaca dan status WA Monitor
// menjadi basi (stale) untuk seluruh ranting itu.
export const MAX_GATEWAY_BRANCH_JOBS = 10_000;
export const MAX_GATEWAY_RESPONSE_BYTES = 16 * 1024 * 1024;

/** Tanda terima memiliki prioritas dibanding hasil percobaan pengiriman. */
export function deliveryStatus(job: GatewayJob): DeliveryStatus {
  if (job.receipt === 'read') return 'read';
  if (job.receipt === 'delivered') return 'delivered';
  if (job.receipt === 'server') return 'server';
  if (job.receipt === 'rejected' && (job.status === 'submitted' || job.status === 'unknown')) return 'rejected';
  if (job.status === 'submitted') return 'submitted';
  if (job.status === 'sending') return 'sending';
  if (job.status === 'expired') return 'expired';
  if (job.status === 'cancelled') return 'cancelled';
  if (job.status === 'unknown' || job.unknown || job.status === 'waiting_retry') return 'unknown';
  if (job.status === 'blocked') return 'blocked';
  return 'waiting';
}

/** One bounded request per branch, used only for already-authorized log rows. */
export async function fetchGatewayBranchJobs(branchId: string): Promise<Map<string, DeliveryStatus>> {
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
  const result = new Map<string, DeliveryStatus>();
  const states = new Set(['queued', 'sending', 'waiting_retry', 'waiting_event', 'waiting_directory', 'blocked', 'submitted', 'unknown', 'expired', 'cancelled']);
  for (const raw of data.jobs) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.status !== 'string' || !states.has(raw.status) || (raw.receipt != null && !['server', 'delivered', 'read', 'rejected'].includes(raw.receipt)) || (raw.unknown != null && typeof raw.unknown !== 'boolean') || result.has(raw.id)) throw new Error('Invalid gateway response');
    result.set(raw.id, deliveryStatus(raw as GatewayJob));
  }
  return result;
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
