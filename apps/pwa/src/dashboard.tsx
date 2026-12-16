import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { dashboardApi } from './dashboard-api.ts';
import type { DateRange, RangeStats } from './dashboard-api.ts';
import { failureMessage, rupiah, time } from './domain.ts';
import type { DashboardSnapshot } from './domain.ts';
import { formatPeriod } from './period-controls.tsx';
import { PeriodReminders } from './period-reminders.tsx';
import { storage } from './storage.ts';

const jakartaDate = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });
const dayMs = 86_400_000;

function operationalDate(timestamp = Date.now()) {
  const { year, month, day } = Object.fromEntries(jakartaDate.formatToParts(timestamp).map(part => [part.type, part.value]));
  return year + '-' + month + '-' + day;
}

function formatDay(date: string) {
  return dayLabel.format(new Date(date + 'T00:00:00Z'));
}

const rangePresets = ['Hari ini', '7 hari', 'Bulan ini', 'Bulan lalu'] as const;
type RangePreset = (typeof rangePresets)[number];

function rangeFor(preset: RangePreset): DateRange {
  const end = operationalDate();
  if (preset === 'Hari ini') return { start: end, end };
  if (preset === 'Bulan ini') return { start: end.slice(0, 7) + '-01', end };
  if (preset === '7 hari') {
    return { start: new Date(Date.parse(end) - 6 * dayMs).toISOString().slice(0, 10), end };
  }
  const [year, month] = end.split('-').map(Number);
  return {
    start: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10),
  };
}

export function RangePage({ account, offline, revision, onBack }: {
  account: string; offline: boolean; revision: number; onBack: () => void;
}) {
  const [query, setQuery] = useState(() => rangeFor('Bulan ini'));
  const [draft, setDraft] = useState(query);
  const [result, setResult] = useState<{ query: DateRange; stats: RangeStats; fetchedAt: number }>();
  const [loading, setLoading] = useState(false);
  const [inputError, setInputError] = useState('');
  const [serverError, setServerError] = useState('');

  useEffect(() => {
    if (offline) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setServerError('');
    void dashboardApi.range(account, query).then(stats => {
      if (active) setResult({ query, stats, fetchedAt: Date.now() });
    }).catch(failure => {
      if (active) setServerError(failureMessage(failure));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [account, offline, revision, query]);

  function apply(next: DateRange) {
    setDraft(next);
    setInputError('');
    setServerError('');
    setQuery({ ...next });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (offline) return;
    const span = Date.parse(draft.end) - Date.parse(draft.start);
    if (!Number.isFinite(span) || span < 0) {
      setInputError('Pilih tanggal mulai yang sama dengan atau lebih awal dari tanggal akhir.');
      return;
    }
    if (span >= 366 * dayMs) {
      setInputError('Rentang statistik maksimal satu tahun.');
      return;
    }
    apply(draft);
  }

  const applied = result?.query.start === query.start && result?.query.end === query.end ? result : undefined;
  const stats = applied?.stats;

  return (
    <section className="dashboard" aria-labelledby="stats-title">
      <div className="section-title">
        <button type="button" className="link back" onClick={onBack}>‹ Beranda</button>
        <h1 id="stats-title">Statistik berdasarkan tanggal</h1>
      </div>
      <form className="panel form range-form" onSubmit={submit}>
        <div className="date-presets" role="group" aria-label="Pintasan rentang tanggal">
          {rangePresets.map(preset => (
            <button key={preset} className="secondary" type="button" disabled={offline} onClick={() => apply(rangeFor(preset))}>
              {preset}
            </button>
          ))}
        </div>
        <div className="date-fields">
          <div>
            <label htmlFor="stats-start">Tanggal mulai</label>
            <input id="stats-start" type="date" value={draft.start} required disabled={offline}
              onChange={event => { setDraft({ ...draft, start: event.target.value }); setInputError(''); }} />
          </div>
          <div>
            <label htmlFor="stats-end">Tanggal akhir</label>
            <input id="stats-end" type="date" value={draft.end} required disabled={offline}
              onChange={event => { setDraft({ ...draft, end: event.target.value }); setInputError(''); }} />
          </div>
        </div>
        {inputError && <p className="alert" role="alert">{inputError}</p>}
        <button className="primary" type="submit" disabled={offline || loading}>Tampilkan statistik</button>
      </form>
      {offline && <p className="notice">Sambungkan internet untuk memuat statistik berdasarkan tanggal.</p>}
      {loading && <p className="muted" role="status">Memuat statistik…</p>}
      {serverError && <p className="alert" role="alert">{serverError}</p>}
      {stats && applied && (
        <section className="panel" aria-labelledby="range-result-title">
          <h2 id="range-result-title">{formatDay(query.start)} – {formatDay(query.end)}</h2>
          <p className="muted">Data server · diperbarui {time.format(applied.fetchedAt)}</p>
          <dl className="amount-list dashboard-metrics">
            <div><dt>Total infak</dt><dd>{rupiah.format(stats.nominal_in_range)}</dd></div>
            <div><dt>Penjemputan</dt><dd>{stats.collected_in_range}</dd></div>
            <div><dt>Penjemputan Rp0</dt><dd>{stats.empty_in_range}</dd></div>
            <div><dt>Tidak dijemput</dt><dd>{stats.task_uncollected_in_range}</dd></div>
            <div><dt>Tugas selesai</dt><dd>{stats.task_closed_in_range}</dd></div>
            {stats.months_covered.length > 0 && <div><dt>Sisa tugas pada periode terkait</dt><dd>{stats.task_active_in_periods}</dd></div>}
          </dl>
          {stats.months_covered.length > 0 && (
            <p className="muted">Periode tugas yang tercakup · {stats.months_covered.map(formatPeriod).join(', ')}</p>
          )}
        </section>
      )}
    </section>
  );
}

export function DashboardPage({ account, offline, syncing, ready, revision, period, pickupCount, visitCount,
  onTasks, onRange, onSetoran }: {
  account: string; offline: boolean; syncing: boolean; ready: boolean; revision: number; period?: string;
  pickupCount: number; visitCount: number;
  onTasks: (kind: 'PICKUP' | 'VISIT') => void;
  onRange: () => void;
  onSetoran: () => void;
}) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>();
  const [summaryRange, setSummaryRange] = useState<'today' | 'week'>('today');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void storage.dashboard(account).then(previous => {
      if (active) {
        setSnapshot(current => !current || (previous && previous.fetchedAt > current.fetchedAt) ? previous : current);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [account]);

  useEffect(() => {
    if (offline || syncing || !ready) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    void dashboardApi.summary(account).then(current => {
      if (!active) return;
      setSnapshot(current);
      void storage.putDashboard(current).catch(() => {
        if (active) setError('Ringkasan terbaru tampil. Penyimpanan ringkasan untuk akses offline gagal.');
      });
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [account, offline, ready, revision, syncing]);

  const month = !period || snapshot?.period === period ? snapshot?.month : undefined;
  const stats = snapshot?.[summaryRange];
  const cachedDay = snapshot ? operationalDate(snapshot.fetchedAt) : undefined;
  const currentDay = cachedDay === operationalDate();

  return (
    <section className="dashboard" aria-labelledby="dashboard-title">
      <div className="section-title dashboard-heading">
        <span className="dashboard-kicker">RUANG KERJA PETUGAS</span>
        <h1 id="dashboard-title">Beranda</h1>
        <p>{snapshot ? 'Data server · diperbarui ' + time.format(snapshot.fetchedAt) : 'Ringkasan dan tugas lapangan Anda'}</p>
      </div>
      {offline && <p className="notice">{snapshot ? 'Menampilkan ringkasan server yang tersimpan.' : 'Sambungkan internet untuk memuat ringkasan pertama.'}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {!offline && !syncing && ready && period && (
        <PeriodReminders key={period} account={account} period={period} revision={revision} onSetoran={onSetoran} />
      )}
      {snapshot && stats ? (
        <>
          <section className="panel dashboard-total" aria-labelledby="dashboard-infak-title">
            <h2 id="dashboard-infak-title">Infak terkumpul</h2>
            <div className="mode-switch" role="group" aria-label="Rentang ringkasan infak">
              <button type="button" aria-pressed={summaryRange === 'today'} onClick={() => setSummaryRange('today')}>{currentDay ? 'Hari ini' : 'Harian'}</button>
              <button type="button" aria-pressed={summaryRange === 'week'} onClick={() => setSummaryRange('week')}>{currentDay ? 'Minggu ini' : 'Mingguan'}</button>
            </div>
            {cachedDay && !currentDay && <p className="muted">Ringkasan per {formatDay(cachedDay)}</p>}
            <strong className="dashboard-amount">{rupiah.format(stats.total_nominal)}</strong>
            <p>{stats.collected} penjemputan terkonfirmasi</p>
          </section>
          {month && (
            <section className="panel dashboard-period" aria-labelledby="dashboard-period-title">
              <h2 id="dashboard-period-title">Periode aksi {formatPeriod(snapshot.period)}</h2>
              <strong className="dashboard-amount">{rupiah.format(month.total_nominal)}</strong>
              <p>{month.collected} penjemputan terkonfirmasi</p>
              <div className="dashboard-progress">
                <progress max={month.task_total || 1} value={month.task_closed} aria-label="Progres tugas periode aksi" />
                <p>{month.task_closed} dari {month.task_total} tugas selesai · {month.task_active} aktif</p>
              </div>
              {snapshot.visits && snapshot.visits.total > 0 && (
                <p className="dashboard-visit-count">{snapshot.visits.completed} dari {snapshot.visits.total} tugas kunjungan tuntas</p>
              )}
            </section>
          )}
          {!month && period && <p className="muted">Ringkasan periode {formatPeriod(period)} menunggu data server.</p>}
        </>
      ) : loading || syncing ? (
        <p className="muted" role="status">Memuat ringkasan…</p>
      ) : null}
      <section className="dashboard-actions" aria-labelledby="dashboard-actions-title">
        <div className="dashboard-actions-heading"><h2 id="dashboard-actions-title">Tugas Anda</h2><span>AKSES CEPAT</span></div>
        <div className="dashboard-links">
          <button type="button" className="secondary dashboard-action" onClick={() => onTasks('PICKUP')}>
            <span className="action-symbol" aria-hidden="true">↗</span>
            <span><strong>Penjemputan</strong><small>{period ? pickupCount + ' tersedia di perangkat' : 'Lihat daftar tugas'}</small></span>
          </button>
          <button type="button" className="secondary dashboard-action" onClick={() => onTasks('VISIT')}>
            <span className="action-symbol" aria-hidden="true">↗</span>
            <span><strong>Kunjungan</strong><small>{period ? visitCount + ' tersedia di perangkat' : 'Kaleng nonaktif'}</small></span>
          </button>
          <button type="button" className="secondary range-link" onClick={onRange}>Statistik berdasarkan tanggal <span aria-hidden="true">→</span></button>
        </div>
      </section>
    </section>
  );
}
