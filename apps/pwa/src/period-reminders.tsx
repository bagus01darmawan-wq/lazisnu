import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { formatPeriod } from './period-controls.tsx';

const dateLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'long' });

export function PeriodReminders({ account, period, revision, onSetoran }: {
  account: string;
  period: string;
  revision: number;
  onSetoran: () => void;
}) {
  const [reminders, setReminders] = useState<Awaited<ReturnType<typeof api.periodReminders>>>();
  useEffect(() => {
    let active = true;
    setReminders(undefined);
    void api.periodReminders(account, period).then(result => {
      if (active) setReminders(result);
    }).catch(() => {
      if (active) setReminders({ incomplete: true, waitingFor: undefined, calendar: undefined });
    });
    return () => { active = false; };
  }, [account, period, revision]);

  if (!reminders) return null;
  const { calendar, waitingFor, incomplete } = reminders;
  return (
    <section className="panel" aria-label={'Pengingat periode ' + formatPeriod(period)}>
      <h2>Pengingat {formatPeriod(period)}</h2>
      {calendar && (
        <>
          <p>{calendar.period_status === 'TOLERANCE'
            ? 'Masa toleransi · sampai ' + dateLabel.format(Date.parse(calendar.tolerance_end)) + ' (' + calendar.days_to_lock + ' hari lagi)'
            : calendar.period_status === 'LOCKED'
              ? 'Jadwal toleransi berakhir pada ' + dateLabel.format(Date.parse(calendar.tolerance_end))
              : 'Jadwal penjemputan sampai ' + dateLabel.format(Date.parse(calendar.due_date))}
          </p>
          <p className="muted">Tanggal ini pengingat. Status tugas dan setoran mengikuti server.</p>
        </>
      )}
      {waitingFor && (
        <>
          <p>{waitingFor === 'PPK' ? 'Setoran menunggu tanda tangan petugas.' : 'Setoran menunggu tanda tangan Bendahara Ranting.'}</p>
          <button className="secondary" type="button" onClick={onSetoran}>Buka setoran</button>
        </>
      )}
      {incomplete && <p className="muted">Sebagian pengingat belum tersedia. Perbarui dari server saat terhubung.</p>}
    </section>
  );
}
