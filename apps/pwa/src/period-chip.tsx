import type { PeriodInfo } from './api.ts';
import { formatPeriod } from './period-controls.tsx';

function toleranceChip(info: PeriodInfo) {
  if (info.period_status === 'LOCKED') return { label: 'Dikunci', tone: 'offline' };
  if (info.in_tolerance || info.period_status === 'TOLERANCE') {
    return { label: `Toleransi ${formatPeriod(info.period)}`, tone: 'warning' };
  }
  return null;
}

function countdownText(info: PeriodInfo) {
  if (info.period_status === 'LOCKED') return `Periode ${formatPeriod(info.period)} dikunci`;
  const daysToLock = info.days_to_lock ?? 0;
  const daysToDue = info.days_to_due ?? 0;
  if (info.in_tolerance || info.period_status === 'TOLERANCE' || daysToDue <= 0) {
    return `Perpanjangan penjemputan: sisa ${daysToLock} hari`;
  }
  return `Sisa ${daysToDue} hari penjemputan`;
}

export function PeriodChip({ info, compact = false, onDark = false }: {
  info?: PeriodInfo | null;
  compact?: boolean;
  onDark?: boolean;
}) {
  if (!info) return null;
  const chip = toleranceChip(info);
  return (
    <span className={'period-chip-wrap' + (onDark ? ' on-dark' : '')}>
      {chip && <span className={'status-badge ' + chip.tone}>{chip.label}</span>}
      {!compact && <span className="period-countdown">{countdownText(info)}</span>}
    </span>
  );
}
