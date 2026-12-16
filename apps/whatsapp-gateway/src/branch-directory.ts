import type { GatewayHistoryAckItem, GatewayHistoryHandoffItem } from './queue-types.js';

export type DirectoryBranch = { id: string; name: string; code: string };
export type BranchDirectory = {
  list(): Promise<DirectoryBranch[]>;
  find(id: string): Promise<DirectoryBranch | undefined>;
  recipientEligible?(branchId: string, phone: string): Promise<boolean>;
  acknowledgeHistory?(items: GatewayHistoryHandoffItem[]): Promise<GatewayHistoryAckItem[]>;
};
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MAX_BYTES = 256 * 1024;

function failure(code: 'DIRECTORY_CONFIG' | 'DIRECTORY_INVALID' | 'DIRECTORY_UNAVAILABLE', message: string): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

async function readBounded(response: Response, maximum: number): Promise<string> {
  if (!response.body) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maximum) throw failure('DIRECTORY_INVALID', 'Directory response too large');
      chunks.push(part.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return Buffer.concat(chunks).toString('utf8');
}

// Deliberately permits only same-network-namespace loopback HTTP; container
// topologies need an explicitly reviewed secure transport before deployment.
export function createBranchDirectory(baseUrl: string, token: string): BranchDirectory {
  let base: URL;
  try { base = new URL(baseUrl); }
  catch { throw failure('DIRECTORY_CONFIG', 'Invalid directory configuration'); }
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || !base.port || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash || !TOKEN.test(token)) throw failure('DIRECTORY_CONFIG', 'Invalid directory configuration');
  const endpoint = new URL('/v1/internal/whatsapp-gateway/branches', base);
  const eligibilityEndpoint = new URL('/v1/internal/whatsapp-gateway/recipient-eligibility', base);
  const historySyncEndpoint = new URL('/v1/internal/whatsapp-gateway/history-sync', base);

  async function parseErrorResponse(response: Response): Promise<never> {
    let reason: unknown;
    if (response.status === 503 && response.body && response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      try { reason = (JSON.parse(await readBounded(response, 1024)) as { error?: unknown })?.error; }
      catch { /* A generic 503 can be transient, including a malformed body. */ }
    } else {
      await response.body?.cancel().catch(() => {});
    }
    if ([401, 403, 404].includes(response.status) || reason === 'not_configured') throw failure('DIRECTORY_CONFIG', 'Directory rejected credentials or peer');
    if (reason === 'directory_too_large') throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    throw failure('DIRECTORY_UNAVAILABLE', 'Directory unavailable');
  }
  async function list(): Promise<DirectoryBranch[]> {
    const response = await fetch(endpoint, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) await parseErrorResponse(response);
    if (!response.body || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      await response.body?.cancel().catch(() => {});
      throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    }
    const body = await readBounded(response, MAX_BYTES);
    let payload: unknown;
    try { payload = JSON.parse(body); }
    catch { throw failure('DIRECTORY_INVALID', 'Invalid directory response'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).join(',') !== 'branches' ||
        !Array.isArray((payload as { branches?: unknown }).branches)) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    const records = (payload as { branches: unknown[] }).branches;
    if (records.length > 1000) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    const ids = new Set<string>();
    return records.map((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(',') !== 'code,id,name') throw failure('DIRECTORY_INVALID', 'Invalid directory response');
      const row = raw as Record<string, unknown>;
      if (typeof row.id !== 'string' || !ID.test(row.id) || ids.has(row.id) ||
          typeof row.name !== 'string' || !row.name.trim() || row.name.length > 100 ||
          typeof row.code !== 'string' || !row.code.trim() || row.code.length > 10) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
      ids.add(row.id);
      return { id: row.id, name: row.name, code: row.code };
    });
  }
  async function recipientEligible(branchId: string, phone: string): Promise<boolean> {
    if (!ID.test(branchId) || !/^\d{7,15}$/.test(phone)) throw failure('DIRECTORY_INVALID', 'Invalid eligibility request');
    const response = await fetch(eligibilityEndpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ branch_id: branchId, phone }),
      redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) await parseErrorResponse(response);
    if (!response.body || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    const payload = JSON.parse(await readBounded(response, 1024)) as { eligible?: unknown };
    if (!payload || typeof payload !== 'object' || Object.keys(payload).join(',') !== 'eligible' || typeof payload.eligible !== 'boolean') {
      throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    }
    return payload.eligible;
  }
  async function acknowledgeHistory(items: GatewayHistoryHandoffItem[]): Promise<GatewayHistoryAckItem[]> {
    if (items.length === 0) return [];
    const response = await fetch(historySyncEndpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ items }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) await parseErrorResponse(response);
    if (!response.body || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      await response.body?.cancel().catch(() => {});
      throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    }
    let payload: unknown;
    try { payload = JSON.parse(await readBounded(response, MAX_BYTES)); }
    catch { throw failure('DIRECTORY_INVALID', 'Invalid directory response'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).join(',') !== 'acked' ||
        !Array.isArray((payload as { acked?: unknown }).acked)) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    const acked = (payload as { acked: unknown[] }).acked;
    if (acked.length > items.length) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
    const requested = new Map(items.map((item) => [`${item.branch_id}:${item.id}`, item.version]));
    const seen = new Set<string>();
    return acked.map((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(',') !== 'branch_id,id,outcome,retain_until,version') {
        throw failure('DIRECTORY_INVALID', 'Invalid directory response');
      }
      const row = raw as Record<string, unknown>;
      if (typeof row.id !== 'string' || !ID.test(row.id) || typeof row.branch_id !== 'string' || !ID.test(row.branch_id) ||
          !Number.isSafeInteger(row.version) || (row.version as number) < 1 ||
          (row.outcome !== 'saved' && row.outcome !== 'not_found') ||
          (row.outcome === 'saved' && (!Number.isSafeInteger(row.retain_until) || (row.retain_until as number) < 0)) ||
          (row.outcome === 'not_found' && row.retain_until !== null)) {
        throw failure('DIRECTORY_INVALID', 'Invalid directory response');
      }
      const key = `${row.branch_id}:${row.id}`;
      if (requested.get(key) !== row.version || seen.has(key)) throw failure('DIRECTORY_INVALID', 'Invalid directory response');
      seen.add(key);
      return {
        id: row.id,
        branch_id: row.branch_id,
        version: row.version as number,
        outcome: row.outcome,
        retain_until: row.retain_until as number | null,
      };
    });
  }
  return { list, async find(id) { return (await list()).find((branch) => branch.id === id); }, recipientEligible, acknowledgeHistory };
}
