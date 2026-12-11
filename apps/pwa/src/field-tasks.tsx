import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { OnlineTaskCanDetails } from './can-details.tsx';
import { api } from './api.ts';
import type { ConditionProposal } from './api.ts';
import { failureMessage, skipReasons, time, visitOutcomes } from './domain.ts';
import type { SkipReason, Task, VisitOutcome } from './domain.ts';

export function TaskContext({ task }: { task: Task }) {
  return (
    <div className="task-context">
      <strong>{task.owner_name}</strong>
      <span>{[task.dukuh_name, task.period].filter(Boolean).join(' · ')}</span>
      <span className="code">{task.qr_code}</span>
    </div>
  );
}

const proposalStatuses = {
  PENDING: { label: 'Menunggu persetujuan admin', tone: 'queued' },
  APPROVED: { label: 'Disetujui admin', tone: 'synced' },
  REJECTED: { label: 'Ditolak admin', tone: 'review' },
};

const conditionLabels: Record<string, string> = {
  AKTIF: 'Aktif',
  BAIK: 'Baik',
  NON_AKTIF: 'Nonaktif',
  RUSAK: 'Rusak',
  HILANG: 'Hilang',
  DIKEMBALIKAN: 'Dikembalikan',
};

function conditionLabel(value: string) {
  return Object.hasOwn(conditionLabels, value) ? conditionLabels[value] : value;
}

function ProposalStatus({ account, task, online }: { account: string; task: Task; online: boolean }) {
  const [proposal, setProposal] = useState<ConditionProposal | null>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!online) return;
    let active = true;
    setProposal(undefined);
    setError('');
    void api.proposalStatus(account, task).then(result => {
      if (active) setProposal(result);
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    });
    return () => { active = false; };
  }, [account, task, online, revision]);

  const status = proposal ? proposalStatuses[proposal.status] : undefined;
  return (
    <section className="proposal-status" aria-labelledby="proposal-status-title">
      <h2 id="proposal-status-title">Usulan perubahan kondisi</h2>
      {!online ? <p className="muted">Sambungkan internet untuk melihat status usulan.</p>
        : error ? (
          <>
            <p className="muted" role="status">{error}</p>
            <button className="link compact" type="button" onClick={() => setRevision(value => value + 1)}>
              Muat ulang status
            </button>
          </>
        ) : proposal === undefined ? <p className="muted" role="status">Memuat status usulan…</p>
          : !proposal ? <p className="muted">Belum ada usulan untuk kaleng ini.</p>
            : (
              <>
                <p className={'status ' + (status?.tone ?? 'queued')}>{status?.label ?? proposal.status}</p>
                <dl className="amount-list">
                  <div><dt>Perubahan</dt><dd>{conditionLabel(proposal.from_condition)} → {conditionLabel(proposal.to_condition)}</dd></div>
                  <div><dt>Diajukan</dt><dd>{time.format(Date.parse(proposal.created_at))}</dd></div>
                  {proposal.decided_at && <div><dt>Diputuskan</dt><dd>{time.format(Date.parse(proposal.decided_at))}</dd></div>}
                </dl>
                {proposal.action_label && <p className="muted">{proposal.action_label}</p>}
              </>
            )}
    </section>
  );
}

export function TaskDetail({ account, task, online, onBack, onCollect, onVisit, onSkip }: {
  account: string;
  task: Task;
  online: boolean;
  onBack: () => void;
  onCollect: () => void;
  onVisit: (outcome: VisitOutcome) => Promise<void>;
  onSkip: (reason: SkipReason, notes: string) => Promise<void>;
}) {
  const [skip, setSkip] = useState(false);
  const [reason, setReason] = useState<SkipReason | ''>('');
  const [notes, setNotes] = useState('');
  const [outcome, setOutcome] = useState<VisitOutcome | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const visit = task.kind === 'VISIT';

  async function submit(event: FormEvent) {
    event.preventDefault();
    const action = visit
      ? outcome && (() => onVisit(outcome))
      : task.updated_at && reason && (() => onSkip(reason, notes.trim()));
    if (!action || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="field-task-title">
      <button className="link back" type="button" disabled={busy} onClick={() => {
        if (skip) {
          setSkip(false);
          setError('');
        } else onBack();
      }}>‹ Kembali</button>
      <h1 id="field-task-title">{visit ? 'Kunjungan kaleng nonaktif' : skip ? 'Tandai tidak dijemput' : 'Detail penjemputan'}</h1>
      <TaskContext task={task} />
      {!skip && (online ? <OnlineTaskCanDetails account={account} task={task} />
        : <p className="muted">Kontak, alamat, dan penjemputan terakhir hanya tersedia saat terhubung.</p>)}
      {!skip && <ProposalStatus account={account} task={task} online={online} />}
      {visit ? (
        <div className="field-actions">
          <button className="primary" type="button" disabled={busy} onClick={onCollect}>Catat kaleng isi</button>
          <form className="form" onSubmit={submit}>
            <label htmlFor="visit-outcome">Hasil kunjungan tanpa nominal</label>
            <select id="visit-outcome" value={outcome} required disabled={busy}
              onChange={event => setOutcome(event.target.value as VisitOutcome | '')}>
              <option value="">Pilih hasil</option>
              {Object.entries(visitOutcomes).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
            {outcome === 'DIKEMBALIKAN' && <p className="muted">Hasil ini menutup tugas aktif untuk kaleng yang dikembalikan.</p>}
            <button className="secondary" type="submit" disabled={busy || !outcome}>
              {busy ? 'Menyimpan…' : 'Simpan hasil kunjungan'}
            </button>
          </form>
        </div>
      ) : skip ? (
        <form className="form" onSubmit={submit}>
          <label htmlFor="skip-reason">Alasan tidak dijemput</label>
          <select id="skip-reason" value={reason} required disabled={busy}
            onChange={event => setReason(event.target.value as SkipReason | '')}>
            <option value="">Pilih alasan</option>
            {Object.entries(skipReasons).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
          <label htmlFor="skip-notes">Catatan (opsional)</label>
          <textarea id="skip-notes" maxLength={255} rows={3} value={notes} disabled={busy}
            onChange={event => setNotes(event.target.value)} />
          <button className="primary" type="submit" disabled={busy || !reason || !task.updated_at}>
            {busy ? 'Menyimpan…' : 'Tandai tidak dijemput'}
          </button>
          {!task.updated_at ? <p className="muted">Muat ulang daftar tugas dengan koneksi aktif sebelum mencatat.</p>
            : !online && <p className="muted">Disimpan di perangkat dan dikirim saat kembali terhubung.</p>}
        </form>
      ) : (
        <div className="field-actions">
          <button className="primary" type="button" onClick={onCollect}>Catat penjemputan</button>
          <button className="secondary" type="button" onClick={() => setSkip(true)}>Tidak dijemput</button>
        </div>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
    </section>
  );
}

export function PeriodCompletion({ period, enabled, busy, onClose }: {
  period: string;
  enabled: boolean;
  busy: boolean;
  onClose: () => Promise<void>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  async function complete() {
    setError('');
    try {
      await onClose();
      setConfirm(false);
    } catch (failure) {
      setError(failureMessage(failure));
    }
  }

  if (!confirm) return (
    <button className="secondary after-list" type="button" disabled={!enabled || busy} onClick={() => setConfirm(true)}>
      Selesaikan periode
    </button>
  );
  return (
    <section className="panel after-list" aria-labelledby="complete-period-title">
      <h2 id="complete-period-title">Selesaikan periode {period}?</h2>
      <p className="muted">Server akan menandai sisa tugas aktif pada periode ini dan periode yang lebih lama sebagai tidak dijemput.</p>
      <div className="field-actions">
        <button className="primary" type="button" disabled={!enabled || busy} onClick={() => void complete()}>
          {busy ? 'Memproses…' : 'Ya, selesaikan periode'}
        </button>
        <button className="secondary" type="button" disabled={busy} onClick={() => { setConfirm(false); setError(''); }}>Batal</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
    </section>
  );
}
