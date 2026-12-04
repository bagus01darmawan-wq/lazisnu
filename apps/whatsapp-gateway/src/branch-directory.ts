export type DirectoryBranch = { id: string; name: string; code: string };
export type BranchDirectory = { list(): Promise<DirectoryBranch[]>; find(id: string): Promise<DirectoryBranch | undefined> };
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MAX_BYTES = 256 * 1024;

// Deliberately permits only same-network-namespace loopback HTTP; container
// topologies need an explicitly reviewed secure transport before deployment.
export function createBranchDirectory(baseUrl: string, token: string): BranchDirectory {
  const base = new URL(baseUrl);
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || !base.port || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash || !TOKEN.test(token)) throw new Error('Invalid directory configuration');
  const endpoint = new URL('/v1/internal/whatsapp-gateway/branches', base);
  async function list(): Promise<DirectoryBranch[]> {
    const response = await fetch(endpoint, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (!response.ok || !response.body || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      await response.body?.cancel().catch(() => {});
      throw new Error('Directory unavailable');
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > MAX_BYTES) throw new Error('Directory response too large');
        chunks.push(part.value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    const payload: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).join(',') !== 'branches' ||
        !Array.isArray((payload as { branches?: unknown }).branches)) throw new Error('Invalid directory response');
    const records = (payload as { branches: unknown[] }).branches;
    if (records.length > 1000) throw new Error('Invalid directory response');
    const ids = new Set<string>();
    return records.map((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(',') !== 'code,id,name') throw new Error('Invalid directory response');
      const row = raw as Record<string, unknown>;
      if (typeof row.id !== 'string' || !ID.test(row.id) || ids.has(row.id) ||
          typeof row.name !== 'string' || !row.name.trim() || row.name.length > 100 ||
          typeof row.code !== 'string' || !row.code.trim() || row.code.length > 10) throw new Error('Invalid directory response');
      ids.add(row.id);
      return { id: row.id, name: row.name, code: row.code };
    });
  }
  return { list, async find(id) { return (await list()).find((branch) => branch.id === id); } };
}
