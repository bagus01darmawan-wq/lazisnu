import { useEffect, useState } from 'react';
import { failureMessage, rupiah } from './domain.ts';
import { officeApi } from './office-api.ts';
import type { BranchSubmission } from './office-api.ts';
import { formatPeriod, PeriodControls } from './period-controls.tsx';
import { BaDocument } from './setoran.tsx';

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

  return (
    <section className="office-stack" aria-labelledby="recap-title">
      <div className="section-title setoran-heading">
        <div><h1 id="recap-title">{district ? 'Rekap MWC' : 'Setoran ranting'}</h1>{shownPeriod && <p>{formatPeriod(shownPeriod)}</p>}</div>
        <button className="secondary" type="button" disabled={loading || offline} onClick={() => setRevision(value => value + 1)}>
          Muat ulang
        </button>
      </div>
      {shownPeriod && <PeriodControls period={shownPeriod} disabled={loading || offline} onChange={setPeriod} />}
      {offline && <p className="notice">Sambungkan internet untuk membuka rekap dan Berita Acara.</p>}
      {loading && <p className="muted" role="status">Memuat rekap…</p>}
      {error && !offline && <p className="alert" role="alert">{error}</p>}
      {!district && (
        <p className="notice">
          Kelola setoran ranting melalui web dashboard. Kunci ranting & tanda tangan tingkat ranting dilakukan di HP bendahara MWC.
        </p>
      )}
      {!offline && report && (report.recap
        ? <DistrictReport data={report.recap} submissions={report.submissions} onOpen={setDetail} />
        : <BranchReports items={report.submissions} onOpen={setDetail} />)}
    </section>
  );
}
