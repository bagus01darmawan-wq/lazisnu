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
  /** Laporkan status kesiapan secara terpisah dari status koneksi. */
  onStatus?: (status: string, detail?: Record<string, unknown>) => void;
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
    function abort() { clearTimeout(timer); resolve(); }
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
  });
}

async function waitForDirectory(directory: BranchDirectory, options: ReconnectOptions): Promise<WaitResult> {
  const deadline = Date.now() + (options.timeoutMs ?? 90_000);
  const pause = options.sleep ?? sleep;
  let attempts = 0;
  for (;;) {
    if (options.signal?.aborted) return { ok: false, status: 'cancelled', attempts };
    try {
      await directory.list();
      return { ok: true, status: 'ready', attempts };
    } catch (error) {
      // Token tidak sah, peer bukan loopback, atau respons rusak tidak akan
      // membaik dengan retry cepat; laporkan sebagai konfigurasi, bukan gangguan.
      if (isPermanent(error)) return { ok: false, status: 'configuration_error', attempts };
      attempts += 1;
      const remaining = deadline - Date.now();
      if (remaining <= 0) return { ok: false, status: 'not_ready', attempts };
      const delay = Math.min(DELAYS[Math.min(attempts - 1, DELAYS.length - 1)], remaining);
      await pause(delay, options.signal);
    }
  }
}

// Explicit opt-in for sessions outside branch mappings.
export async function recoverEligibleSessions(store: Store, manager: Manager) {
  const { candidates, blocked } = await store.listRecovery();
  let started = 0;
  let failed = 0;
  for (const id of candidates) {
    try { await manager.start(id, { automatic: true, resumeLinked: true }); started += 1; }
    catch { failed += 1; }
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
  for (const entry of candidates) {
    if (options.signal?.aborted) { skipped += 1; continue; }
    try {
      if (!await directory.find(entry.branch)) { skipped += 1; continue; }
      // manager.start rechecks eligibility and refuses a second socket for an
      // already connecting/connected session.
      await manager.start(entry.id, { resumeLinked: true, mapped: { branch: entry.branch, slot: entry.slot } });
      started += 1;
    } catch { failed += 1; }
  }
  return {
    candidates: candidates.length,
    started,
    failed,
    ...(wait ? { status: wait.status, waits: wait.attempts, skipped } : {}),
  };
}
