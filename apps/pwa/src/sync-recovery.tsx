import { rupiah, skipReasons, visitOutcomes } from './domain.ts';
import type { CollectionEntry, CorrectionEntry, SkipEntry, SyncTarget, VisitEntry } from './domain.ts';

type RecoveryRow = SyncTarget & {
  label: string;
  owner: string;
  period?: string;
  detail: string;
  notes?: string;
  supported?: boolean;
  state: CollectionEntry['state'];
  error?: string;
};

export function SyncRecovery({ entries, visits, skips, corrections, online, busy, onClose, onRetry }: {
  entries: CollectionEntry[];
  visits: VisitEntry[];
  skips: SkipEntry[];
  corrections: CorrectionEntry[];
  online: boolean;
  busy: boolean;
  onClose: () => void;
  onRetry: (target: SyncTarget) => void;
}) {
  const items: RecoveryRow[] = [
    ...entries.map((item): RecoveryRow => ({ ...item, id: item.offline_id, kind: 'collection',
      label: item.visit_outcome === 'ISI' ? 'Kunjungan isi' : 'Penjemputan', owner: item.owner_name, detail: rupiah.format(item.nominal), supported: item.visit_outcome === 'ISI' && item.payload_version === 2 })),
    ...visits.map((item): RecoveryRow => ({ ...item, id: item.offline_id, kind: 'visit',
      label: 'Kunjungan', owner: item.owner_name, detail: visitOutcomes[item.outcome], supported: item.protocol_version === 1 })),
    ...skips.map((item): RecoveryRow => ({ ...item, id: item.operation_id, kind: 'skip',
      label: 'Tidak Dijemput', owner: item.owner_name, detail: skipReasons[item.reason_code], supported: item.protocol_version === 1 })),
    ...corrections.map((item): RecoveryRow => ({ ...item, id: item.operation_id, kind: 'correction',
      label: 'Koreksi nominal', owner: item.source.owner_name, period: item.source.period,
      detail: rupiah.format(item.nominal), notes: item.alasan_resubmit, supported: item.protocol_version === 1 })),
  ];
  const unresolved = items.filter(item => item.state !== 'synced')
    .sort((a, b) => Number(b.state === 'review') - Number(a.state === 'review'));

  return (
    <section aria-labelledby="sync-recovery-title">
      <button className="link back" type="button" onClick={onClose}>‹ Kembali</button>
      <h1 id="sync-recovery-title">Tinjau antrean</h1>
      <p className="muted">Catatan di bawah ini belum dikonfirmasi server. Jangan catat ulang dari perangkat lain.</p>
      {!online && <p className="notice">Sambungkan internet untuk mencoba kirim ulang.</p>}
      {!unresolved.length && <p className="empty">Semua catatan dalam antrean sudah dikonfirmasi.</p>}
      <ul className="task-list">{unresolved.map(item => (
        <li className="history-item" key={item.kind + ':' + item.id}>
          <div className="history-top">
            <div><strong>{item.owner}</strong><small>{item.label}{item.period ? ' · ' + item.period : ''}</small></div>
            <span>{item.detail}</span>
          </div>
          <span className={'status ' + item.state}>{item.state === 'review' ? 'Perlu ditinjau' : 'Menunggu sinkronisasi'}</span>
          {item.notes && <p className="muted">Catatan: {item.notes}</p>}
          {item.error && <p className="muted">{item.error}</p>}
          {!item.supported && (item.kind !== 'collection' || item.label === 'Kunjungan isi') ? (
            <p className="muted">Aksi ini belum didukung di versi inti. Catatan tetap di perangkat; hubungi pengurus.</p>
          ) : item.state === 'queued' ? (
            <button className="secondary compact" type="button" disabled={!online || busy}
              aria-label={'Coba kirim ulang ' + item.label + ' ' + item.owner}
              onClick={() => onRetry({ kind: item.kind, id: item.id })}>Coba kirim ulang</button>
          ) : <p className="muted">Server menolak catatan ini. Periksa riwayat dan hubungi pengurus bila belum tercatat. Catatan tetap disimpan.</p>}
        </li>
      ))}</ul>
    </section>
  );
}
