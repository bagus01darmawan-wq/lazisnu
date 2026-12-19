export type StatusTone = 'success' | 'pending' | 'offline' | 'syncing' | 'corrected' | 'warning' | 'error';

export function StatusBadge({ tone, label }: { tone: StatusTone; label: string }) {
  return <span className={'status-badge ' + tone}>{label}</span>;
}
