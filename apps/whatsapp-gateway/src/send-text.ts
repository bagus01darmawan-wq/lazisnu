import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';
import type { createMessageQueue } from './message-queue.js';

type Store = Awaited<ReturnType<typeof openSessionStore>>;
type Manager = ReturnType<typeof createConnectionManager>;
type SendResult = 'submitted' | 'unknown' | 'unavailable' | 'busy';
type AuthorizeStart = (start: () => Promise<SendResult>) => Promise<{ pending: Promise<SendResult> }>;
type AuthorizeMutation = (work: () => Promise<void>) => Promise<void>;
const activeBranches = new WeakMap<Store, Set<string>>();
export function reserveBranch(store: Store, branch: string): (() => void) | undefined {
  let active = activeBranches.get(store); if (!active) { active = new Set(); activeBranches.set(store, active); }
  if (active.has(branch)) return undefined;
  active.add(branch); return () => { active!.delete(branch); };
}
const BRANCH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// GW-09: kunci status berhenti dinormalisasi 62 seperti pada message-queue.
function normalizeStopPhone(phone: string): string | undefined {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return undefined;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits.startsWith('62') ? digits : `62${digits}`;
  return /^\d{7,15}$/.test(normalized) ? normalized : undefined;
}
export function validTextRequest(branch: string, body: unknown): body is { phone: string; text: string } {
  if (!BRANCH_ID.test(branch) || !body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join(',') !== 'phone,text') return false;
  const { phone, text } = body as { phone: unknown; text: unknown };
  return typeof phone === 'string' && /^[1-9]\d{7,14}$/.test(phone) && typeof text === 'string' && !!text.trim() && Buffer.byteLength(text) <= 512;
}

/**
 * Jalur direct sinkron untuk uji/dashboard: satu percobaan per pengirim
 * (utama, lalu cadangan bila tersedia dan sesuai aturan di bawah) tanpa
 * siklus retry antrean. Notifikasi pemilik memakai message-queue.
 * Failover di sini tidak pernah menukar slot utama/cadangan.
 */
export async function sendBranchText(store: Store, manager: Manager | undefined, directory: BranchDirectory | undefined, branch: string, input: { phone: string; text: string }, authorizeStart?: AuthorizeStart, actor = 'service', authorizeMutation?: AuthorizeMutation, queue?: ReturnType<typeof createMessageQueue>) {
  if (!validTextRequest(branch, input)) return { result: 'invalid_request' as const };
  if (!manager || manager.isFenced()) return { result: 'connections_disabled' as const };
  if (!directory) return { result: 'directory_unavailable' as const };
  const release = reserveBranch(store, branch);
  if (!release) return { result: 'busy' as const };
  try {
  try { if (!await directory.find(branch)) return { result: 'branch_not_found' as const }; }
  catch { return { result: 'directory_unavailable' as const }; }
  const initial = await store.getBranchMappingVersion(branch); const { mapping } = initial;
  if (!mapping.primary && !mapping.backup) return { result: 'primary_unavailable' as const };
  const stopPhone = normalizeStopPhone(input.phone);
  if (stopPhone) {
    const stopRecord = await store.getRecipientStop?.(branch, stopPhone).catch(() => undefined);
    if (stopRecord?.stopped) return { result: 'stopped' as const };
  }
  const eligible = async (id: string) => {
    const link = await store.getLinkStatus(id);
    return link.registered && link.structurally_linked && !link.retired && manager.status(id) === 'connected';
  };
  let trackedId: string | undefined;
  const trackedResult = () => trackedId ? { request_id: trackedId } : {};
  const attempt = async (id: string) => {
    const tracked = queue ? await queue.beginDirect(branch, input, id, trackedId) : undefined;
    if (tracked) trackedId = tracked.id;
    if (tracked && !tracked.attempt) return 'submitted' as const;
    const current = await store.getBranchMappingVersion(branch);
    if (current.revision !== initial.revision || ![current.mapping.primary, current.mapping.backup].includes(id) || !await eligible(id)) {
      if (tracked?.attempt) await queue!.finishDirect(tracked.id, tracked.attempt.id, 'unavailable');
      return 'unavailable' as const;
    }
    const start = () => manager.sendText(id, input.phone, input.text, tracked?.attempt ? (outcome) => { void queue!.lateDirect(tracked.id, tracked.attempt!.id, outcome).catch(() => {}); } : undefined, tracked?.attempt?.messageId);
    try {
      const pending = authorizeStart ? (await authorizeStart(start)).pending : start();
      const result = await pending;
      if (tracked?.attempt) await queue!.finishDirect(tracked.id, tracked.attempt.id, result);
      return result;
    } catch (error) {
      if (tracked?.attempt) await queue!.finishDirect(tracked.id, tracked.attempt.id, 'unavailable');
      throw error;
    }
  };
  const selectBackup = async () => {
    if (!mapping.backup || !await eligible(mapping.backup)) return 'unavailable' as const;
    try { if (!await directory.find(branch)) return 'branch_not_found' as const; }
    catch { return 'directory_unavailable' as const; }
    const current = await store.getBranchMappingVersion(branch);
    if (current.revision !== initial.revision || current.mapping.primary !== mapping.primary || current.mapping.backup !== mapping.backup) return 'mapping_stale' as const;
    if (!await eligible(mapping.backup)) return 'unavailable' as const;
    return 'available' as const;
  };
  let primaryAvailable = mapping.primary ? await eligible(mapping.primary) : false;
  if ((await store.getBranchMappingVersion(branch)).revision !== initial.revision) return { result: 'mapping_stale' as const };
  let previousUnknown = false;
  if (primaryAvailable && mapping.primary) {
    const result = await attempt(mapping.primary);
    if (result === 'submitted' || result === 'busy') return { result, ...trackedResult() };
    if (result === 'unknown') previousUnknown = true;
    primaryAvailable = manager.status(mapping.primary) === 'connected';
    if (primaryAvailable) return { result, ...trackedResult() };
  }
  const selected = await selectBackup();
  if (selected !== 'available') return previousUnknown ? { result: 'unknown' as const, previous_unknown: true, ...trackedResult() } : { result: selected === 'unavailable' ? 'primary_unavailable' as const : selected, ...trackedResult() };
  if (stopPhone) {
    const stopRecord = await store.getRecipientStop?.(branch, stopPhone).catch(() => undefined);
    if (stopRecord?.stopped) return previousUnknown ? { result: 'unknown' as const, previous_unknown: true, ...trackedResult() } : { result: 'stopped' as const, ...trackedResult() };
  }
  const result = await attempt(mapping.backup!);
  return { result: previousUnknown && (result === 'unavailable' || result === 'busy') ? 'unknown' as const : result, used_backup: true, ...(previousUnknown ? { previous_unknown: true } : {}), ...trackedResult() };
  } finally { release(); }
}

export function sendHttpStatus(result: string) {
  if (result === 'submitted') return 200;
  if (result === 'unknown') return 202;
  if (result === 'invalid_request') return 400;
  if (result === 'branch_not_found') return 404;
  if (result === 'busy' || result === 'mapping_stale' || result === 'mapping_conflict' || result === 'primary_unavailable' || result === 'unavailable' || result === 'stopped') return 409;
  return 503;
}
