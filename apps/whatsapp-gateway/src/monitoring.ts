import { QUEUE_MAX_BYTES } from './session-store.js';
import type { openSessionStore } from './session-store.js';
import type { createConnectionManager } from './connection-manager.js';

export type MonitoringEnvironment = 'staging' | 'production';
type Store = Pick<Awaited<ReturnType<typeof openSessionStore>>, 'listMappedLinkedSessions' | 'getQueueMonitoringSnapshot'>;
type Manager = Pick<ReturnType<typeof createConnectionManager>, 'status' | 'isFenced'>;
const SLOTS = ['primary', 'backup'] as const;
const BRANCH = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function isMonitoringEnvironment(value: string | undefined): value is MonitoringEnvironment {
  return value === 'staging' || value === 'production';
}

/** Gateway-owned snapshot. Never export session identifiers, attempts, or message data. */
export async function renderGatewayMetrics(store: Store, environment: MonitoringEnvironment, manager: Manager | undefined, queueRunning: () => boolean) {
  const observedAt = Date.now();
  const { summary, fileBytes, oldestPendingAt } = await store.getQueueMonitoringSnapshot();
  const available = manager && !manager.isFenced();
  const linked = available ? await store.listMappedLinkedSessions({ includePaused: true }) : [];
  // The manager can fence itself while the store I/O is pending. Unknown does
  // not mean every session disconnected, so omit all branch samples in that case.
  const observable = !!(available && !manager.isFenced());
  const lines: string[] = [];
  const sample = (name: string, value: number, branch?: string, slot?: typeof SLOTS[number]) => {
    const labels = [`environment="${environment}"`];
    if (branch) labels.push(`branch="${branch}"`);
    if (slot) labels.push(`slot="${slot}"`);
    lines.push(`lazisnu_wa_gateway_${name}{${labels.join(',')}} ${value}`);
  };
  sample('snapshot_timestamp_seconds', observedAt / 1000);
  sample('sessions_observable', Number(observable));
  sample('queue_running', Number(queueRunning()));
  sample('queue_file_bytes', fileBytes);
  sample('queue_file_limit_bytes', QUEUE_MAX_BYTES);
  sample('queue_oldest_pending_seconds', oldestPendingAt === null ? 0 : Math.max(0, (Date.now() - oldestPendingAt) / 1000));
  for (const [name, count] of Object.entries(summary)) sample(name, count);

  if (observable) {
    const branches = new Map<string, Map<typeof SLOTS[number], boolean>>();
    for (const { branch, slot, id } of linked) {
      if (!BRANCH.test(branch)) throw new Error('Invalid metrics branch label');
      const state = branches.get(branch) ?? new Map<typeof SLOTS[number], boolean>();
      state.set(slot, manager.status(id) === 'connected');
      branches.set(branch, state);
    }
    for (const [branch, state] of branches) {
      let connected = 0;
      for (const slot of SLOTS) {
        const online = state.get(slot) === true;
        sample('slot_linked', Number(state.has(slot)), branch, slot);
        sample('slot_connected', Number(online), branch, slot);
        if (online) connected++;
      }
      sample('branch_connected', Number(connected > 0), branch);
      sample('branch_both_linked_offline', Number(state.size === 2 && connected === 0), branch);
    }
  }
  return `${lines.join('\n')}\n`;
}
