import { useEffect, useState } from 'react';

const monthNames = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const weekNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const dayMs = 86_400_000;

function jakartaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  return new Date(parts + 'T00:00:00Z');
}

export function RangeCalendar({ startDate, endDate, onChange, maxSpanDays = 366 }: {
  startDate: Date | null;
  endDate: Date | null;
  onChange: (start: Date | null, end: Date | null) => void;
  maxSpanDays?: number;
}) {
  const today = jakartaToday();
  const initial = endDate ?? startDate ?? today;
  const [viewYear, setViewYear] = useState(initial.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getUTCMonth());

  useEffect(() => {
    const focus = endDate ?? startDate;
    if (!focus) return;
    setViewYear(focus.getUTCFullYear());
    setViewMonth(focus.getUTCMonth());
  }, [startDate?.getTime(), endDate?.getTime()]);

  const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
  const nextMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 1));
  const canGoNext = nextMonth <= today;

  function shiftMonth(delta: number) {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    const monthStart = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth(), 1));
    if (delta > 0 && monthStart > today) return;
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  }

  function handleDayPress(day: number) {
    const tapped = new Date(Date.UTC(viewYear, viewMonth, day));
    if (tapped > today) return;
    if (!startDate || endDate) {
      onChange(tapped, null);
      return;
    }
    if (tapped < startDate) {
      onChange(tapped, null);
      return;
    }
    if (Math.round((tapped.getTime() - startDate.getTime()) / dayMs) > maxSpanDays) {
      onChange(tapped, null);
      return;
    }
    onChange(startDate, tapped);
  }

  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  return (
    <div className="range-calendar">
      <div className="calendar-header">
        <button type="button" className="calendar-nav" aria-label="Bulan sebelumnya" onClick={() => shiftMonth(-1)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <strong className="calendar-month">{monthNames[viewMonth]} {viewYear}</strong>
        <button type="button" className="calendar-nav" aria-label="Bulan berikutnya" disabled={!canGoNext} onClick={() => shiftMonth(1)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
      <div className="calendar-week" aria-hidden="true">
        {weekNames.map(name => <span key={name}>{name}</span>)}
      </div>
      <div className="calendar-grid">
        {cells.map((day, index) => {
          if (day === null) return <span key={`blank-${index}`} className="calendar-blank" aria-hidden="true" />;
          const date = new Date(Date.UTC(viewYear, viewMonth, day));
          const isFuture = date > today;
          const isEndpoint = (!!startDate && date.getTime() === startDate.getTime())
            || (!!endDate && date.getTime() === endDate.getTime());
          const inRange = !!startDate && !!endDate && date > startDate && date < endDate;
          const className = [
            'calendar-day',
            isFuture ? 'disabled' : '',
            isEndpoint ? 'endpoint' : '',
            inRange ? 'in-range' : '',
          ].filter(Boolean).join(' ');
          return (
            <button key={day} type="button" className={className} disabled={isFuture}
              aria-label={`${day} ${monthNames[viewMonth]} ${viewYear}`} aria-pressed={isEndpoint}
              onClick={() => handleDayPress(day)}>
              {day}
            </button>
          );
        })}
      </div>
      {(!startDate || !endDate) && <p className="calendar-hint">Pilih tanggal mulai, lalu tanggal akhir.</p>}
    </div>
  );
}
