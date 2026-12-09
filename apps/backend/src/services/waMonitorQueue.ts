import type { Queue } from 'bullmq';

const MAX_SCAN = 10_000;
const MAX_DELETE = 1_000;

// Hapus hanya job standalone yang MASIH gagal dan milik ranting yang diizinkan.
// Pemeriksaan kondisi dan penghapusan dilakukan dalam satu operasi Redis;
// jangan gunakan queue.clean() yang membersihkan seluruh antrean global.
// Job yang memiliki parent, deduplikasi, repeat, dependency, atau lock dilewati.
const CLEAN_SCOPED_FAILED = `
local allowed = {}
for _, branch in ipairs(cjson.decode(ARGV[2])) do allowed[branch] = true end
local ids = cjson.decode(ARGV[3])
local removed = 0
for _, id in ipairs(ids) do
  local key = ARGV[1] .. id
  if redis.call('ZSCORE', KEYS[1], id)
    and redis.call('EXISTS', key .. ':lock') == 0
    and redis.call('EXISTS', key .. ':dependencies', key .. ':processed', key .. ':failed', key .. ':unsuccessful') == 0 then
    local fields = redis.call('HMGET', key, 'name', 'data', 'parentKey', 'deid', 'rjk')
    if fields[1] == 'send-notification' and not fields[3] and not fields[4] and not fields[5] then
      local ok, data = pcall(cjson.decode, fields[2] or '')
      if ok and type(data) == 'table' and type(data.branchId) == 'string' and allowed[data.branchId] then
        redis.call('ZREM', KEYS[1], id)
        redis.call('DEL', key, key .. ':logs')
        removed = removed + 1
      end
    end
  end
end
if removed > 0 then redis.call('XADD', KEYS[2], '*', 'event', 'cleaned', 'count', tostring(removed)) end
return removed
`;

export interface ScopedCleanupResult {
  removed: number;
  skipped: number;
  truncated: boolean;
}

export async function cleanScopedFailedJobs(queue: Queue, branchIds: string[]): Promise<ScopedCleanupResult> {
  if (branchIds.length === 0) return { removed: 0, skipped: 0, truncated: false };
  const allowed = new Set(branchIds);
  const failed = await queue.getFailed(0, MAX_SCAN);
  const inScope = failed.slice(0, MAX_SCAN).filter((job) =>
    typeof job.data?.branchId === 'string' && allowed.has(job.data.branchId),
  );
  const eligible = inScope.filter((job) => typeof job.id === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(job.id));
  const skippedUnsafe = inScope.length - eligible.length;
  const truncated = failed.length > MAX_SCAN || eligible.length > MAX_DELETE;
  const candidates = eligible.slice(0, MAX_DELETE);
  if (candidates.length === 0) return { removed: 0, skipped: skippedUnsafe, truncated };

  const client = await queue.getBackend().client;
  client.defineCommand('gw11CleanScopedFailedV1', { numberOfKeys: 2, lua: CLEAN_SCOPED_FAILED });
  const result = await client.runCommand('gw11CleanScopedFailedV1', [
    queue.toKey('failed'),
    queue.toKey('events'),
    queue.toKey(''),
    JSON.stringify([...allowed]),
    JSON.stringify(candidates.map((job) => job.id)),
  ]);
  const removed = Number(result);
  if (!Number.isSafeInteger(removed) || removed < 0 || removed > candidates.length) throw new Error('Invalid scoped cleanup result');
  return { removed, skipped: skippedUnsafe + candidates.length - removed, truncated };
}
