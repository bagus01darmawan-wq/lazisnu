import { config } from '../config/env';

export type DeliveryStatus = 'waiting' | 'sending' | 'submitted' | 'server' | 'delivered' | 'read' | 'rejected' | 'unknown' | 'expired' | 'cancelled' | 'blocked';
type GatewayJob = { id: string; status: string; receipt?: string | null; unknown?: boolean };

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
  try { for (;;) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.byteLength; if (bytes > 2 * 1024 * 1024) throw new Error('Gateway response too large'); chunks.push(chunk.value); } }
  finally { await reader.cancel().catch(() => {}); }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { jobs?: unknown };
  if (!Array.isArray(data.jobs) || data.jobs.length > 1000) throw new Error('Invalid gateway response');
  const result = new Map<string, DeliveryStatus>();
  const states = new Set(['queued', 'sending', 'waiting_retry', 'waiting_event', 'waiting_directory', 'blocked', 'submitted', 'unknown', 'expired', 'cancelled']);
  for (const raw of data.jobs) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.status !== 'string' || !states.has(raw.status) || (raw.receipt != null && !['server', 'delivered', 'read', 'rejected'].includes(raw.receipt)) || (raw.unknown != null && typeof raw.unknown !== 'boolean') || result.has(raw.id)) throw new Error('Invalid gateway response');
    result.set(raw.id, deliveryStatus(raw as GatewayJob));
  }
  return result;
}
