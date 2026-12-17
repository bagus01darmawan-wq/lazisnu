import type { PwaRole, Task } from './domain.ts';

export function matchesTask(task: Pick<Task, 'id' | 'can_id'>, response?: { assignment_id: string; can_id: string }) {
  return response?.assignment_id === task.id && response.can_id === task.can_id;
}

// A route/task/connection change cleans up the previous subscription. A late
// response is discarded even if the request already reached the server.
export function readOnline<T>(online: boolean, load: () => Promise<T>, accept: (data: T) => void, reject: (error: unknown) => void) {
  let active = online;
  if (online) void load().then(data => { if (active) accept(data); }, error => { if (active) reject(error); });
  return () => { active = false; };
}

export function signatureReminder(role: PwaRole, displayed: string, serverPeriod: string,
  awaiting: { period: string; waiting_for: string }[]) {
  if (displayed !== serverPeriod) return undefined;
  const who = role === 'PETUGAS' ? 'PPK' : role === 'STAF_KEUANGAN' ? 'BENDAHARA_RANTING' : undefined;
  return who && awaiting.some(item => item.period === displayed && item.waiting_for === who) ? who : undefined;
}
