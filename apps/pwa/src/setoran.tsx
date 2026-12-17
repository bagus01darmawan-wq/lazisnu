import { useEffect, useRef, useState } from 'react';
import { ApiError, withFieldLock } from './api.ts';
import { storage } from './storage.ts';
import { failureMessage, rupiah } from './domain.ts';
import type { PwaUser } from './domain.ts';
import { PeriodControls } from './period-controls.tsx';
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

export function BaDocument({ account, target, offline, onBack, onSigned, backLabel = 'Kembali ke setoran' }: {
  account: string; target: Target; offline: boolean; onBack: () => void;
  onSigned?: (result: Submission) => void; backLabel?: string;
}) {
  const [document, setDocument] = useState<BaText>();
  const [versions, setVersions] = useState<BaVersion[]>();
  const [pdfLink, setPdfLink] = useState('');
  const [signing, setSigning] = useState(false);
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
    <section className="panel document-panel">
      <button className="link back" type="button" disabled={submitting} onClick={onBack}>‹ {backLabel}</button>
      {offline ? <p className="alert">Sambungkan internet untuk membuka Berita Acara.</p> : !document ? (
        <><h1>Berita Acara</h1>{!error && <p role="status">Memuat dokumen…</p>}</>
      ) : (
        <>
          <h1>{document.title}</h1>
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

function Archives({ items, onOpen }: { items: BaArchive[]; onOpen: (item: Target) => void }) {
  return (
    <section className="setoran-section" aria-label="Riwayat Berita Acara">
      <h2>Riwayat Berita Acara</h2>
      {!items.length && <p className="empty">Belum ada Berita Acara final.</p>}
      <ul className="task-list">
        {items.map(item => (
          <li key={item.id}>
            <button type="button" className="task-item" onClick={() => onOpen({ id: item.id, status: 'FINAL' })}>
              <span><strong>{item.ba_number || item.officer_name || 'Berita Acara'}</strong><small>Periode {item.period}</small></span>
              <span className="code">Final</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SetoranPage({ user, offline, pendingForPeriod, refreshKey }: {
  user: PwaUser; offline: boolean; pendingForPeriod?: (period: string) => number; refreshKey?: number;
}) {
  const [content, setContent] = useState<Content>();
  const [period, setPeriod] = useState<string>();
  const [target, setTarget] = useState<Target>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const request = useRef(0);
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

  function choose(next: Target) {
    setNotice('');
    setTarget(next);
  }

  function back() {
    setTarget(undefined);
    setRevision(value => value + 1);
  }

  function signed(result: Submission) {
    back();
    if (result.status === 'FINAL') setNotice('Tanda tangan tersimpan. Berita Acara sudah final.');
    else if (result.bendahara_signer_id) setNotice('Tanda tangan keuangan tersimpan. Setoran menunggu finalisasi.');
    else setNotice('Tanda tangan tersimpan. Setoran menunggu tanda tangan keuangan.');
  }

  if (target) {
    const blocked = role === 'PETUGAS' && content?.kind === 'petugas'
      && (pendingForPeriod?.(content.submission.period) ?? 0) > 0;
    // Hide signing immediately if a queue item appears while the document is open.
    const visibleTarget = blocked && target.tier !== 'branch' ? { ...target, action: undefined } : target;
    return <BaDocument key={target.id} account={account} target={visibleTarget} offline={offline} onBack={back} onSigned={signed} />;
  }

  const shownPeriod = content?.kind === 'petugas' ? content.submission.period : content?.period;
  const pending = shownPeriod ? pendingForPeriod?.(shownPeriod) ?? 0 : 0;
  const pickup = content?.kind === 'petugas' ? content.submission : undefined;

  return (
    <section aria-labelledby="setoran-title">
      <div className="section-title setoran-heading">
        <div><h1 id="setoran-title">{role === 'PETUGAS' ? 'Setoran saya' : 'Setoran petugas'}</h1>
          {shownPeriod && <p>Periode {shownPeriod}</p>}</div>
        <button className="secondary" type="button" disabled={loading || offline} onClick={() => setRevision(value => value + 1)}>Muat ulang</button>
      </div>
      {offline && <p className="alert">Sambungkan internet untuk memuat setoran dan menandatangani Berita Acara.</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {pending > 0 && <p className="notice">{pending} catatan lokal periode ini masih menunggu sinkronisasi atau perlu ditinjau. Ringkasan berasal dari transaksi server.</p>}
      {loading && !content && <p className="muted" role="status">Memuat setoran…</p>}
      {!offline && pickup && (
        <div className="panel">
          <h2>Ringkasan setoran</h2>
          <dl className="amount-list">
            <div><dt>Penjemputan</dt><dd>{pickup.collection_count}</dd></div>
            <div><dt>Total donasi</dt><dd>{rupiah.format(pickup.total_amount)}</dd></div>
            <div><dt>Bisyaroh</dt><dd>{rupiah.format(pickup.bisyaroh_amount)}</dd></div>
            <div><dt>Setoran bersih</dt><dd>{rupiah.format(pickup.net_amount)}</dd></div>
          </dl>
          <p className="muted">{submissionLabel(pickup)}</p>
          <button className="primary after-list" type="button" onClick={() => choose({
            id: pickup.id, status: pickup.status,
            action: pickup.status === 'DRAFT' && pending === 0 ? { kind: 'sign', version: pickup.version } : undefined,
          })}>Buka Berita Acara</button>
        </div>
      )}
      {!offline && !loading && content?.kind === 'keuangan' && <PeriodReminders key={`${account}:${content.period}:${revision}`} account={account}
        role={role} period={content.period} />}
      {!offline && content?.kind === 'keuangan' && (
        <div className="setoran-section">
          <PeriodControls period={content.period} disabled={loading} onChange={setPeriod} />
          <h2>Menunggu tindak lanjut</h2>
          {!content.inbox.length && <p className="empty">Tidak ada setoran yang menunggu.</p>}
          <ul className="task-list">{content.inbox.map(item => (
            <li key={item.submission_id}>
              <button className="task-item" type="button" onClick={() => choose({
                id: item.submission_id, status: 'PPK_SIGNED',
                action: { kind: 'countersign', version: item.version },
              })}>
                <span><strong>{item.officer_name || 'Petugas'}</strong><small>{item.needs_force ? 'Tugas aktif masih tersisa' : 'Sudah ditandatangani petugas'}</small></span>
                <span>{rupiah.format(item.total)}</span>
              </button>
            </li>
          ))}</ul>
        </div>
      )}
      {!offline && content && <Archives items={content.archives.filter(item => item.id !== pickup?.id)} onOpen={choose} />}
    </section>
  );
}
