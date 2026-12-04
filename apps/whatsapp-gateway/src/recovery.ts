import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';
import type { BranchDirectory } from './branch-directory.js';

type Store = Awaited<ReturnType<typeof openSessionStore>>;
type Manager = ReturnType<typeof createConnectionManager>;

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

// Restore mapped, linked numbers once at startup; the store rechecks the
// mapping when reserving each session and the manager prevents duplicate sockets.
export async function reconnectMappedSessions(store: Store, manager: Manager, directory: BranchDirectory) {
  const candidates = await store.listMappedLinkedSessions();
  let started = 0; let failed = 0;
  for (const entry of candidates) {
    try {
      if (!await directory.find(entry.branch)) { failed += 1; continue; }
      await manager.start(entry.id, { resumeLinked: true, mapped: { branch: entry.branch, slot: entry.slot } });
      started += 1;
    } catch { failed += 1; }
  }
  return { candidates: candidates.length, started, failed };
}
