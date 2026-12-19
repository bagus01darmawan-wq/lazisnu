import type { Task, VisitOutcome } from './domain.ts';
import { KalengInfoCard } from './kaleng-info-card.tsx';

export function ScanResultCard({ task, visiting, onContinue, onSkip, onVisit, onReturned, onVisitSkip }: {
  task: Task;
  visiting?: boolean;
  onContinue: () => void;
  onSkip: () => void;
  onVisit: (outcome: VisitOutcome) => void;
  onReturned: () => void;
  onVisitSkip: () => void;
}) {
  const isVisit = task.kind === 'VISIT' || task.condition === 'NON_AKTIF' || task.condition === 'DIKEMBALIKAN';
  return (
    <section className="panel scan-result-card" aria-labelledby="scan-result-title">
      <div className="scan-result-container">
        <span className="scan-result-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor"
            strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12l5 5L20 7" />
          </svg>
        </span>
        <h1 id="scan-result-title">QR Code Terdeteksi!</h1>
        <KalengInfoCard task={task} showPeriod />
        <div className="field-actions scan-result-actions">
          {isVisit ? (
            <>
              <button className="primary" type="button" disabled={visiting} onClick={onContinue}>Kaleng Isi</button>
              <button className="secondary" type="button" disabled={visiting} onClick={() => onVisit('KOSONG')}>Kaleng Kosong</button>
              <button className="secondary" type="button" disabled={visiting} onClick={onReturned}>Kaleng Dikembalikan</button>
              <button className="secondary" type="button" disabled={visiting} onClick={onVisitSkip}>Tidak Dikunjungi</button>
            </>
          ) : (
            <>
              <button className="secondary" type="button" disabled={visiting} onClick={onSkip}>Tidak Dijemput</button>
              <button className="primary" type="button" disabled={visiting} onClick={onContinue}>Lanjutkan</button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
