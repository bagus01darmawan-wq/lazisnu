import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { failureMessage, skipReasons, visitOutcomes } from './domain.ts';
import type { SkipReason, Task, VisitOutcome } from './domain.ts';
import { TaskInformation } from './field-information.tsx';

export function TaskContext({ task }: { task: Task }) {
  return (
    <div className="task-context">
      <strong>{task.owner_name}</strong>
      <span>{[task.dukuh_name, task.period].filter(Boolean).join(' · ')}</span>
      <span className="code">{task.qr_code}</span>
    </div>
  );
}

export function TaskDetail({ account, task, offline, onBack, onCollect, onSkip, onVisit }: {
  account: string; task: Task; offline: boolean; onBack: () => void; onCollect: () => void;
  onSkip: (reason: SkipReason, notes: string) => Promise<void>;
  onVisit: (outcome: VisitOutcome) => Promise<void>;
}) {
  const [showSkip, setShowSkip] = useState(false);
  const visit = task.kind === 'VISIT';
  const [outcome, setOutcome] = useState<VisitOutcome | ''>('');
  const [reason, setReason] = useState<SkipReason | ''>('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if ((visit ? !outcome : !task.updated_at || !reason) || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      if (visit && outcome) await onVisit(outcome);
      else if (!visit && reason) await onSkip(reason, notes.trim());
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <section className="panel" aria-labelledby="field-task-title">
    <button className="link back" type="button" disabled={busy} onClick={() => {
      if (showSkip) { setShowSkip(false); setError(''); } else onBack();
    }}>‹ Kembali</button>
    <h1 id="field-task-title">{visit ? 'Kunjungan kaleng' : 'Detail penjemputan'}</h1>
    <TaskContext task={task} />
    {offline ? <p className="muted">Informasi kaleng dan status usulan tersedia saat online.</p>
      : <TaskInformation key={`${account}:${task.id}:${task.can_id}:${task.updated_at}`} account={account} task={task} />}
    {visit ? <div className="field-actions">
      <button className="primary" type="button" disabled={busy} onClick={onCollect}>Catat kaleng isi</button>
      <form className="form" onSubmit={save}>
        <label htmlFor="visit-outcome">Hasil kunjungan tanpa nominal</label>
        <select id="visit-outcome" required disabled={busy} value={outcome} onChange={event => setOutcome(event.target.value as VisitOutcome | '')}>
          <option value="">Pilih hasil</option>
          {Object.entries(visitOutcomes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {outcome === 'DIKEMBALIKAN' && <p className="muted">Kaleng menunggu penerimaan admin setelah hasil tersinkron.</p>}
        <button className="secondary" type="submit" disabled={!outcome || busy}>Simpan hasil kunjungan</button>
        {error && <p className="alert" role="alert">{error}</p>}
      </form>
    </div> : showSkip ? <form className="form" onSubmit={save}>
      <label htmlFor="skip-reason">Alasan tidak dijemput</label>
      <select id="skip-reason" required disabled={busy} value={reason} onChange={event => setReason(event.target.value as SkipReason | '')}>
        <option value="">Pilih alasan</option>
        {Object.entries(skipReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <label htmlFor="skip-notes">Catatan (opsional)</label>
      <textarea id="skip-notes" maxLength={255} rows={3} disabled={busy} value={notes} onChange={event => setNotes(event.target.value)} />
      <p className="muted">Simpan di perangkat dulu. Status baru dikonfirmasi setelah server menerima catatan.</p>
      <button className="primary" type="submit" disabled={!reason || busy}>{busy ? 'Menyimpan…' : 'Simpan Tidak Dijemput'}</button>
      {error && <p className="alert" role="alert">{error}</p>}
    </form> : <div className="field-actions">
      <button className="primary" type="button" onClick={onCollect}>Catat penjemputan</button>
      <button className="secondary" type="button" disabled={!task.updated_at} onClick={() => setShowSkip(true)}>Tandai Tidak Dijemput</button>
      {!task.updated_at && <p className="muted">Sinkronkan daftar tugas untuk memuat revisi sebelum menandai Tidak Dijemput.</p>}
    </div>}
  </section>;
}
