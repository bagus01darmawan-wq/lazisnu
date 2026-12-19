import { useRef, useState } from 'react';
import { StackHeader } from './app-header.tsx';
import { failureMessage } from './domain.ts';
import type { SkipReason, Task, VisitOutcome } from './domain.ts';
import { KalengInfoCard } from './kaleng-info-card.tsx';
import { SkipReasonSheet } from './skip-reason-sheet.tsx';
import { TaskInformation } from './field-information.tsx';

export function TaskDetail({ account, task, offline, onBack, onCollect, onSkip, onVisit }: {
  account: string; task: Task; offline: boolean; onBack: () => void; onCollect: () => void;
  onSkip: (reason: SkipReason, notes: string) => Promise<void>;
  onVisit: (outcome: VisitOutcome) => Promise<void>;
}) {
  const [skipMode, setSkipMode] = useState<'skip' | 'visit' | null>(null);
  const visit = task.kind === 'VISIT';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function submitAction(action: () => Promise<void>) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function sendVisitOutcome(outcome: VisitOutcome, confirmText?: string) {
    if (saving.current) return;
    if (confirmText && !window.confirm(confirmText)) return;
    void submitAction(() => onVisit(outcome));
  }

  function confirmSkip(reason: SkipReason, notes: string) {
    const mode = skipMode;
    setSkipMode(null);
    if (saving.current) return;
    if (mode === 'visit') void submitAction(() => onVisit('TIDAK_DIKUNJUNGI'));
    else void submitAction(() => onSkip(reason, notes));
  }

  return <section className="panel" aria-labelledby="field-task-title">
    <StackHeader title={visit ? 'Kunjungan kaleng' : 'Detail penjemputan'} titleId="field-task-title" disabled={busy} onBack={onBack} />
    <KalengInfoCard task={task} showPeriod />
    {offline ? <p className="muted">Informasi kaleng dan status usulan tersedia saat online.</p>
      : <TaskInformation key={`${account}:${task.id}:${task.can_id}:${task.updated_at}`} account={account} task={task} />}
    {visit ? <div className="field-actions detail-actions">
      <button className="primary" type="button" disabled={busy} onClick={onCollect}>Kaleng Isi</button>
      <div className="detail-action-grid">
        <button className="secondary" type="button" disabled={busy} onClick={() => sendVisitOutcome('KOSONG')}>Kaleng Kosong</button>
        <button className="secondary" type="button" disabled={busy}
          onClick={() => sendVisitOutcome('DIKEMBALIKAN', 'Tandai kaleng dikembalikan?')}>Kaleng Dikembalikan</button>
      </div>
      <button className="secondary" type="button" disabled={busy} onClick={() => setSkipMode('visit')}>Tidak Dikunjungi</button>
    </div> : <div className="field-actions detail-actions">
      <button className="primary" type="button" disabled={busy} onClick={onCollect}>Lanjutkan</button>
      <button className="secondary" type="button" disabled={busy || !task.updated_at}
        onClick={() => setSkipMode('skip')}>Tidak Dijemput</button>
      {!task.updated_at && <p className="muted">Sinkronkan daftar tugas untuk memuat revisi sebelum menandai Tidak Dijemput.</p>}
    </div>}
    {error && <p className="alert" role="alert">{error}</p>}
    <SkipReasonSheet visible={skipMode !== null} mode={skipMode ?? 'skip'} qrCode={task.qr_code}
      loading={busy} onDismiss={() => { setSkipMode(null); setError(''); }} onConfirm={confirmSkip} />
  </section>;
}
