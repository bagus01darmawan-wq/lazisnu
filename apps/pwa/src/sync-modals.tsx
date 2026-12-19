import { useState } from 'react';
import { rupiah, skipReasons, visitOutcomes } from './domain.ts';
import type { CollectionEntry, CorrectionEntry, SkipEntry, SyncTarget, VisitEntry } from './domain.ts';

type IssueRow = SyncTarget & {
  label: string;
  owner: string;
  period?: string;
  detail: string;
  notes?: string;
  state: CollectionEntry['state'];
  error?: string;
};

function buildIssues(entries: CollectionEntry[], visits: VisitEntry[], skips: SkipEntry[], corrections: CorrectionEntry[]) {
  const rows: IssueRow[] = [
    ...entries.map((item): IssueRow => ({ ...item, id: item.offline_id, kind: 'collection',
      label: item.visit_outcome === 'ISI' ? 'Kunjungan isi' : 'Penjemputan', owner: item.owner_name,
      detail: rupiah.format(item.nominal) })),
    ...visits.map((item): IssueRow => ({ ...item, id: item.offline_id, kind: 'visit',
      label: 'Kunjungan', owner: item.owner_name, detail: visitOutcomes[item.outcome] })),
    ...skips.map((item): IssueRow => ({ ...item, id: item.operation_id, kind: 'skip',
      label: 'Tidak Dijemput', owner: item.owner_name, detail: skipReasons[item.reason_code] })),
    ...corrections.map((item): IssueRow => ({ ...item, id: item.operation_id, kind: 'correction',
      label: 'Koreksi nominal', owner: item.source.owner_name, period: item.source.period,
      detail: rupiah.format(item.nominal), notes: item.alasan_resubmit })),
  ];
  return rows.filter(row => row.state !== 'synced')
    .sort((a, b) => Number(b.state === 'review') - Number(a.state === 'review'));
}

export function SyncStatusModal({ visible, waiting, review, onClose, onRetry, onDetail }: {
  visible: boolean;
  waiting: number;
  review: number;
  onClose: () => void;
  onRetry: () => void;
  onDetail: () => void;
}) {
  if (!visible) return null;
  const reviewFirst = review > 0;
  const canRetry = waiting > 0;
  return (
    <div className="sheet-overlay history-modal-overlay" role="presentation" onClick={onClose}>
      <section className="sync-status-modal" role="dialog" aria-modal="true" aria-labelledby="sync-status-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-heading sync-status-head">
          <div className="sync-modal-title-row">
            <span className={'sync-modal-icon ' + (reviewFirst ? 'error' : 'pending')} aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10z" />
                {reviewFirst ? <path d="M12 9.5v4m0 2h.01" /> : <path d="M9.5 21l2-2-2-2m5 4l2-2-2-2" />}
              </svg>
            </span>
            <div>
              <h2 id="sync-status-title">Status Sinkronisasi</h2>
              <p className="muted">Data tetap aman di perangkat</p>
            </div>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="sync-tiles">
          <div className="sync-tile pending"><strong>{waiting}</strong><span>Menunggu dikirim</span></div>
          <div className="sync-tile error"><strong>{review}</strong><span>Perlu diperiksa</span></div>
        </div>
        <p className="muted sync-modal-caption">
          {reviewFirst
            ? 'Catatan yang perlu diperiksa tidak dikirim ulang secara otomatis.'
            : 'Terkirim otomatis saat internet tersedia, atau ketuk Coba Kirim Lagi.'}
        </p>
        <div className="field-actions modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Nanti</button>
          {canRetry ? (
            <button type="button" className="primary" onClick={onRetry}>Coba Kirim Lagi</button>
          ) : (
            <button type="button" className="primary" onClick={onDetail}>Lihat Detail</button>
          )}
        </div>
        {canRetry && (
          <button type="button" className="link sync-detail-link"
            onClick={() => { onDetail(); onClose(); }}>
            Lihat detail masalah yang perlu diperiksa
          </button>
        )}
      </section>
    </div>
  );
}

export function SyncIssuesSheet({ visible, entries, visits, skips, corrections, online, busy, onClose, onRetry, onRetryAll, onDismiss }: {
  visible: boolean;
  entries: CollectionEntry[];
  visits: VisitEntry[];
  skips: SkipEntry[];
  corrections: CorrectionEntry[];
  online: boolean;
  busy: boolean;
  onClose: () => void;
  onRetry: (target: SyncTarget) => void;
  onRetryAll: () => void;
  onDismiss: (target: SyncTarget) => Promise<void> | void;
}) {
  const [busyKey, setBusyKey] = useState<string>();
  if (!visible) return null;
  const issues = buildIssues(entries, visits, skips, corrections);
  const pending = issues.filter(item => item.state === 'queued');
  const failed = issues.filter(item => item.state !== 'queued').slice(0, 50);
  const pendingShown = pending.slice(0, 50);

  async function dismiss(target: SyncTarget, label: string, owner: string) {
    if (busyKey) return;
    if (!window.confirm(`Buang catatan ${label} untuk ${owner} dari perangkat? Catatan ini belum dikonfirmasi server.`)) return;
    setBusyKey(target.kind + ':' + target.id);
    try { await onDismiss(target); } finally { setBusyKey(undefined); }
  }

  function renderRow(item: IssueRow) {
    const key = item.kind + ':' + item.id;
    return (
      <li className="sync-issue-card" key={key}>
        <div className="history-card-top">
          <strong>{item.owner}</strong>
          <span className={'status-badge ' + (item.state === 'review' ? 'error' : 'pending')}>
            {item.state === 'review' ? 'Gagal' : 'Menunggu'}
          </span>
        </div>
        <small className="muted">{item.label}{item.period ? ' · ' + item.period : ''} · {item.detail}</small>
        {item.notes && <p className="muted">Catatan: {item.notes}</p>}
        {item.error && <p className="correction-error">{item.error}</p>}
        <div className="sync-issue-actions">
          {item.state === 'queued' ? (
            <button type="button" className="link compact" disabled={!online || busy}
              onClick={() => onRetry({ kind: item.kind, id: item.id })}>Kirim Sekarang</button>
          ) : (
            <button type="button" className="link compact" disabled={!online || busy}
              onClick={() => onRetry({ kind: item.kind, id: item.id })}>Kirim Ulang</button>
          )}
          <button type="button" className="link compact danger-link" disabled={Boolean(busyKey) || busy}
            onClick={() => void dismiss({ kind: item.kind, id: item.id }, item.label, item.owner)}>
            {item.state === 'queued' ? 'Buang' : 'Buang Catatan'}
          </button>
        </div>
      </li>
    );
  }

  return (
    <div className="sheet-overlay" role="presentation" onClick={onClose}>
      <section className="sync-issues-sheet" role="dialog" aria-modal="true" aria-labelledby="sync-issues-title"
        onClick={event => event.stopPropagation()}>
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-heading">
          <div>
            <h2 id="sync-issues-title">Detail Sinkronisasi</h2>
            <p className="muted">{pending.length} menunggu · {failed.length} gagal — data tetap aman di perangkat</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {!issues.length && <p className="empty">Tidak ada masalah sinkronisasi.</p>}
        <div className="sync-issues-body">
          {pendingShown.length > 0 && (
            <>
              <h3>Menunggu Kirim ({pending.length})</h3>
              <ul className="sync-issue-list">{pendingShown.map(renderRow)}</ul>
              {pending.length > pendingShown.length && (
                <p className="muted">…dan {pending.length - pendingShown.length} lainnya — lakukan Kirim Semua Sekarang.</p>
              )}
            </>
          )}
          {failed.length > 0 && (
            <>
              <h3>Gagal — Perlu Tindakan ({failed.length})</h3>
              <ul className="sync-issue-list">{failed.map(renderRow)}</ul>
            </>
          )}
        </div>
        <div className="field-actions modal-actions">
          {pending.length > 0 && (
            <button type="button" className="primary" disabled={!online || busy} onClick={onRetryAll}>
              Kirim Semua Sekarang
            </button>
          )}
          <button type="button" className="secondary" onClick={onClose}>Tutup</button>
        </div>
      </section>
    </div>
  );
}
