import {Task} from '@lazisnu/shared-types';
import {QueuedAction} from './actionQueue';
import {taskCache} from './tasks';

type QueuedVisitAction = Extract<QueuedAction, {kind: 'VISIT'}>;
type UncollectedAction = Extract<QueuedAction, {kind: 'SKIP'}> | QueuedVisitAction;

function isUncollectedAction(action: QueuedAction): action is UncollectedAction {
  return (
    action.kind === 'SKIP' || (action.kind === 'VISIT' && action.outcome === 'TIDAK_DIKUNJUNGI')
  );
}

function assignmentIdOf(action: UncollectedAction): string | undefined {
  return action.assignment_id;
}

/**
 * Susun daftar "Tidak Dijemput" untuk mode offline: daftar terakhir dari
 * server (yang tetap tampil) ditambah aksi skip yang masih menunggu replay
 * di perangkat — dedupe berdasarkan assignment id. Stub tampilan saja:
 * kartu Riwayat hanya memakai owner_name, qr_code, dan skip_reason_code.
 */
export function composeUncollectedOffline(
  prev: Task[],
  queue: QueuedAction[],
  options?: {displayPeriod?: string; lookupTask?: (assignmentId: string) => Task | null},
): Task[] {
  const pendingActions = queue.filter(isUncollectedAction);
  if (pendingActions.length === 0) {
    return prev;
  }
  const lookupTask =
    options?.lookupTask ??
    ((assignmentId: string) => {
      try {
        return (
          taskCache.getTasks('ACTIVE').find(task => task.id === assignmentId) ??
          taskCache.getTasks('COMPLETED').find(task => task.id === assignmentId) ??
          null
        );
      } catch {
        // Storage belum siap (mis. unit test/boot) — pakai fallback periode.
        return null;
      }
    });
  const known = new Set(prev.map(task => task.id));
  const additions: Task[] = pendingActions
    .map(action => ({action, assignmentId: assignmentIdOf(action)}))
    .filter(
      (entry): entry is {action: UncollectedAction; assignmentId: string} =>
        !!entry.assignmentId && !known.has(entry.assignmentId),
    )
    .map(({action, assignmentId}) => {
      const cached = lookupTask(assignmentId);
      return {
        id: assignmentId,
        can_id: action.can_id ?? '',
        qr_code: action.qr_code ?? '',
        owner_name: action.owner_name || action.qr_code || 'Kaleng (offline)',
        owner_whatsapp: '',
        owner_address: '',
        dukuh_name: cached?.dukuh_name,
        rt: cached?.rt,
        rw: cached?.rw,
        status: 'UNCOLLECTED' as Task['status'],
        assigned_at: action.created_at,
        // Periode assignment, bukan bulan aksi di perangkat.
        period:
          action.period ??
          cached?.period ??
          options?.displayPeriod ??
          action.created_at.slice(0, 7),
        skip_reason_code: action.reason_code ?? null,
      };
    });
  if (additions.length === 0) {
    return prev;
  }
  return [...prev, ...additions];
}
