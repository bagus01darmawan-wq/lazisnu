const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function formatPeriod(period: string) {
  return monthLabel.format(new Date(period + '-01T00:00:00Z'));
}

export function periodQuery(period: string) {
  const [year, month] = period.split('-');
  return new URLSearchParams({ year, month });
}

function shiftPeriod(period: string, delta: number) {
  const [year, month] = period.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  const result = shifted.getUTCFullYear() + '-' + String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return result >= '2020-01' && result <= '2100-12' ? result : null;
}

export function PeriodControls({ period, disabled, onChange }: {
  period: string; disabled: boolean; onChange: (period: string) => void;
}) {
  const previous = shiftPeriod(period, -1);
  const next = shiftPeriod(period, 1);
  return (
    <div className="period-controls" role="group" aria-label="Pilih periode">
      <button className="secondary" type="button" disabled={disabled || !previous} onClick={() => previous && onChange(previous)}>
        Periode sebelumnya
      </button>
      <button className="secondary" type="button" disabled={disabled || !next} onClick={() => next && onChange(next)}>
        Periode berikutnya
      </button>
    </div>
  );
}
