import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode, TouchEvent } from 'react';
import { api, withFieldLock } from './api.ts';
import { StackHeader } from './app-header.tsx';
import { canCorrect, failureMessage, mergeFieldHistory, parseNominal, rupiah, skipReasons, time, validCollectionNominal, visitOutcomes } from './domain.ts';
import type { CollectionEntry, Condition, CorrectionEntry, HistoryItem, SkipEntry, Task, UncollectedHistoryItem, VisitEntry, VisitHistoryItem } from './domain.ts';
import { KalengInfoCard } from './kaleng-info-card.tsx';
import { formatPeriod } from './period-controls.tsx';
import { storage } from './storage.ts';

const statuses = { synced: 'Dikonfirmasi server', queued: 'Menunggu sinkronisasi', review: 'Perlu ditinjau' };
const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const historyTabs = ['terjemput', 'tidak', 'kunjungan'] as const;
type HistoryTab = (typeof historyTabs)[number];

type CollectionRow = {
  key: string;
  id: string;
  name: string;
  period?: string;
  nominal: number;
  timestamp: string;
  status: 'queued' | 'review' | 'synced';
  error?: string;
  qrCode: string;
  rt?: string | null;
  rw?: string | null;
  dukuh: string;
  address?: string | null;
  condition?: Condition | null;
  resultOutcome: 'BERISI' | 'KOSONG';
  submitSequence: number;
  history?: HistoryItem;
  entry?: CollectionEntry;
};

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? time.format(parsed) : 'Waktu tidak tersedia';
}

function formatLongDate(value?: string | null) {
  if (!value) return 'Waktu tidak tersedia';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? fullDate.format(parsed) : 'Waktu tidak tersedia';
}

function SyncStatusIcon({ status }: { status: 'queued' | 'review' | 'synced' }) {
  return (
    <svg className={'sync-status-icon ' + status} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={statuses[status]}>
      {status === 'queued' && <path d="M12 16V8m0-4L9 7m3-3l3 3M5 15a4 4 0 0 1 1.2-7.8A6 6 0 0 1 18 8a3.5 3.5 0 0 1 .5 7" />}
      {status === 'review' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5m0 3h.01" />
        </>
      )}
      {status === 'synced' && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 12.5l2.5 2.5 4.5-5" />
        </>
      )}
    </svg>
  );
}

function taskFromRow(row: CollectionRow): Task {
  return {
    id: row.history?.assignment_id ?? row.id,
    can_id: row.history?.can_id ?? '',
    qr_code: row.qrCode || '-',
    owner_name: row.name,
    dukuh_name: row.dukuh,
    physical_condition: row.condition === 'RUSAK' || row.condition === 'HILANG' ? row.condition : 'BAIK',
    period: row.period ?? '',
    owner_address: row.address ?? null,
    rt: row.rt ?? null,
    rw: row.rw ?? null,
    last_collection: { nominal: row.nominal, date: row.timestamp },
  };
}

export function CollectionHistory({ account, entries, skips, visits, corrections, offline, refreshKey, canWrite, onCorrection, onEdit, onReopen, onRetry, period, busy, banner }: {
  account: string; entries: CollectionEntry[]; skips: SkipEntry[]; visits: VisitEntry[]; corrections: CorrectionEntry[];
  offline: boolean; refreshKey: number; canWrite: () => boolean; onCorrection: () => void; onEdit: () => void;
  onReopen: (item: UncollectedHistoryItem) => void; onRetry?: () => Promise<void> | void;
  period?: string; busy: boolean; banner?: ReactNode;
}) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<CollectionEntry>();
  const [field, setField] = useState<Awaited<ReturnType<typeof api.fieldHistory>>>();
  const [fieldError, setFieldError] = useState('');
  const [skipPage, setSkipPage] = useState(1);
  const [visitLimit, setVisitLimit] = useState(50);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('terjemput');
  const [selected, setSelected] = useState<CollectionRow>();
  const [correction, setCorrection] = useState<{ kind: 'collection'; item: HistoryItem } | { kind: 'visit'; item: VisitHistoryItem }>();
  const [failureItem, setFailureItem] = useState<CollectionRow>();
  const [failedCorrectionsOpen, setFailedCorrectionsOpen] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let active = true;
    setField(undefined);
    setFieldError('');
    if (!offline) void api.fieldHistory(account, skipPage, visitLimit).then(result => {
      if (!active) return;
      if (skipPage > Math.max(1, result.pages)) setSkipPage(Math.max(1, result.pages));
      else setField(result);
    }).catch(failure => { if (active) setFieldError(failureMessage(failure)); });
    return () => { active = false; };
  }, [account, offline, refreshKey, skipPage, visitLimit, localRefresh]);

  const visitRows = mergeFieldHistory(offline ? [] : field?.visits ?? [], visits, item => item.offline_id, item => item.offline_id);
  const skipRows = mergeFieldHistory(offline ? [] : field?.skips ?? [], skips, item => item.skip_operation_id, item => item.operation_id);

  useEffect(() => {
    let active = true;
    async function load() {
      setError('');
      try {
        if (!offline) {
          const result = await api.history(account, page);
          if (active) setPages(result.pages);
        }
        const stored = await storage.history(account);
        if (active) setHistory(stored);
      } catch (failure) {
        if (active) setError(failureMessage(failure));
        const stored = await storage.history(account).catch(() => []);
        if (active) setHistory(stored);
      }
    }
    void load();
    return () => { active = false; };
  }, [account, offline, refreshKey, page, localRefresh]);

  useEffect(() => {
    if (offline || page >= pages || historyTab !== 'terjemput') return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setPage(value => Math.min(pages, value + 1));
    }, { rootMargin: '200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [offline, page, pages, historyTab, localRefresh]);

  const confirmedIds = new Set(history.map(item => item.id));
  const confirmedOffline = new Set(history.map(item => item.offline_id).filter(Boolean));
  const rows: CollectionRow[] = [
    ...entries.filter(item => !confirmedOffline.has(item.offline_id)
      && (!item.server_id || !confirmedIds.has(item.server_id))).map((item): CollectionRow => ({
      key: item.offline_id,
      id: item.offline_id,
      name: item.owner_name,
      period: item.period,
      nominal: item.nominal,
      timestamp: item.collected_at,
      status: item.state,
      error: item.error,
      qrCode: '-',
      dukuh: '',
      condition: item.physical_condition,
      resultOutcome: item.nominal === 0 ? 'KOSONG' : 'BERISI',
      submitSequence: 1,
      entry: item,
    })),
    ...history.map((item): CollectionRow => ({
      key: item.id,
      id: item.id,
      name: item.owner_name,
      period: item.period,
      nominal: item.nominal,
      timestamp: item.collected_at,
      status: 'synced',
      qrCode: item.qr_code || '-',
      rt: item.rt,
      rw: item.rw,
      dukuh: item.dukuh_name || '',
      address: item.owner_address,
      condition: item.physical_condition ?? null,
      resultOutcome: item.result_outcome ?? (item.nominal === 0 ? 'KOSONG' : 'BERISI'),
      submitSequence: item.submit_sequence ?? 1,
      history: item,
    })),
  ].sort((a, b) => (b.timestamp ?? '').localeCompare(a.timestamp ?? ''));

  const failedCorrections = corrections.filter(item => item.state === 'review');
  const activityCount = rows.length + skipRows.length + visitRows.length;

  function hasPendingCorrection(item: HistoryItem) {
    return corrections.some(entry => entry.source.id === item.id
      || (entry.state === 'queued' && entry.source.assignment_id === item.assignment_id));
  }

  async function saveCorrection(item: HistoryItem, nominal: number, reason: string) {
    if (!canCorrect(item.collected_at)) throw new Error('Batas koreksi 24 jam sudah lewat.');
    await withFieldLock(account, async () => {
      if (!canWrite()) throw new Error('Verifikasi sesi sebelum menyimpan koreksi.');
      await storage.enqueueCorrection({
        account, source: item, protocol_version: 1, operation_id: crypto.randomUUID(),
        nominal, alasan_resubmit: reason, corrected_at: new Date().toISOString(), state: 'queued',
      });
    });
    onCorrection();
  }

  async function submitCorrection(nominal: number, reason: string) {
    if (!correction) return;
    if (correction.kind === 'visit') {
      if (offline || !navigator.onLine) throw new Error('Koreksi kunjungan memerlukan koneksi internet.');
      await api.correctVisit(account, correction.item.id, nominal, reason);
      setCorrection(undefined);
      setSelected(undefined);
      onCorrection();
      return;
    }
    await saveCorrection(correction.item, nominal, reason);
    setCorrection(undefined);
  }

  async function retryFailed() {
    setRetryBusy(true);
    try {
      await onRetry?.();
      setLocalRefresh(value => value + 1);
    } finally {
      setRetryBusy(false);
    }
  }

  async function dismissFailedCorrection(item: CorrectionEntry) {
    await storage.dismissCorrection(account, item.source.id);
    onEdit();
    setLocalRefresh(value => value + 1);
  }

  function handleTouchStart(event: TouchEvent<HTMLElement>) {
    if (event.touches.length !== 1) return;
    swipeStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  }

  function handleTouchEnd(event: TouchEvent<HTMLElement>) {
    const start = swipeStart.current;
    swipeStart.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 50 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
    const index = historyTabs.indexOf(historyTab);
    const next = deltaX < 0 ? index + 1 : index - 1;
    if (next >= 0 && next < historyTabs.length) setHistoryTab(historyTabs[next]);
  }

  if (edit) return <PendingNominalForm entry={edit} onBack={() => setEdit(undefined)} onSave={async nominal => {
    await withFieldLock(account, async () => {
      if (!canWrite()) throw new Error('Verifikasi sesi sebelum mengubah nominal.');
      if (!await storage.updatePendingNominal(account, edit.assignment_id, nominal)) {
        throw new Error('Catatan tidak bisa diubah. Jika sudah dicoba dikirim, tunggu konfirmasi lalu gunakan koreksi resmi.');
      }
    });
    setEdit(undefined);
    onEdit();
  }} />;

  const failedBanner = failedCorrections.length > 0 && !failedCorrectionsOpen ? (
    <div className="failed-corrections-banner" role="status">
      <span>{failedCorrections.length} koreksi ditolak server</span>
      <button type="button" className="link" onClick={() => setFailedCorrectionsOpen(true)}>Lihat detail</button>
    </div>
  ) : null;

  const modalContact = correction?.kind === 'collection' && !offline
    ? <OwnerContact account={account} id={correction.item.id} />
    : undefined;

  if (selected) {
    return (
      <section className="history-page detail-page" aria-labelledby="collection-detail-title">
        <CollectionHistoryDetail row={selected}
          canCorrectNow={Boolean(selected.history && canCorrect(selected.timestamp) && !hasPendingCorrection(selected.history))}
          correctionPending={Boolean(selected.history && hasPendingCorrection(selected.history))}
          onBack={() => setSelected(undefined)}
          onCorrect={() => selected.history && setCorrection({ kind: 'collection', item: selected.history })}
          onEdit={entry => setEdit(entry)} />
        {correction && (
          <HistoryCorrectionModal target={correction} contact={modalContact}
            onClose={() => setCorrection(undefined)} onSubmit={submitCorrection} />
        )}
        {failedBanner}
        {failedCorrectionsOpen && (
          <HistoryCorrectionFailureModal items={failedCorrections}
            onClose={() => setFailedCorrectionsOpen(false)} onDismiss={dismissFailedCorrection} />
        )}
      </section>
    );
  }

  const correctionCandidate = (row: CollectionRow) => row.history && canCorrect(row.timestamp) && !hasPendingCorrection(row.history);

  return (
    <section className="history-page" aria-labelledby="history-title">
      <header className="history-hero">
        <h1 id="history-title">Riwayat Tugas</h1>
        <p>Data tugas yang sudah tersimpan</p>
        <div className="history-summary-card">
          <span className="history-summary-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 1 2.6 6.4M3 8v4h4m5-5v5l3 2" />
            </svg>
          </span>
          <span className="history-summary-text">
            <strong>{activityCount}</strong>
            <small>Aktivitas {period ? formatPeriod(period) : 'periode berjalan'}</small>
          </span>
        </div>
      </header>

      {banner}

      {offline && <p className="notice">Menampilkan riwayat yang tersedia di perangkat.</p>}

      <div className="history-list-wrap" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
        <div className="history-switch history-tabs" role="tablist" aria-label="Filter riwayat">
          {historyTabs.map(tab => {
            const label = tab === 'terjemput' ? 'Dijemput' : tab === 'tidak' ? 'Gagal' : 'Tindakan';
            const count = tab === 'terjemput' ? rows.length : tab === 'tidak' ? skipRows.length : visitRows.length;
            return (
              <button key={tab} type="button" role="tab" aria-selected={historyTab === tab}
                className={'history-tab' + (historyTab === tab ? ' active' : '')}
                onClick={() => setHistoryTab(tab)}>
                {label} <span className="tab-count">{count}</span>
              </button>
            );
          })}
        </div>

        {historyTab === 'terjemput' && (
          <div className="history-tab-panel" role="tabpanel" aria-label="Dijemput">
            {error && (
              <div className="history-error-banner" role="alert">
                <span>{error}</span>
                <button type="button" className="secondary" onClick={() => setLocalRefresh(value => value + 1)}>Coba lagi</button>
              </div>
            )}
            {!rows.length && (
              <div className="empty history-empty">
                <strong>Belum ada penjemputan yang ditampilkan.</strong>
                <p>Catatan yang tersimpan di perangkat atau server akan muncul di sini.</p>
              </div>
            )}
            <ul className="task-list">
              {rows.map(row => {
                const rusak = row.condition === 'RUSAK';
                const hilang = row.condition === 'HILANG';
                const editableLocal = row.entry && row.entry.state === 'queued' && row.entry.attempted === false && canCorrect(row.timestamp);
                return (
                  <li className="history-item-card" key={row.key}>
                    <button type="button" className="history-card-open"
                      aria-label={`Buka detail penjemputan ${row.name}`} onClick={() => setSelected(row)}>
                      <span className="history-card-top">
                        <span className="history-date">
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
                            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="3" y="5" width="18" height="16" rx="2" />
                            <path d="M8 3v4m8-4v4M3 10h18" />
                          </svg>
                          {formatDateTime(row.timestamp)}
                        </span>
                        <span className="history-qr">
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
                            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z" />
                          </svg>
                          {row.qrCode || '-'}
                        </span>
                      </span>
                      <span className="history-card-main">
                        <span className="history-identity">
                          <strong>{row.name}</strong>
                          <small>RT {row.rt || '-'} / RW {row.rw || '-'}</small>
                          <small>{row.dukuh || row.address || 'Nama dukuh belum tersedia'}</small>
                        </span>
                        <span className="history-status-stack">
                          {row.resultOutcome === 'KOSONG' && <span className="history-chip kosong">Kosong</span>}
                          {rusak && <span className="history-chip rusak">Rusak</span>}
                          {hilang && <span className="history-chip hilang">Hilang</span>}
                          <SyncStatusIcon status={row.status} />
                        </span>
                      </span>
                      <span className="history-card-footer">
                        <strong>{rupiah.format(row.nominal)}</strong>
                        <small>{statuses[row.status]}</small>
                      </span>
                    </button>
                    {row.error && <p className="muted history-row-error">{row.error}</p>}
                    <div className="history-card-actions">
                      {row.status === 'review' && (
                        <button type="button" className="link compact" onClick={() => setFailureItem(row)}>Detail Gagal</button>
                      )}
                      {editableLocal && row.entry && (
                        <button type="button" className="link compact" onClick={() => setEdit(row.entry)}>Edit nominal lokal</button>
                      )}
                      {!editableLocal && correctionCandidate(row) && row.history && (
                        <button type="button" className="link compact"
                          onClick={() => setCorrection({ kind: 'collection', item: row.history! })}>Koreksi nominal</button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {!offline && page < pages && (
              <button className="secondary after-list" type="button" onClick={() => setPage(value => value + 1)}>Muat penjemputan lainnya</button>
            )}
            {!offline && page < pages && <div ref={loadMoreRef} className="history-load-more" aria-hidden="true" />}
            {corrections.length > 0 && (
              <section className="setoran-section" aria-labelledby="corrections-title">
                <h2 id="corrections-title">Koreksi nominal</h2>
                <ul className="task-list">{corrections.map(item => (
                  <li className="history-item" key={item.operation_id}>
                    <strong>{item.source.owner_name}</strong>
                    <p>{rupiah.format(item.nominal)} · {statuses[item.state]}</p>
                    {item.error && <p className="muted">{item.error}</p>}
                  </li>
                ))}</ul>
              </section>
            )}
          </div>
        )}

        {historyTab === 'tidak' && (
          <div className="history-tab-panel" role="tabpanel" aria-label="Tidak Dijemput">
            {fieldError && (
              <div className="history-error-banner" role="alert">
                <span>Riwayat dari server: {fieldError}</span>
                <button type="button" className="secondary" onClick={() => setLocalRefresh(value => value + 1)}>Coba lagi</button>
              </div>
            )}
            {!skipRows.length && (
              <div className="empty history-empty">
                <strong>Tidak ada tugas yang ditandai Tidak Dijemput.</strong>
                <p>Filter Gagal menampilkan tugas yang belum berhasil dijemput.</p>
              </div>
            )}
            <ul className="task-list">
              {skipRows.map(row => {
                if (row.official) {
                  const item = row.item as UncollectedHistoryItem;
                  return (
                    <li className="history-item-card uncollected-card" key={`server-${item.id}`}>
                      <div className="history-card-top">
                        <span className="history-qr">{item.qr_code || '-'}</span>
                        <SyncStatusIcon status="synced" />
                      </div>
                      <strong className="history-owner">{item.owner_name}</strong>
                      <p className="uncollected-reason">
                        {item.skip_reason_code ? skipReasons[item.skip_reason_code] : 'Tugas ditutup sebagai Tidak Dijemput'}
                      </p>
                      <small className="muted">Periode {item.period} · {formatDateTime(item.updated_at)}</small>
                      <div className="history-card-footer">
                        {!offline && item.reopenable && item.period === period && (
                          <button type="button" className="secondary jemput-button" disabled={busy}
                            onClick={() => onReopen(item)}>Jemput Sekarang</button>
                        )}
                      </div>
                    </li>
                  );
                }
                const local = row.item as SkipEntry;
                return (
                  <li className="history-item-card uncollected-card" key={`local-${local.operation_id}`}>
                    <div className="history-card-top">
                      <span className="history-qr">{local.qr_code || '-'}</span>
                      <SyncStatusIcon status={local.state} />
                    </div>
                    <strong className="history-owner">{local.owner_name}</strong>
                    <p className="uncollected-reason">{skipReasons[local.reason_code]} · Catatan perangkat</p>
                    <small className="muted">Periode {local.period} · {formatDateTime(local.created_at)}</small>
                    <span className={'status ' + local.state}>
                      {local.protocol_version !== 1 && local.state === 'queued' ? 'Tersimpan dari prototipe; tidak dikirim' : statuses[local.state]}
                    </span>
                    {local.error && <p className="muted">{local.error}</p>}
                  </li>
                );
              })}
            </ul>
            {!offline && field && (skipPage > 1 || skipPage < field.pages) && (
              <div className="actions history-pagination">
                <button className="secondary" type="button" disabled={skipPage <= 1} onClick={() => setSkipPage(value => value - 1)}>Tidak Dijemput sebelumnya</button>
                <button className="secondary" type="button" disabled={skipPage >= field.pages} onClick={() => setSkipPage(value => value + 1)}>Tidak Dijemput berikutnya</button>
              </div>
            )}
          </div>
        )}

        {historyTab === 'kunjungan' && (
          <div className="history-tab-panel" role="tabpanel" aria-label="Kunjungan">
            {fieldError && (
              <div className="history-error-banner" role="alert">
                <span>Riwayat dari server: {fieldError}</span>
                <button type="button" className="secondary" onClick={() => setLocalRefresh(value => value + 1)}>Coba lagi</button>
              </div>
            )}
            {!visitRows.length && (
              <div className="empty history-empty">
                <strong>Tidak ada kunjungan yang ditampilkan.</strong>
                <p>Kunjungan kaleng kosong, dikembalikan, atau tidak dikunjungi akan tampil di sini.</p>
              </div>
            )}
            <ul className="task-list">
              {visitRows.map(row => {
                const official = row.official;
                const item = row.item as VisitHistoryItem & Partial<VisitEntry>;
                const outcome = item.outcome;
                const status = official ? 'synced' : (item.state ?? 'queued');
                const when = official ? item.visited_at : item.visited_at;
                const qr = official ? item.qr_code : '';
                const description = official
                  ? (item.notes || (item.purpose === 'VERIFIKASI' ? 'Verifikasi kaleng masa jeda' : 'Kunjungan kaleng'))
                  : 'Catatan kunjungan perangkat';
                return (
                  <li className="history-item-card visit-card" key={official ? `server-${item.id}` : `local-${item.offline_id}`}>
                    <div className="history-card-top">
                      <span className={'history-chip outcome ' + (outcome === 'KOSONG' ? 'warning' : outcome === 'DIKEMBALIKAN' ? 'pending' : 'offline')}>
                        {visitOutcomes[outcome]}
                      </span>
                      <SyncStatusIcon status={status} />
                    </div>
                    <strong className="history-owner">{item.owner_name}</strong>
                    <p className="visit-description">{description}</p>
                    <small className="muted">{formatDateTime(when)} · Periode {item.period}{qr ? ` · ${qr}` : ''}</small>
                    {!official && item.error && <p className="muted">{item.error}</p>}
                    <div className="history-card-footer">
                      {official && outcome === 'KOSONG' && item.assignment_id && (
                        <button type="button" className="secondary" disabled={busy || offline}
                          onClick={() => setCorrection({ kind: 'visit', item: item as VisitHistoryItem })}>Koreksi ke Berisi</button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {!offline && field && field.visitTotal > visitLimit && (visitLimit < 500
              ? <button className="secondary after-list" type="button" onClick={() => setVisitLimit(value => Math.min(500, value + 50))}>Muat kunjungan lainnya</button>
              : <p className="muted">Menampilkan maksimal 500 kunjungan terbaru dari server.</p>)}
          </div>
        )}
      </div>

      {failedBanner}
      {correction && (
        <HistoryCorrectionModal target={correction} contact={modalContact}
          onClose={() => setCorrection(undefined)} onSubmit={submitCorrection} />
      )}
      {failureItem && (
        <HistoryFailureModal item={failureItem} offline={offline} busy={retryBusy}
          onClose={() => setFailureItem(undefined)}
          onRetry={() => {
            setFailureItem(undefined);
            void retryFailed();
          }} />
      )}
      {failedCorrectionsOpen && (
        <HistoryCorrectionFailureModal items={failedCorrections}
          onClose={() => setFailedCorrectionsOpen(false)} onDismiss={dismissFailedCorrection} />
      )}
    </section>
  );
}

function CollectionHistoryDetail({ row, canCorrectNow, correctionPending, onBack, onCorrect, onEdit }: {
  row: CollectionRow; canCorrectNow: boolean; correctionPending: boolean;
  onBack: () => void; onCorrect: () => void; onEdit: (entry: CollectionEntry) => void;
}) {
  const editableLocal = row.entry && row.entry.state === 'queued' && row.entry.attempted === false && canCorrect(row.timestamp);
  return (
    <>
      <StackHeader title="Detail Penjemputan" titleId="collection-detail-title" onBack={onBack} />
      <KalengInfoCard task={taskFromRow(row)} showPeriod />
      <section className="panel history-detail-card" aria-labelledby="collection-result-title">
        <h2 id="collection-result-title">Hasil Penjemputan</h2>
        <div className="amount-row" data-testid="collection-amount-row">
          <div className="amount-details">
            <span className="muted">Nominal diterima</span>
            <strong className="collection-amount">{rupiah.format(row.nominal)}</strong>
          </div>
          {canCorrectNow && !correctionPending && (
            <button type="button" className="secondary pill-button" onClick={onCorrect}>Koreksi</button>
          )}
          {editableLocal && row.entry && (
            <button type="button" className="secondary pill-button" onClick={() => onEdit(row.entry!)}>Edit nominal lokal</button>
          )}
        </div>
        <div className="detail-divider" />
        <div className="detail-time-row">
          <span className="muted">Waktu penjemputan</span>
          <strong>{formatLongDate(row.timestamp)}</strong>
        </div>
        {correctionPending && <p className="muted">Koreksi untuk penjemputan ini sedang menunggu sinkronisasi.</p>}
        {row.error && <p className="alert" role="alert">{row.error}</p>}
      </section>
    </>
  );
}

function HistoryCorrectionModal({ target, contact, onClose, onSubmit }: {
  target: { kind: 'collection'; item: HistoryItem } | { kind: 'visit'; item: VisitHistoryItem };
  contact?: ReactNode;
  onClose: () => void;
  onSubmit: (nominal: number, reason: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState(target.kind === 'collection' ? String(target.item.nominal) : '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const title = target.kind === 'visit' ? 'Koreksi Kunjungan ke Berisi' : 'Koreksi Penjemputan';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    const value = parseNominal(amount);
    const note = reason.trim();
    if (value === null || value === 0 || !validCollectionNominal(value) || note.length < 5) {
      setError('Masukkan nominal baru Rp1–Rp10 juta dan alasan minimal lima karakter.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSubmit(value, note);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="sheet-overlay history-modal-overlay" role="presentation" onClick={onClose}>
      <section className="history-correction-modal" role="dialog" aria-modal="true" aria-labelledby="correction-modal-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <h2 id="correction-modal-title">{title}</h2>
            <p className="muted">Perubahan akan tercatat dalam audit.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <p className="muted">
          {target.item.owner_name}
          {target.kind === 'collection' ? ` · Nominal sebelumnya ${rupiah.format(target.item.nominal)}` : ''}
        </p>
        {contact}
        <form className="form" onSubmit={submit}>
          <label htmlFor="correction-amount">Nominal baru (Rp)</label>
          <input id="correction-amount" inputMode="numeric" required pattern="[0-9]+" maxLength={10}
            placeholder="0" value={amount} disabled={busy} onChange={event => setAmount(event.target.value)} />
          <label htmlFor="correction-reason">Alasan koreksi</label>
          <textarea id="correction-reason" required minLength={5} rows={3} placeholder="Minimal 5 karakter"
            value={reason} disabled={busy} onChange={event => setReason(event.target.value)} />
          {error && <p className="alert" role="alert">{error}</p>}
          <div className="field-actions modal-actions">
            <button type="button" className="secondary" disabled={busy} onClick={onClose}>Batal</button>
            <button type="submit" className="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan Koreksi'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function HistoryFailureModal({ item, offline, busy, onClose, onRetry }: {
  item: CollectionRow; offline: boolean; busy: boolean; onClose: () => void; onRetry: () => void;
}) {
  return (
    <div className="sheet-overlay history-modal-overlay" role="presentation" onClick={onClose}>
      <section className="history-failure-modal" role="dialog" aria-modal="true" aria-labelledby="failure-modal-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <h2 id="failure-modal-title">Detail Gagal Kirim</h2>
            <p className="muted">Transaksi tertunda di perangkat</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="failure-body">
          <span className="failure-label">Kaleng Infaq</span>
          <strong>{item.name} ({item.qrCode})</strong>
          <span className="failure-label">Nominal</span>
          <strong>{rupiah.format(item.nominal)}</strong>
          <span className="failure-label">Waktu Penjemputan</span>
          <strong>{formatLongDate(item.timestamp)}</strong>
          <span className="failure-label">Jumlah Percobaan</span>
          <strong>{item.entry?.attempted ? '1 kali atau lebih' : 'Belum dicoba'}</strong>
          <span className="failure-label">Pesan Masalah</span>
          <strong className="failure-message">
            {item.error || 'Koneksi internet bermasalah. Sistem akan mencoba mengirim kembali secara otomatis.'}
          </strong>
        </div>
        {offline && <p className="notice">Sambungkan internet untuk mengirim ulang.</p>}
        <div className="field-actions modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Tutup</button>
          <button type="button" className="primary" disabled={busy || offline} onClick={onRetry}>
            {busy ? 'Mengirim…' : 'Kirim Ulang'}
          </button>
        </div>
      </section>
    </div>
  );
}

function HistoryCorrectionFailureModal({ items, onClose, onDismiss }: {
  items: CorrectionEntry[]; onClose: () => void; onDismiss: (item: CorrectionEntry) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string>();
  return (
    <div className="sheet-overlay history-modal-overlay" role="presentation" onClick={onClose}>
      <section className="history-failure-modal" role="dialog" aria-modal="true" aria-labelledby="correction-failure-title"
        onClick={event => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <h2 id="correction-failure-title">Koreksi Ditolak Server</h2>
            <p className="muted">Koreksi ulang dari data terbaru bila masih diperlukan</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {!items.length && <p className="empty">Tidak ada koreksi yang ditolak.</p>}
        <ul className="correction-failure-list">
          {items.map(item => (
            <li key={item.operation_id} className="correction-failure-card">
              <strong>{rupiah.format(item.source.nominal)} → {rupiah.format(item.nominal)}</strong>
              <small>{formatDateTime(item.corrected_at)}</small>
              <p className="muted">“{item.alasan_resubmit}”</p>
              <p className="correction-error">{item.error || 'Koreksi ditolak server.'}</p>
              <button type="button" className="link danger-link" disabled={busyId === item.operation_id}
                onClick={async () => {
                  setBusyId(item.operation_id);
                  try { await onDismiss(item); } finally { setBusyId(undefined); }
                }}>
                Hapus Catatan
              </button>
            </li>
          ))}
        </ul>
        <div className="field-actions modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Tutup</button>
        </div>
      </section>
    </div>
  );
}

function PendingNominalForm({ entry, onBack, onSave }: {
  entry: CollectionEntry; onBack: () => void; onSave: (nominal: number) => Promise<void>;
}) {
  const [nominal, setNominal] = useState(String(entry.nominal));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    const amount = parseNominal(nominal);
    if (amount === null || !validCollectionNominal(amount, entry.visit_outcome === 'ISI')) {
      setError('Masukkan nominal penjemputan yang valid.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try { await onSave(amount); }
    catch (failure) { setError(failureMessage(failure)); }
    finally { saving.current = false; setBusy(false); }
  }
  return <section className="panel" aria-labelledby="pending-nominal-title">
    <StackHeader title="Edit nominal lokal" titleId="pending-nominal-title" disabled={busy} onBack={onBack} />
    <p>{entry.owner_name} · {entry.period}</p>
    <form onSubmit={submit}><label htmlFor="pending-nominal">Nominal (Rp)</label>
      <input id="pending-nominal" inputMode="numeric" required value={nominal} disabled={busy} onChange={event => setNominal(event.target.value)} />
      {error && <p className="alert" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>Simpan perubahan</button>
      <button type="button" className="secondary" disabled={busy} onClick={onBack}>Batal</button>
    </form>
  </section>;
}

function OwnerContact({ account, id }: { account: string; id: string }) {
  const [original, setOriginal] = useState<string>();
  const [number, setNumber] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const activeSubmission = useRef(false);

  async function load() {
    if (activeSubmission.current) return;
    activeSubmission.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.collectionOwnerWhatsapp(account, id);
      if (typeof result?.owner_whatsapp !== 'string') throw new Error('Nomor belum tersedia.');
      setOriginal(result.owner_whatsapp);
      setNumber(result.owner_whatsapp);
    } catch (failure) {
      setOriginal(undefined);
      setNumber('');
      setError(failureMessage(failure));
    } finally {
      activeSubmission.current = false;
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (original === undefined || !number.trim() || activeSubmission.current || !navigator.onLine) return;
    activeSubmission.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.updateCollectionOwnerWhatsapp(account, id, number.trim(), original);
      if (!result?.owner_whatsapp) throw new Error('Perubahan belum dikonfirmasi. Muat ulang nomor sebelum mencoba lagi.');
      setOriginal(result.owner_whatsapp);
      setNumber(result.owner_whatsapp);
      setMessage('Nomor pemilik diperbarui untuk transaksi berikutnya.');
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      activeSubmission.current = false;
      setBusy(false);
    }
  }

  return <section className="can-details owner-contact-card" aria-labelledby="contact-title">
    <h3 id="contact-title">Nomor WhatsApp pemilik</h3>
    <button className="secondary" type="button" disabled={busy} onClick={() => void load()}>
      {original === undefined ? 'Muat nomor pemilik' : 'Muat ulang nomor pemilik'}
    </button>
    {original !== undefined && <form className="form" onSubmit={save}>
      <label htmlFor="owner-contact">Nomor WhatsApp</label>
      <input id="owner-contact" type="tel" autoComplete="off" required maxLength={32} disabled={busy}
        value={number} onChange={event => { setNumber(event.target.value); setMessage(''); }} />
      <p className="muted">Perubahan ini tidak mengubah nominal atau mengirim ulang pesan lama.</p>
      <button className="secondary" type="submit" disabled={busy || !number.trim() || number.trim() === original.trim()}>Simpan nomor pemilik</button>
    </form>}
    {message && <p role="status">{message}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
  </section>;
}
