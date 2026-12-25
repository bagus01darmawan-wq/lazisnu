import { useEffect, useRef, useState } from 'react';
import { ApiError } from './api.ts';
import { failureMessage, rupiah } from './domain.ts';
import { officeApi } from './office-api.ts';
import type { BranchSubmission } from './office-api.ts';
import { currentPeriod, formatPeriod, PeriodControls } from './period-controls.tsx';
import { rantingApi } from './ranting-api.ts';
import type { BranchDashboard, RantingSetoranItem } from './ranting-api.ts';
import { BaDocument, BaPreviewSheet } from './setoran.tsx';
import { submissionApi } from './submissions-api.ts';
import type { BaText } from './submissions-api.ts';

type ReportData = Awaited<ReturnType<typeof officeApi.reports>>;
const reportStatus = { DRAFT: 'Draf', FINAL: 'Final', FINAL_NOL: 'Final Rp0', BELUM_LAPOR: 'Belum lapor' };
const flagLabels: Record<string, string> = {
  MASIH_DRAFT: 'Masih berupa draf',
  SELISIH_TANPA_ALASAN: 'Selisih bagian MWC tanpa alasan',
  GABUNG_PERIODE: 'Gabungan periode',
  INSIDEN_HP_HILANG: 'Insiden perangkat hilang',
  INSIDEN_KOREKSI_ADMIN: 'Koreksi admin',
  MEMUAT_AGREGAT: 'Memuat agregat darurat',
};

function DistrictReport({ data, submissions, onOpen }: {
  data: NonNullable<ReportData['recap']>;
  submissions: BranchSubmission[];
  onOpen: (item: BranchSubmission) => void;
}) {
  const ranting = data.kartu_ranting;
  const program = data.kartu_program;
  const reports = new Map(submissions.map(item => [item.branch_id, item]));

  return (
    <>
      <div className="recap-totals">
        <section className="panel" aria-labelledby="recap-ranting-title">
          <h2 id="recap-ranting-title">Perolehan ranting</h2>
          <strong className="dashboard-amount">{rupiah.format(ranting.total)}</strong>
          <dl className="amount-list">
            <div><dt>Bagian MWC</dt><dd>{rupiah.format(ranting.share_mwc)}</dd></div>
            <div><dt>Lapor</dt><dd>{ranting.reported_count}</dd></div>
            <div><dt>Final Rp0</dt><dd>{ranting.final_nol_count}</dd></div>
            <div><dt>Belum lapor</dt><dd>{ranting.belum_lapor_count}</dd></div>
          </dl>
        </section>
        <section className="panel" aria-labelledby="recap-program-title">
          <h2 id="recap-program-title">Perolehan Program MWC</h2>
          <strong className="dashboard-amount">{rupiah.format(program.total)}</strong>
          <dl className="amount-list">
            <div><dt>Setoran bersih</dt><dd>{rupiah.format(program.bersih)}</dd></div>
            <div><dt>Lapor</dt><dd>{program.reported_count}</dd></div>
            <div><dt>Belum lapor</dt><dd>{program.belum_lapor_count}</dd></div>
          </dl>
        </section>
      </div>
      <section className="setoran-section" aria-labelledby="recap-branches-title">
        <h2 id="recap-branches-title">Laporan per wilayah</h2>
        {!data.rows.length && <p className="empty">Belum ada wilayah dalam cakupan akun ini.</p>}
        <ul className="task-list">
          {data.rows.map(row => {
            const report = reports.get(row.branch_id);
            const flags = row.flags.flatMap(flag => Object.hasOwn(flagLabels, flag) ? [flagLabels[flag]] : []);
            return (
              <li className="history-item" key={row.branch_id}>
                <div className="history-top">
                  <div><strong>{row.branch_name}</strong><small>{row.kind === 'PROGRAM_MWC' ? 'Program MWC' : 'Ranting'}</small></div>
                  <span className={'status ' + (row.status === 'BELUM_LAPOR' ? 'queued' : 'synced')}>{reportStatus[row.status]}</span>
                </div>
                {row.status !== 'BELUM_LAPOR' && <p><strong>{rupiah.format(row.total)}</strong></p>}
                {row.selisih_share !== 0 && <p className="muted">Selisih bagian MWC {rupiah.format(row.selisih_share)}</p>}
                {flags.length > 0 && <p className="muted">{flags.join(' · ')}</p>}
                {report && (
                  <button className="link compact" type="button" aria-label={'Buka Berita Acara ' + row.branch_name}
                    onClick={() => onOpen(report)}>Buka Berita Acara</button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

function BranchReports({ items, onOpen }: {
  items: BranchSubmission[]; onOpen: (item: BranchSubmission) => void;
}) {
  if (!items.length) return <p className="empty">Belum ada setoran ranting untuk periode ini.</p>;

  return (
    <ul className="task-list">
      {items.map(item => (
        <li className="panel" key={item.id}>
          <div className="history-top">
            <div><h2>{item.branch_name ?? 'Setoran ranting'}</h2>{item.ba_number && <small>{item.ba_number}</small>}</div>
            <span className={'status ' + (item.status === 'DRAFT' ? 'queued' : 'synced')}>{reportStatus[item.status]}</span>
          </div>
          <dl className="amount-list">
            <div><dt>Total infak</dt><dd>{rupiah.format(item.total_amount)}</dd></div>
            <div><dt>Bisyaroh</dt><dd>{rupiah.format(item.bisyaroh_total)}</dd></div>
            <div><dt>Bagian MWC</dt><dd>{rupiah.format(item.share_mwc)}</dd></div>
            <div><dt>Setoran bersih</dt><dd>{rupiah.format(item.net_amount)}</dd></div>
          </dl>
          <button className="secondary" type="button" onClick={() => onOpen(item)}>Buka Berita Acara</button>
        </li>
      ))}
    </ul>
  );
}

// Bagian Admin Ranting mengikuti tab Rekap mobile: ringkasan ranting, daftar setoran
// PPK, lalu memfinalkan setoran macet / membuka kembali setoran FINAL dengan alasan.
type ReasonMode = 'force' | 'reopen';
const setoranStatus = { DRAFT: 'Draf', PPK_SIGNED: 'Menunggu finalisasi', FINAL: 'Final' };

function RantingSetoran({ items, downloadingId, onPreview, onDownload, onReason }: {
  items: RantingSetoranItem[]; downloadingId: string | null;
  onPreview: (item: RantingSetoranItem) => void; onDownload: (item: RantingSetoranItem) => void;
  onReason: (mode: ReasonMode, item: RantingSetoranItem) => void;
}) {
  if (!items.length) return <p className="empty">Belum ada setoran PPK untuk periode ini.</p>;

  return (
    <ul className="task-list">
      {items.map(item => (
        <li className="panel" key={item.submission_id}>
          <div className="history-top">
            <div><strong>{item.officer_name || 'Petugas'}</strong><small>{item.branch_name}</small></div>
            <span className={'status ' + (item.status === 'FINAL' ? 'synced' : 'queued')}>{setoranStatus[item.status]}</span>
          </div>
          <strong className="dashboard-amount">{rupiah.format(item.total)}</strong>
          {item.needs_force && (
            <p className="notice recap-force-note">
              Masih ada tugas ACTIVE. Baca BA dulu, lalu Admin Ranting dapat memfinalkan dengan alasan.
            </p>
          )}
          <div className="recap-actions">
            <button type="button" className="secondary" onClick={() => onPreview(item)}>Baca BA</button>
            {item.status === 'FINAL' && (
              <button type="button" className="secondary" disabled={downloadingId !== null} onClick={() => onDownload(item)}>
                {downloadingId === item.submission_id ? 'Menyiapkan…' : 'Unduh PDF'}
              </button>
            )}
            {item.status === 'PPK_SIGNED' && item.needs_force && (
              <button type="button" className="primary" onClick={() => onReason('force', item)}>Force finalize</button>
            )}
            {item.status === 'FINAL' && (
              <button type="button" className="secondary" onClick={() => onReason('reopen', item)}>Buka kembali</button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ReasonSheet({ mode, item, busy, error, onDismiss, onConfirm }: {
  mode: ReasonMode; item: RantingSetoranItem; busy: boolean; error: string;
  onDismiss: () => void; onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const force = mode === 'force';
  const minLength = force ? 5 : 10;
  const label = force ? 'Force finalize' : 'Buka kembali';
  const ready = reason.trim().length >= minLength;

  function dismiss() {
    if (busy) return;
    onDismiss();
  }

  return (
    <div className="sheet-overlay setoran-sheet-overlay" role="presentation" onClick={dismiss}>
      <section className="setoran-sheet" role="dialog" aria-modal="true" aria-labelledby="reason-title"
        onClick={event => event.stopPropagation()}>
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-heading">
          <div>
            <h2 id="reason-title">{force ? 'Force finalize setoran' : 'Buka kembali setoran FINAL'}</h2>
            <p className="muted">{item.officer_name || 'Petugas'} • {item.branch_name} • {rupiah.format(item.total)}</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" disabled={busy} onClick={dismiss}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="setoran-sheet-body">
          <p className="recap-reason-hint">
            {force
              ? 'Setoran macet karena masih ada tugas ACTIVE. Alasan dicatat untuk audit.'
              : 'FINAL dikembalikan ke DRAFT; tanda tangan PPK & Bendahara hangus dan jendela koreksi 48 jam dibuka.'}
          </p>
          <label className="sheet-label" htmlFor="reason-input">Alasan (min {minLength} karakter)</label>
          <textarea id="reason-input" rows={3} maxLength={255} value={reason} disabled={busy}
            placeholder={force
              ? 'Contoh: PPK sakit, sisa 1 kaleng disusulkan admin'
              : 'Contoh: ada koreksi nominal dari PPK, dibuka untuk betulkan BA'}
            onChange={event => setReason(event.target.value)} />
          {!ready && <p className="muted sheet-hint">Isi alasan minimal {minLength} karakter untuk melanjutkan.</p>}
          {error && <p className="alert" role="alert">{error}</p>}
        </div>
        <div className="field-actions setoran-sheet-actions">
          <button type="button" className="secondary" disabled={busy} onClick={dismiss}>Batal</button>
          <button type="button" className="primary" disabled={!ready || busy} onClick={() => onConfirm(reason.trim())}>
            {busy ? 'Memproses…' : label}
          </button>
        </div>
      </section>
    </div>
  );
}

function RantingRecap({ account, period, revision, onChanged }: {
  account: string; period?: string; revision: number; onChanged: () => void;
}) {
  const [dashboard, setDashboard] = useState<BranchDashboard>();
  const [dashboardError, setDashboardError] = useState('');
  const [items, setItems] = useState<RantingSetoranItem[]>();
  const [setoranError, setSetoranError] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<RantingSetoranItem>();
  const [previewBa, setPreviewBa] = useState<BaText>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [reason, setReason] = useState<{ mode: ReasonMode; item: RantingSetoranItem }>();
  const [reasonBusy, setReasonBusy] = useState(false);
  const [reasonError, setReasonError] = useState('');
  const request = useRef(0);
  const previewRequest = useRef(0);

  // Ringkasan dan daftar dimuat terpisah: satu yang gagal tidak menghapus yang lain.
  useEffect(() => {
    const version = ++request.current;
    setDashboard(undefined);
    setItems(undefined);
    setDashboardError('');
    setSetoranError('');
    setLoading(true);
    void rantingApi.branchDashboard(account, period).then(data => {
      if (version === request.current) setDashboard(data);
    }).catch(failure => {
      if (version === request.current) setDashboardError(failureMessage(failure));
    });
    void rantingApi.rantingSetoran(account, period).then(data => {
      if (version === request.current) setItems(data.items);
    }).catch(failure => {
      if (version === request.current) setSetoranError(failureMessage(failure));
    }).finally(() => {
      if (version === request.current) setLoading(false);
    });
    return () => { request.current++; };
  }, [account, period, revision]);

  async function openPreview(item: RantingSetoranItem) {
    const version = ++previewRequest.current;
    setActionError('');
    setPreview(item);
    setPreviewBa(undefined);
    setPreviewError('');
    setPreviewLoading(true);
    try {
      const ba = await submissionApi.readBa(account, item.submission_id);
      if (version === previewRequest.current) setPreviewBa(ba);
    } catch (failure) {
      if (version === previewRequest.current) setPreviewError(failureMessage(failure));
    } finally {
      if (version === previewRequest.current) setPreviewLoading(false);
    }
  }

  function closePreview() {
    previewRequest.current += 1;
    setPreview(undefined);
    setPreviewBa(undefined);
    setPreviewError('');
    setPreviewLoading(false);
  }

  async function downloadPdf(item: RantingSetoranItem) {
    if (downloadingId) return;
    setDownloadingId(item.submission_id);
    setActionError('');
    try {
      const data = await submissionApi.pdf(account, item.submission_id);
      const url = new URL(data.download_url);
      if (url.protocol !== 'https:') throw new Error('Alamat unduhan PDF tidak valid.');
      window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch (failure) {
      setActionError(failureMessage(failure));
    } finally {
      setDownloadingId(null);
    }
  }

  function openReason(mode: ReasonMode, item: RantingSetoranItem) {
    setActionError('');
    setReason({ mode, item });
  }

  async function submitReason(text: string) {
    if (!reason || reasonBusy) return;
    const { item, mode } = reason;
    setReasonBusy(true);
    setReasonError('');
    try {
      if (mode === 'force') await rantingApi.forceFinalize(account, item.submission_id, item.version, text);
      else await rantingApi.reopen(account, item.submission_id, item.version, text);
      setReason(undefined);
      onChanged();
    } catch (failure) {
      const message = failureMessage(failure);
      if (failure instanceof ApiError && (failure.status === 0 || failure.status === 409 || failure.status >= 500)) {
        // Status setoran tidak pasti lagi (mis. versi berubah): tutup lembar dan muat
        // ulang daftar. Pesan server tetap tampil apa adanya.
        setReason(undefined);
        setActionError(message);
        onChanged();
      } else {
        setReasonError(message);
      }
    } finally {
      setReasonBusy(false);
    }
  }

  return (
    <>
      {dashboardError && <p className="alert" role="alert">{dashboardError}</p>}
      {!dashboard && !dashboardError && <p className="muted" role="status">Memuat ringkasan…</p>}
      {dashboard && (
        <section className="panel" aria-labelledby="recap-ringkasan-title">
          <h2 id="recap-ringkasan-title">
            Ringkasan Ranting{dashboard.scope.branch_name ? ' • ' + dashboard.scope.branch_name : ''}
          </h2>
          <strong className="dashboard-amount">{rupiah.format(dashboard.summary.collection_nominal)}</strong>
          <p className="muted recap-meta">
            Petugas {dashboard.summary.total_officers} • Kaleng aktif {dashboard.summary.active_cans} •
            Tugas {dashboard.summary.task_closed}/{dashboard.summary.task_total}
          </p>
        </section>
      )}
      <section className="setoran-section" aria-labelledby="recap-setoran-title">
        <h2 id="recap-setoran-title">Setoran PPK</h2>
        {setoranError && <p className="alert" role="alert">{setoranError}</p>}
        {actionError && <p className="alert" role="alert">{actionError}</p>}
        {loading && !items && <p className="muted" role="status">Memuat setoran…</p>}
        {items && (
          <RantingSetoran items={items} downloadingId={downloadingId}
            onPreview={item => void openPreview(item)} onDownload={item => void downloadPdf(item)} onReason={openReason} />
        )}
      </section>
      {preview && (
        <BaPreviewSheet visible ba={previewBa} loading={previewLoading} error={previewError} onClose={closePreview} />
      )}
      {reason && (
        <ReasonSheet key={reason.mode + reason.item.submission_id} mode={reason.mode} item={reason.item}
          busy={reasonBusy} error={reasonError} onDismiss={() => setReason(undefined)} onConfirm={submitReason} />
      )}
    </>
  );
}

export function AdminRecapPage({ account, district, offline }: {
  account: string; district: boolean; offline: boolean;
}) {
  const [period, setPeriod] = useState<string>();
  const [report, setReport] = useState<ReportData>();
  const [detail, setDetail] = useState<BranchSubmission>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (offline) {
      setReport(undefined);
      setLoading(false);
      return;
    }
    let active = true;
    setReport(undefined);
    setLoading(true);
    setError('');
    void officeApi.reports(account, district, period).then(data => {
      if (active) setReport(data);
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [account, district, period, offline, revision]);

  if (detail) return (
    <BaDocument account={account} offline={offline} backLabel="Kembali ke rekap"
      target={{ id: detail.id, status: detail.status, tier: 'branch' }} onBack={() => {
        setDetail(undefined);
        setRevision(value => value + 1);
      }} />
  );

  const shownPeriod = period ?? report?.period;
  // Ringkasan ranting menolak periode masa depan: pemilih berhenti di bulan berjalan.
  const nextDisabled = !district && !!shownPeriod && shownPeriod >= currentPeriod();

  return (
    <section className="office-stack" aria-labelledby="recap-title">
      <div className="section-title setoran-heading">
        <div>
          <h1 id="recap-title">{district ? 'Rekap MWC' : 'Rekap'}</h1>
          {shownPeriod && <p>{formatPeriod(shownPeriod)}</p>}
        </div>
        <button className="secondary" type="button" disabled={loading || offline} onClick={() => setRevision(value => value + 1)}>
          Muat ulang
        </button>
      </div>
      {shownPeriod && (
        <PeriodControls period={shownPeriod} disabled={loading || offline} nextDisabled={nextDisabled} onChange={setPeriod} />
      )}
      {offline && <p className="notice">Sambungkan internet untuk membuka rekap dan Berita Acara.</p>}
      {loading && <p className="muted" role="status">Memuat rekap…</p>}
      {error && !offline && <p className="alert" role="alert">{error}</p>}
      {!district && !offline && (
        <RantingRecap account={account} period={period} revision={revision} onChanged={() => setRevision(value => value + 1)} />
      )}
      {!offline && report && (report.recap
        ? <DistrictReport data={report.recap} submissions={report.submissions} onOpen={setDetail} />
        : (
          <section className="setoran-section" aria-labelledby="recap-ba-title">
            <h2 id="recap-ba-title">Berita Acara Ranting</h2>
            <BranchReports items={report.submissions} onOpen={setDetail} />
          </section>
        ))}
    </section>
  );
}
