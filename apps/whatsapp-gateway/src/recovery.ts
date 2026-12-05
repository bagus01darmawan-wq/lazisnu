import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';

type Store = Awaited<ReturnType<typeof openSessionStore>>;
type Manager = ReturnType<typeof createConnectionManager>;

export interface ReconnectOptions {
  /** Batalkan penantian/sambungan saat proses shutdown. */
  signal?: AbortSignal;
  /** Tunggu direktori siap sebelum menyambung sesi terpetakan. */
  waitForDirectory?: boolean;
  /** Batas total penantian direktori (default 90 detik). */
  timeoutMs?: number;
  /** Injeksi jeda untuk tes; tidak memakai koneksi WhatsApp nyata. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Jam untuk tes batas waktu tanpa menunggu. */
  now?: () => number;
  /** Laporkan status kesiapan secara terpisah dari status koneksi. */
  onStatus?: (status: string, detail?: Record<string, unknown>) => void;
  /** Laporkan setiap putaran reconnect di latar belakang. */
  onCycle?: (result: ReconnectResult) => void;
}

type WaitResult = { ok: boolean; status: string; attempts: number };
export type ReconnectResult = { candidates: number; started: number; failed: number; status?: string; waits?: number; skipped?: number };
const DELAYS = [1_000, 2_000, 4_000, 8_000, 30_000];

function isPermanent(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'DIRECTORY_CONFIG' || code === 'DIRECTORY_INVALID';
}

async function sleep(ms: number, signal?: AbortSignal) {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    function abort() { clearTimeout(timer); signal?.removeEventListener('abort', abort); resolve(); }
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
}

async function waitForDirectory(directory: BranchDirectory, options: ReconnectOptions): Promise<WaitResult> {
  const now = options.now ?? Date.now;
  const deadline = now() + (options.timeoutMs ?? 90_000);
  const pause = options.sleep ?? sleep;
  let attempts = 0;
  for (;;) {
    if (options.signal?.aborted) return { ok: false, status: 'cancelled', attempts };
    try {
      await directory.list();
      if (options.signal?.aborted) return { ok: false, status: 'cancelled', attempts };
      return { ok: true, status: 'ready', attempts };
    } catch (error) {
      if (options.signal?.aborted) return { ok: false, status: 'cancelled', attempts };
      // Token tidak sah, peer bukan loopback, atau respons rusak tidak akan
      // membaik dengan retry cepat; laporkan sebagai konfigurasi, bukan gangguan.
      if (isPermanent(error)) return { ok: false, status: 'configuration_error', attempts };
      attempts += 1;
      const remaining = deadline - now();
      if (remaining <= 0) return { ok: false, status: 'not_ready', attempts };
      const delay = Math.min(DELAYS[Math.min(attempts - 1, DELAYS.length - 1)], remaining);
      await pause(delay, options.signal);
    }
  }
}

async function startWithCancellation(manager: Manager, id: string, options: Parameters<Manager['start']>[1], signal?: AbortSignal) {
  const abort = () => { void manager.stop(id).catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    if (signal?.aborted) throw new Error('Recovery cancelled');
    await manager.start(id, options);
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

// Explicit opt-in for sessions outside branch mappings.
export async function recoverEligibleSessions(store: Store, manager: Manager, { signal }: { signal?: AbortSignal } = {}) {
  const { candidates, blocked } = await store.listRecovery();
  let started = 0;
  let failed = 0;
  for (const id of candidates) {
    if (signal?.aborted) break;
    try {
      await startWithCancellation(manager, id, { automatic: true, resumeLinked: true }, signal);
      if (signal?.aborted) break;
      started += 1;
    } catch {
      if (signal?.aborted) break;
      failed += 1;
    }
  }
  return { candidates: candidates.length, started, failed, blocked };
}

// Restore mapped, linked numbers once at startup. The store re-reads the
// mapping on every call and the manager prevents duplicate sockets, including
// for sessions that still carry a marker from a previous process.
export async function reconnectMappedSessions(store: Store, manager: Manager, directory: BranchDirectory, options: ReconnectOptions = {}): Promise<ReconnectResult> {
  let wait: WaitResult | undefined;
  if (options.waitForDirectory) {
    wait = await waitForDirectory(directory, options);
    options.onStatus?.(wait.status, { attempts: wait.attempts });
    if (!wait.ok) {
      return { candidates: 0, started: 0, failed: 0, status: wait.status, waits: wait.attempts };
    }
  }

  // Re-read mappings on every attempt; entries removed while waiting are gone.
  const candidates = await store.listMappedLinkedSessions();
  let started = 0; let failed = 0; let skipped = 0;
  let status = wait?.status;
  for (const entry of candidates) {
    if (options.signal?.aborted) { status = 'cancelled'; skipped += 1; break; }
    let branch;
    try {
      branch = await directory.find(entry.branch);
    } catch (error) {
      if (options.signal?.aborted) { status = 'cancelled'; skipped += 1; break; }
      failed += 1;
      if (wait) status = isPermanent(error) ? 'configuration_error' : 'not_ready';
      if (status === 'configuration_error') break;
      continue;
    }
    if (options.signal?.aborted) { status = 'cancelled'; skipped += 1; break; }
    if (!branch) { skipped += 1; continue; }
    if (wait && manager.status(entry.id) !== 'disconnected') { skipped += 1; continue; }
    try {
      // manager.start rechecks eligibility and refuses a second socket for an
      // already connecting/connected session.
      await startWithCancellation(manager, entry.id, { resumeLinked: true, mapped: { branch: entry.branch, slot: entry.slot } }, options.signal);
      if (options.signal?.aborted) { status = 'cancelled'; skipped += 1; break; }
      started += 1;
    } catch {
      if (options.signal?.aborted) { status = 'cancelled'; skipped += 1; break; }
      failed += 1;
    }
  }
  return {
    candidates: candidates.length,
    started,
    failed,
    ...(wait ? { status, waits: wait.attempts, skipped } : {}),
  };
}

// A bounded startup cycle must not become a permanent outage: retry transient
// directory failures in the background, with a capped delay and fresh mapping.
export async function superviseMappedReconnect(store: Store, manager: Manager, directory: BranchDirectory, options: ReconnectOptions = {}): Promise<ReconnectResult> {
  const pause = options.sleep ?? sleep;
  let retries = 0;
  for (;;) {
    const result = await reconnectMappedSessions(store, manager, directory, { ...options, waitForDirectory: true });
    options.onCycle?.(result);
    if (result.status !== 'not_ready' || options.signal?.aborted) return result;
    await pause(DELAYS[Math.min(retries, DELAYS.length - 1)], options.signal);
    retries += 1;
  }
}
