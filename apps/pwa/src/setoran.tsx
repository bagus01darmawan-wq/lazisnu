import { useEffect, useRef, useState } from 'react';
import { ApiError, api, withFieldLock } from './api.ts';
import type { PeriodInfo } from './api.ts';
import { StackHeader } from './app-header.tsx';
import { storage } from './storage.ts';
import { failureMessage, rupiah } from './domain.ts';
import type { PwaUser } from './domain.ts';
import { PeriodChip } from './period-chip.tsx';
import { formatPeriod, PeriodControls } from './period-controls.tsx';
import { PeriodReminders } from './field-information.tsx';
import { SignatureForm } from './signature.tsx';
import { submissionApi } from './submissions-api.ts';
import type { BaArchive, BaText, BaVersion, FinanceItem, SigningAction, Submission } from './submissions-api.ts';

type Action = { kind: SigningAction; version: number };
type Target =
  | { id: string; status: Submission['status']; action?: Action; tier?: 'ppk' }
  | { id: string; status: 'DRAFT' | 'FINAL' | 'FINAL_NOL'; action?: never; tier: 'branch' };
type Content =
  | { kind: 'petugas'; submission: Submission; archives: BaArchive[] }
  | { kind: 'keuangan'; period: string; inbox: FinanceItem[]; archives: BaArchive[] };

function submissionLabel(item: Submission) {
  if (item.status === 'FINAL') return 'Final';
  if (item.status === 'DRAFT') return 'Draf';
  return item.bendahara_signer_id ? 'Menunggu finalisasi' : 'Menunggu tanda tangan keuangan';
}

function currentJakartaPeriod() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit',
  }).format(new Date());
}

function shiftPeriod(period: string, delta: number) {
  const [year, month] = period.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  const result = shifted.getUTCFullYear() + '-' + String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return result >= '2020-01' && result <= '2100-12' ? result : period;
}

function BaPreviewSheet({ visible, ba, loading, error, onClose, onSign }: {
  visible: boolean; ba?: BaText; loading: boolean; error: string;
  onClose: () => void; onSign?: () => void;
}) {
  if (!visible) return null;
  return (
    <div className="sheet-overlay setoran-sheet-overlay" role="presentation" onClick={onClose}>
      <section className="setoran-sheet" role="dialog" aria-modal="true" aria-labelledby="ba-preview-title"
        onClick={event => event.stopPropagation()}>
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-heading">
          <h2 id="ba-preview-title">Draf Berita Acara</h2>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="setoran-sheet-body">
          {loading && <p className="muted" role="status">Memuat isi berita acara…</p>}
          {error && <p className="alert" role="alert">{error}</p>}
          {ba && (
            <>
              <h3>{ba.title}</h3>
              <p className="muted">{[ba.form_code, ba.ba_number, formatPeriod(ba.period)].filter(Boolean).join(' · ')}</p>
              {ba.draft_warning && <p className="notice">{ba.draft_warning}</p>}
              <dl className="amount-list">
                {ba.table.map((row, index) => (
                  <div key={row.label + index}><dt>{row.label}</dt><dd>{row.value}</dd></div>
                ))}
              </dl>
              {ba.statements.map((statement, index) => <p className="ba-statement" key={index}>{statement}</p>)}
            </>
          )}
        </div>
        <div className="field-actions setoran-sheet-actions">
          {onSign && <button type="button" className="primary" onClick={onSign}>Tanda tangani</button>}
          <button type="button" className="secondary" onClick={onClose}>Tutup</button>
        </div>
      </section>
    </div>
  );
}

function BaHistorySheet({ visible, period, onPeriodChange, items, loading, error, downloadingId, downloadError, onDownload, onRetry, onClose, nextDisabled }: {
  visible: boolean; period: string; onPeriodChange: (period: string) => void; items: BaArchive[];
  loading: boolean; error: string; downloadingId: string | null; downloadError: string;
  onDownload: (id: string) => void; onRetry: () => void; onClose: () => void; nextDisabled: boolean;
}) {
  if (!visible) return null;
  return (
    <div className="sheet-overlay setoran-sheet-overlay" role="presentation" onClick={onClose}>
      <section className="setoran-sheet" role="dialog" aria-modal="true" aria-labelledby="ba-history-title"
        onClick={event => event.stopPropagation()}>
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-heading">
          <div>
            <h2 id="ba-history-title">Riwayat Berita Acara</h2>
            <p className="muted">Unduh berita acara yang sudah ditandatangani lengkap.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="history-period-row">
          <button type="button" className="calendar-nav" aria-label="Periode sebelumnya"
            onClick={() => onPeriodChange(shiftPeriod(period, -1))}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <strong>{formatPeriod(period)}</strong>
          <button type="button" className="calendar-nav" aria-label="Periode berikutnya" disabled={nextDisabled}
            onClick={() => onPeriodChange(shiftPeriod(period, 1))}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
        {downloadError && <p className="alert" role="alert">{downloadError}</p>}
        <div className="setoran-sheet-body">
          {loading && <p className="muted" role="status">Memuat riwayat berita acara…</p>}
          {error && !loading && <p className="alert" role="alert">{error}</p>}
          {!loading && !error && !items.length && (
            <p className="empty">Belum ada berita acara yang ditandatangani lengkap pada periode ini.</p>
          )}
          {!loading && !error && items.map(item => (
            <button key={item.id} type="button" className="secondary setoran-download"
              disabled={downloadingId !== null} onClick={() => onDownload(item.id)}>
              {downloadingId === item.id
                ? 'Menyiapkan…'
                : `Unduh BA ${formatPeriod(item.period || period)}${item.officer_name ? ' - ' + item.officer_name : ''}`}
            </button>
          ))}
        </div>
        <div className="field-actions setoran-sheet-actions">
          {error && !loading && <button type="button" className="secondary" onClick={onRetry}>Coba muat ulang</button>}
          <button type="button" className="secondary" disabled={downloadingId !== null} onClick={onClose}>Tutup</button>
        </div>
      </section>
    </div>
  );
}

export function BaDocument({ account, target, offline, onBack, onSigned, backLabel = 'Kembali ke setoran', initialSigning = false }: {
  account: string; target: Target; offline: boolean; onBack: () => void;
  onSigned?: (result: Submission) => void; backLabel?: string; initialSigning?: boolean;
}) {
  const [document, setDocument] = useState<BaText>();
  const [versions, setVersions] = useState<BaVersion[]>();
  const [pdfLink, setPdfLink] = useState('');
  const [signing, setSigning] = useState(initialSigning);
  const [submitting, setSubmitting] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (offline) return;
    let active = true;
    void submissionApi.readBa(account, target.id, target.tier).then(item => {
      if (active) setDocument(item);
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    });
    return () => { active = false; };
  }, [account, offline, target.id, target.tier]);

  async function preparePdf() {
    setBusy(true);
    setPdfLink('');
    setError('');
    try {
      const data = await submissionApi.pdf(account, target.id, target.tier);
      const url = new URL(data.download_url);
      if (url.protocol !== 'https:') throw new Error('Alamat unduhan PDF tidak valid.');
      setPdfLink(url.href);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function readVersions() {
    setBusy(true);
    setError('');
    try {
      setVersions(await submissionApi.versions(account, target.id, target.tier));
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function sign(png: string) {
    if (!target.action || !onSigned || !document || offline || !navigator.onLine || needsRefresh) {
      throw new Error('Muat ulang Berita Acara dengan koneksi aktif sebelum menandatangani.');
    }
    setSubmitting(true);
    try {
      const { kind, version } = target.action;
      const result = await withFieldLock(account, async () => {
        if (kind === 'sign') {
          const [entries, visits, skips, corrections] = await Promise.all([
            storage.entries(account), storage.visits(account), storage.skips(account), storage.corrections(account),
          ]);
          const pending = [...entries, ...visits, ...skips].some(item => item.period === document.period && item.state !== 'synced')
            || corrections.some(item => item.source.period === document.period && item.state !== 'synced');
          if (pending) throw new Error('Sinkronkan atau tinjau catatan lokal periode ini sebelum menandatangani.');
        }
        return submissionApi.sign(account, target.id, kind, version, png);
      });
      onSigned(result);
    } catch (failure) {
      if (failure instanceof ApiError && (failure.status === 0 || failure.status === 409 || failure.status >= 500)) {
        setNeedsRefresh(true);
        setSigning(false);
        setError('Status tanda tangan perlu dikonfirmasi. Kembali ke Setoran dan muat ulang sebelum mencoba lagi.');
        return;
      }
      throw failure;
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="panel document-panel" aria-labelledby="ba-title">
      <StackHeader title={document?.title ?? 'Berita Acara'} backLabel={backLabel} titleId="ba-title" disabled={submitting} onBack={onBack} />
      {offline ? <p className="alert">Sambungkan internet untuk membuka Berita Acara.</p> : !document ? (
        <>{!error && <p role="status">Memuat dokumen…</p>}</>
      ) : (
        <>
          <p className="muted">{[document.ba_number, document.form_code, document.period].filter(Boolean).join(' · ')}</p>
          {document.draft_warning && <p className="notice">{document.draft_warning}</p>}
          <dl className="amount-list">{document.table.map((row, index) => (
            <div key={row.label + index}><dt>{row.label}</dt><dd>{row.value}</dd></div>
          ))}</dl>
          {document.statements.map((statement, index) => <p className="ba-statement" key={index}>{statement}</p>)}
          {target.action && !needsRefresh && (signing ? (
            <SignatureForm onSubmit={sign} onCancel={() => setSigning(false)} />
          ) : (
            <button className="primary" type="button" onClick={() => setSigning(true)}>
              {target.action.kind === 'countersign' ? 'Tanda tangani sebagai keuangan' : 'Tanda tangani sebagai petugas'}
            </button>
          ))}
          <div className="document-actions">
            {(target.status === 'FINAL' || target.status === 'FINAL_NOL') && (
              pdfLink ? (
                <a className="secondary button-link" href={pdfLink} target="_blank" rel="noreferrer">Buka PDF</a>
              ) : (
                <button type="button" className="secondary" disabled={busy} onClick={() => void preparePdf()}>
                  Siapkan unduhan PDF
                </button>
              )
            )}
            <button type="button" className="link" disabled={busy} onClick={() => void readVersions()}>Versi Berita Acara</button>
          </div>
          {versions && (
            <ul className="version-list">
              {versions.map(version => <li key={version.version}>
                Versi {version.version} · {version.status}{version.is_current ? ' · Saat ini' : ' · Arsip'}
              </li>)}
            </ul>
          )}
        </>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
    </section>
  );
}

export function SetoranPage({ user, offline, pendingForPeriod, refreshKey }: {
  user: PwaUser; offline: boolean; pendingForPeriod?: (period: string) => number; refreshKey?: number;
}) {
  const [content, setContent] = useState<Content>();
  const [period, setPeriod] = useState<string>();
  const [target, setTarget] = useState<Target>();
  const [startSigning, setStartSigning] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [periodInfo, setPeriodInfo] = useState<PeriodInfo>();
  const [previewTarget, setPreviewTarget] = useState<Target>();
  const [previewBa, setPreviewBa] = useState<BaText>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyPeriod, setHistoryPeriod] = useState('');
  const [historyItems, setHistoryItems] = useState<BaArchive[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const request = useRef(0);
  const previewRequest = useRef(0);
  const account = user.id;
  const role = user.role;

  useEffect(() => {
    const version = ++request.current;
    if (offline) {
      setLoading(false);
      return;
    }
    setContent(undefined);
    setLoading(true);
    setError('');
    async function load() {
      try {
        if (role === 'PETUGAS') {
          const submission = await submissionApi.mine(account);
          if (version !== request.current) return;
          setContent({ kind: 'petugas', submission, archives: [] });
          const archives = await submissionApi.signedHistory(account);
          if (version === request.current) setContent({ kind: 'petugas', submission, archives });
        } else {
          const result = await submissionApi.finance(account, period);
          if (version === request.current) setContent({ kind: 'keuangan', ...result });
        }
      } catch (failure) {
        if (version === request.current) setError(failureMessage(failure));
      } finally {
        if (version === request.current) setLoading(false);
      }
    }
    void load();
    return () => { request.current++; };
  }, [account, role, period, offline, revision, refreshKey]);

  const shownPeriod = content?.kind === 'petugas' ? content.submission.period : content?.period;
  const pending = shownPeriod ? pendingForPeriod?.(shownPeriod) ?? 0 : 0;
  const pickup = content?.kind === 'petugas' ? content.submission : undefined;

  useEffect(() => {
    if (offline || !shownPeriod) {
      setPeriodInfo(undefined);
      return;
    }
    let active = true;
    void api.periodInfo(account, shownPeriod).then(info => {
      if (active) setPeriodInfo(info);
    }).catch(() => {
      if (active) setPeriodInfo(undefined);
    });
    return () => { active = false; };
  }, [account, offline, shownPeriod, revision]);

  useEffect(() => {
    if (!historyVisible || offline || !historyPeriod) return;
    let active = true;
    setHistoryLoading(true);
    setHistoryError('');
    if (role === 'PETUGAS') {
      void submissionApi.signedHistory(account).then(items => {
        if (active) setHistoryItems(items.filter(item => !item.period || item.period === historyPeriod));
      }).catch(failure => {
        if (active) setHistoryError(failureMessage(failure));
      }).finally(() => {
        if (active) setHistoryLoading(false);
      });
    } else {
      void submissionApi.finance(account, historyPeriod).then(result => {
        if (active) setHistoryItems(result.archives);
      }).catch(failure => {
        if (active) setHistoryError(failureMessage(failure));
      }).finally(() => {
        if (active) setHistoryLoading(false);
      });
    }
    return () => { active = false; };
  }, [account, role, offline, historyVisible, historyPeriod, revision]);

  function choose(next: Target) {
    setNotice('');
    setStartSigning(false);
    setTarget(next);
  }

  function back() {
    setTarget(undefined);
    setStartSigning(false);
    setRevision(value => value + 1);
  }

  function signed(result: Submission) {
    back();
    if (result.status === 'FINAL') setNotice('Tanda tangan tersimpan. Berita Acara sudah final.');
    else if (result.bendahara_signer_id) setNotice('Tanda tangan keuangan tersimpan. Setoran menunggu finalisasi.');
    else setNotice('Tanda tangan tersimpan. Setoran menunggu tanda tangan keuangan.');
  }

  async function openPreview(next: Target) {
    const version = ++previewRequest.current;
    setNotice('');
    setPreviewTarget(next);
    setPreviewBa(undefined);
    setPreviewError('');
    setPreviewLoading(true);
    try {
      const ba = await submissionApi.readBa(account, next.id, next.tier);
      if (version === previewRequest.current) setPreviewBa(ba);
    } catch (failure) {
      if (version === previewRequest.current) setPreviewError(failureMessage(failure));
    } finally {
      if (version === previewRequest.current) setPreviewLoading(false);
    }
  }

  function closePreview() {
    previewRequest.current += 1;
    setPreviewTarget(undefined);
    setPreviewBa(undefined);
    setPreviewError('');
    setPreviewLoading(false);
  }

  function signFromPreview() {
    if (!previewTarget?.action) return;
    const next = previewTarget;
    closePreview();
    setStartSigning(true);
    setTarget(next);
  }

  async function downloadBa(submissionId: string) {
    if (downloadingId) return;
    setDownloadingId(submissionId);
    setDownloadError('');
    try {
      const data = await submissionApi.pdf(account, submissionId);
      const url = new URL(data.download_url);
      if (url.protocol !== 'https:') throw new Error('Alamat unduhan PDF tidak valid.');
      window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch (failure) {
      setDownloadError(failureMessage(failure));
    } finally {
      setDownloadingId(null);
    }
  }

  if (target) {
    const blocked = role === 'PETUGAS' && content?.kind === 'petugas'
      && (pendingForPeriod?.(content.submission.period) ?? 0) > 0;
    const visibleTarget = blocked && target.tier !== 'branch' ? { ...target, action: undefined } : target;
    return <BaDocument key={target.id} account={account} target={visibleTarget} offline={offline}
      initialSigning={startSigning} onBack={back} onSigned={signed} />;
  }

  const inboxTotal = content?.kind === 'keuangan' ? content.inbox.reduce((total, item) => total + item.total, 0) : 0;
  const nextHistoryDisabled = !historyPeriod || historyPeriod >= (shownPeriod ?? currentJakartaPeriod());

  return (
    <section aria-labelledby="setoran-title">
      <div className="section-title setoran-heading">
        <div>
          <h1 id="setoran-title">{role === 'PETUGAS' ? 'Setoran Saya' : 'Laporan'}</h1>
          {shownPeriod && <p>Periode {formatPeriod(shownPeriod)}</p>}
        </div>
        <button className="secondary" type="button" disabled={loading || offline} onClick={() => setRevision(value => value + 1)}>Muat ulang</button>
      </div>
      {offline && <p className="alert">Sambungkan internet untuk memuat setoran dan menandatangani Berita Acara.</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {pending > 0 && <p className="notice">{pending} catatan lokal periode ini masih menunggu sinkronisasi atau perlu ditinjau. Ringkasan berasal dari transaksi server.</p>}
      {loading && !content && <p className="muted" role="status">Memuat setoran…</p>}

      {!offline && pickup && (
        <section className="panel setoran-card" aria-labelledby="setoran-card-title">
          <div className="setoran-card-head">
            <PeriodChip info={periodInfo} />
            <span className={'status ' + (pickup.status === 'FINAL' ? 'synced' : 'queued')}>{submissionLabel(pickup)}</span>
          </div>
          <p className="muted setoran-card-period" id="setoran-card-title">Periode aksi {formatPeriod(pickup.period)}</p>
          <strong className="dashboard-amount">{rupiah.format(pickup.total_amount)}</strong>
          <p className="muted">{pickup.collection_count} kaleng • Bisyaroh {rupiah.format(pickup.bisyaroh_amount)} • Bersih {rupiah.format(pickup.net_amount)}</p>
          <p className="muted">
            PPK: {pickup.status === 'DRAFT' ? 'belum' : 'sudah'} • Bendahara: {pickup.status === 'FINAL' ? 'sudah' : 'belum'}
          </p>
          <div className="setoran-card-actions">
            <button type="button" className="setoran-card-row"
              onClick={() => void openPreview({ id: pickup.id, status: pickup.status, tier: 'ppk' })}>
              <span className="dashboard-link-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                  strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                  <path d="M14 3v5h5M8 13h8m-8 4h8" />
                </svg>
              </span>
              <span className="dashboard-link-text">
                <strong>Baca draf berita acara</strong>
                <small>Lihat dokumen sebelum menandatangani</small>
              </span>
            </button>
            {pickup.status === 'DRAFT' && pending === 0 ? (
              <button type="button" className="setoran-card-row"
                onClick={() => { setStartSigning(true); setTarget({ id: pickup.id, status: pickup.status, action: { kind: 'sign', version: pickup.version } }); }}>
                <span className="dashboard-link-icon gold" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 20h4l10-10-4-4L4 16v4zm12-12l2-2a2 2 0 0 1 3 3l-2 2" />
                  </svg>
                </span>
                <span className="dashboard-link-text">
                  <strong>Tanda tangani di HP ini</strong>
                  <small>Penandatanganan PPK pada kanvas</small>
                </span>
              </button>
            ) : (
              <p className="muted">
                {pickup.status === 'DRAFT' && pending > 0
                  ? 'Sinkronkan catatan lokal periode ini sebelum menandatangani.'
                  : 'Penandatanganan dilakukan bersama bendahara (2 HP).'}
              </p>
            )}
          </div>
        </section>
      )}

      {!offline && content?.kind === 'petugas' && (
        <button type="button" className="setoran-card-row setoran-history-card"
          onClick={() => { setHistoryPeriod(content.submission.period); setHistoryVisible(true); setDownloadError(''); }}>
          <span className="dashboard-link-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 1 2.6 6.4M3 8v4h4m5-5v5l3 2" />
            </svg>
          </span>
          <span className="dashboard-link-text">
            <strong>Riwayat Berita Acara</strong>
            <small>{content.archives.length} berita acara sudah ditandatangani lengkap · Pilih periode untuk mengunduh</small>
          </span>
        </button>
      )}

      {!offline && !loading && content?.kind === 'keuangan' && (
        <>
          <section className="panel setoran-rekap-card" aria-labelledby="setoran-rekap-title">
            <div className="setoran-rekap-head">
              <div>
                <h2 id="setoran-rekap-title">Rekap Berita Acara PPK</h2>
                <p className="muted">Laporan periode {formatPeriod(content.period)}</p>
              </div>
              <PeriodChip info={periodInfo} />
            </div>
            <div className="setoran-rekap-metrics">
              <div><span className="muted">Draft menunggu</span><strong>{content.inbox.length}</strong></div>
              <div><span className="muted">Total nilai</span><strong>{rupiah.format(inboxTotal)}</strong></div>
            </div>
          </section>
          <PeriodReminders key={`${account}:${content.period}:${revision}`} account={account}
            role={role} period={content.period} />
          <div className="setoran-section">
            <PeriodControls period={content.period} disabled={loading} onChange={setPeriod} />
            <h2>Tanda tangan BA PPK</h2>
            {!content.inbox.length && <p className="empty">Tidak ada antrean tanda tangan periode {formatPeriod(content.period)}.</p>}
            <ul className="task-list">
              {content.inbox.map(item => {
                const previewTarget: Target = {
                  id: item.submission_id, status: 'PPK_SIGNED',
                  action: { kind: 'countersign', version: item.version },
                };
                return (
                  <li key={item.submission_id}>
                    {item.needs_force ? (
                      <div className="panel setoran-inbox-blocked">
                        <div className="history-top">
                          <div><strong>{item.officer_name || 'Petugas'}</strong><small>{rupiah.format(item.total)}</small></div>
                          <span className="status queued">Perlu admin</span>
                        </div>
                        <p className="notice">Masih ada tugas ACTIVE — teruskan ke Admin Ranting.</p>
                      </div>
                    ) : (
                      <button className="task-item setoran-inbox-card" type="button"
                        onClick={() => void openPreview(previewTarget)}>
                        <span>
                          <strong>{item.officer_name || 'Petugas'}</strong>
                          <small>{rupiah.format(item.total)} · Baca lalu tandatangani</small>
                        </span>
                        <span className="status queued">Menunggu bendahara</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <button type="button" className="setoran-card-row setoran-history-card"
            onClick={() => { setHistoryPeriod(content.period); setHistoryVisible(true); setDownloadError(''); }}>
            <span className="dashboard-link-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 1 2.6 6.4M3 8v4h4m5-5v5l3 2" />
              </svg>
            </span>
            <span className="dashboard-link-text">
              <strong>Riwayat Berita Acara</strong>
              <small>{content.archives.length} arsip tersedia · Pilih periode untuk mengunduh</small>
            </span>
          </button>
        </>
      )}

      {previewTarget && (
        <BaPreviewSheet visible ba={previewBa} loading={previewLoading} error={previewError}
          onClose={closePreview}
          onSign={previewTarget.action && !(role === 'PETUGAS' && pending > 0) ? signFromPreview : undefined} />
      )}
      {historyVisible && historyPeriod && (
        <BaHistorySheet visible period={historyPeriod}
          onPeriodChange={next => { setDownloadError(''); setHistoryPeriod(next); }}
          items={historyItems} loading={historyLoading} error={historyError}
          downloadingId={downloadingId} downloadError={downloadError}
          onDownload={id => void downloadBa(id)}
          onRetry={() => setRevision(value => value + 1)}
          onClose={() => { setHistoryVisible(false); setDownloadError(''); }}
          nextDisabled={nextHistoryDisabled} />
      )}
    </section>
  );
}
