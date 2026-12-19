import { useEffect, useState } from 'react';
import { api } from './api.ts';
import type { ConditionProposal } from './api.ts';
import { failureMessage, rupiah } from './domain.ts';
import type { CanDetails, PwaRole, Task } from './domain.ts';
import { readOnline } from './online-view.ts';
import { formatPeriod } from './period-controls.tsx';

const jakartaDate = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium' });
const date = (value: string) => Number.isFinite(Date.parse(value)) ? jakartaDate.format(Date.parse(value)) : '—';
const proposalStatus = { PENDING: 'Menunggu keputusan', APPROVED: 'Disetujui', REJECTED: 'Ditolak' };
const condition: Record<string, string> = {
  AKTIF: 'Aktif', NON_AKTIF: 'Masa jeda', RUSAK: 'Rusak', HILANG: 'Hilang', DIKEMBALIKAN: 'Dikembalikan',
};

function CanDetailsPanel({ account, task }: { account: string; task: Task }) {
  const [details, setDetails] = useState<CanDetails>();
  const [error, setError] = useState('');
  useEffect(() => readOnline(true, () => api.taskCanDetails(account, task), setDetails,
    failure => setError(failureMessage(failure))), [account, task]);
  return <div className="can-details">
    {error ? <p className="alert" role="alert">{error}</p> : !details ? <p role="status">Memuat informasi kaleng…</p> :
      <dl className="amount-list">
        <div><dt>Nomor HP / WhatsApp</dt><dd>{details.owner_whatsapp?.trim() || 'Belum tersedia'}</dd></div>
        <div><dt>Alamat</dt><dd>{[details.owner_address?.trim(), details.rt?.trim() && 'RT ' + details.rt.trim(),
          details.rw?.trim() && 'RW ' + details.rw.trim()].filter(Boolean).join(' · ') || 'Belum tersedia'}</dd></div>
        <div><dt>Penjemputan terakhir</dt><dd>{details.last_collection
          ? `${rupiah.format(details.last_collection.nominal)} · ${date(details.last_collection.date)}` : 'Belum tersedia'}</dd></div>
      </dl>}
  </div>;
}

export function TaskInformation({ account, task }: { account: string; task: Task }) {
  const [showDetails, setShowDetails] = useState(false);
  const [proposal, setProposal] = useState<ConditionProposal | null>();
  const [error, setError] = useState('');
  useEffect(() => readOnline(true, () => api.proposalStatus(account, task), setProposal, failure => setError(failureMessage(failure))), [account, task]);
  return <>
    <section className="proposal-status" aria-labelledby="task-proposal-title">
      <h2 id="task-proposal-title">Usulan perubahan kondisi</h2>
      {error ? <p className="muted">{error}</p> : proposal === undefined ? <p role="status">Memuat usulan…</p>
        : !proposal ? <p className="muted">Belum ada usulan.</p> : <>
          <p className="notice">{proposalStatus[proposal.status] ?? proposal.status} · {date(proposal.created_at)}</p>
          <p>{condition[proposal.from_condition] ?? proposal.from_condition} → {condition[proposal.to_condition] ?? proposal.to_condition}</p>
          {proposal.decided_at && <p>Diputuskan {date(proposal.decided_at)}</p>}
          {proposal.action_label && <p className="muted">{proposal.action_label}</p>}
        </>}
    </section>
    <button className="link" type="button" aria-expanded={showDetails} onClick={() => setShowDetails(value => !value)}>
      {showDetails ? 'Sembunyikan informasi kaleng' : 'Lihat informasi kaleng'}
    </button>
    {showDetails && <CanDetailsPanel account={account} task={task} />}
  </>;
}

export function PeriodReminders({ account, role, period, onSetoran }: {
  account: string; role: PwaRole; period: string; onSetoran?: () => void;
}) {
  const [reminder, setReminder] = useState<Awaited<ReturnType<typeof api.periodReminders>>>();
  useEffect(() => readOnline(true, () => api.periodReminders(account, role, period), setReminder,
    () => setReminder(undefined)), [account, role, period]);
  if (!reminder?.waitingFor && !reminder?.calendar) return null;
  const bannerText = reminder.waitingFor === 'PPK'
    ? 'BA periode aksi menunggu tanda tangan Anda sebagai PPK.'
    : 'BA periode aksi menunggu tanda tangan Keuangan Ranting.';
  const bannerBody = <>
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5m0 3h.01" />
    </svg>
    <span className="period-banner-text">
      <strong>Menunggu tanda tangan</strong>
      <span>{bannerText}</span>
    </span>
    {onSetoran && (
      <svg className="period-banner-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 5l7 7-7 7" />
      </svg>
    )}
  </>;
  return <section className="panel" aria-label="Pengingat periode aksi">
    <h2>Pengingat periode {formatPeriod(period)}</h2>
    {reminder.waitingFor && (onSetoran
      ? <button className="period-banner" type="button" onClick={onSetoran}>{bannerBody}</button>
      : <div className="period-banner">{bannerBody}</div>)}
    {reminder.calendar && <p className="muted">Jadwal penjemputan: {date(reminder.calendar.due_date)}. Masa toleransi kalender: hingga {date(reminder.calendar.tolerance_end)}. Jadwal ini hanya pengingat; status aksi dan setoran FINAL tetap mengikuti server.</p>}
  </section>;
}
