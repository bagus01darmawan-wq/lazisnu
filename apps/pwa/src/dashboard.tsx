import { useEffect, useRef, useState } from 'react';
import type { ReactNode, TouchEvent } from 'react';
import { StackHeader } from './app-header.tsx';
import { dashboardApi } from './dashboard-api.ts';
import type { DateRange, RangeStats } from './dashboard-api.ts';
import { failureMessage, rupiah, time } from './domain.ts';
import type { DashboardSnapshot } from './domain.ts';
import { PeriodReminders } from './field-information.tsx';
import { formatPeriod } from './period-controls.tsx';
import { RangeCalendar } from './range-calendar.tsx';
import { storage } from './storage.ts';

const jakartaDate = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });
const fullDateLabel = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta',
});
const dayMs = 86_400_000;

function operationalDate(timestamp = Date.now()) {
  const { year, month, day } = Object.fromEntries(jakartaDate.formatToParts(timestamp).map(part => [part.type, part.value]));
  return year + '-' + month + '-' + day;
}

function formatDay(date: string) {
  return dayLabel.format(new Date(date + 'T00:00:00Z'));
}

function parseDate(value: string) {
  return new Date(value + 'T00:00:00Z');
}

function isoDate(value: Date) {
  return value.toISOString().slice(0, 10);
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

function RingProgress({ closed, total }: { closed: number; total: number }) {
  const progress = total > 0 ? Math.min(100, Math.max(0, Math.round((closed / total) * 100))) : 0;
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (progress / 100) * circumference;
  return (
    <div className="ring-progress" role="img" aria-label={`${progress}% tugas selesai`}>
      <svg viewBox="0 0 74 74" width="74" height="74" aria-hidden="true">
        <circle className="ring-track" cx="37" cy="37" r={radius} fill="none" strokeWidth="7" />
        <circle className="ring-fill" cx="37" cy="37" r={radius} fill="none" strokeWidth="7"
          strokeDasharray={circumference} strokeDashoffset={offset}
          transform="rotate(-90 37 37)" strokeLinecap="round" />
      </svg>
      <span className="ring-progress-label"><strong>{progress}%</strong><small>TUGAS</small></span>
    </div>
  );
}

function SyncStatusIcon({ tone }: { tone: 'alert' | 'pending' | 'synced' }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {tone === 'alert' && (
        <>
          <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10z" />
          <path d="M12 9.5v4m0 2h.01" />
        </>
      )}
      {tone === 'pending' && (
        <>
          <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10z" />
          <path d="M9.5 21l2-2-2-2m5 4l2-2-2-2" />
        </>
      )}
      {tone === 'synced' && (
        <>
          <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10z" />
          <path d="M9 12l2 2 4-4" />
        </>
      )}
    </svg>
  );
}

const statBlocks = [
  { key: 'collected', label: 'Dijemput (rentang)', icon: 'M5 12l4 4L19 6' },
  { key: 'empty', label: 'Kaleng Kosong (rentang)', icon: 'M5 4h14v16l-3-2-4 2-4-2-3 2z' },
  { key: 'completed', label: 'Tugas Selesai (rentang)', icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' },
  { key: 'uncollected', label: 'Tidak Dijemput (rentang)', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9l6 6m0-6l-6 6' },
] as const;

export function RangePage({ account, offline, revision, onBack }: {
  account: string; offline: boolean; revision: number; onBack: () => void;
}) {
  const initial = rangeFor('Bulan ini');
  const [startDate, setStartDate] = useState<Date | null>(() => parseDate(initial.start));
  const [endDate, setEndDate] = useState<Date | null>(() => parseDate(initial.end));
  const [query, setQuery] = useState<DateRange | null>(() => ({ ...initial }));
  const [result, setResult] = useState<{ query: DateRange; stats: RangeStats; fetchedAt: number }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (offline || !query) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    void dashboardApi.range(account, query).then(stats => {
      if (active) setResult({ query, stats, fetchedAt: Date.now() });
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [account, offline, revision, query, retryTick]);

  function applyPreset(preset: RangePreset) {
    const next = rangeFor(preset);
    setStartDate(parseDate(next.start));
    setEndDate(parseDate(next.end));
    setQuery({ ...next });
    setError('');
  }

  function handleCalendarChange(start: Date | null, end: Date | null) {
    setStartDate(start);
    setEndDate(end);
    setError('');
    if (start && end) {
      const span = Math.round((end.getTime() - start.getTime()) / dayMs);
      setQuery(span >= 0 && span <= 366 ? { start: isoDate(start), end: isoDate(end) } : null);
    } else {
      setQuery(null);
    }
  }

  const rangeComplete = !!startDate && !!endDate;
  const applied = query && result?.query.start === query.start && result?.query.end === query.end ? result : undefined;
  const stats = applied?.stats;
  const statValues = stats ? {
    collected: stats.collected_in_range,
    empty: stats.empty_in_range,
    completed: stats.task_closed_in_range,
    uncollected: stats.task_uncollected_in_range,
  } : undefined;

  return (
    <section className="dashboard" aria-labelledby="stats-title">
      <StackHeader title="Statistik berdasarkan tanggal" backLabel="Beranda" titleId="stats-title" onBack={onBack} />
      <div className="date-presets" role="group" aria-label="Pintasan rentang tanggal">
        {rangePresets.map(preset => (
          <button key={preset} className="secondary" type="button" disabled={offline} onClick={() => applyPreset(preset)}>
            {preset}
          </button>
        ))}
      </div>
      {offline && <p className="notice">Sambungkan internet untuk memuat statistik berdasarkan tanggal.</p>}
      <div className="calendar-card">
        <RangeCalendar startDate={startDate} endDate={endDate} onChange={handleCalendarChange} maxSpanDays={366} />
      </div>
      <section className="panel range-card" aria-labelledby="range-result-title">
        <div className="range-row">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M8 3v4m8-4v4M3 10h18" />
          </svg>
          <h2 id="range-result-title">
            {rangeComplete && startDate && endDate
              ? `${formatDay(isoDate(startDate))} — ${formatDay(isoDate(endDate))}`
              : 'Pilih rentang tanggal'}
          </h2>
        </div>
        {!rangeComplete ? <p className="muted">Pilih tanggal mulai, lalu tanggal akhir.</p>
          : loading ? <p className="muted" role="status">Memuat statistik…</p>
          : error ? (
            <div className="range-error">
              <p className="alert" role="alert">{error}</p>
              <button className="secondary" type="button" onClick={() => setRetryTick(value => value + 1)}>Coba lagi</button>
            </div>
          ) : stats && statValues && applied ? (
            <>
              <div className="stat-grid">
                {statBlocks.map(block => (
                  <div className="stat-block" key={block.key}>
                    <span className="stat-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                        <path d={block.icon} />
                      </svg>
                    </span>
                    <strong>{statValues[block.key]}</strong>
                    <span className="stat-label">{block.label}</span>
                  </div>
                ))}
              </div>
              <p className="range-total"><strong>{rupiah.format(stats.nominal_in_range)}</strong> Total Infak (rentang)</p>
              {stats.months_covered.length > 0 && (
                <p className="range-months">Mencakup periode tugas: {stats.months_covered.map(formatPeriod).join(', ')}</p>
              )}
              <p className="range-updated muted">Data server · diperbarui {time.format(applied.fetchedAt)}</p>
            </>
          ) : null}
      </section>
    </section>
  );
}

export function DashboardPage({ account, offline, syncing, ready, revision, period, userName,
  onProfile, syncPending, syncReview, onSync, onSetoran, onRange, banner }: {
  account: string; offline: boolean; syncing: boolean; ready: boolean; revision: number; period?: string;
  pickupCount?: number;
  userName: string;
  onProfile: () => void;
  syncPending?: number;
  syncReview?: number;
  onSync?: () => void;
  onTasks: () => void;
  onRange: () => void;
  onSetoran: () => void;
  banner?: ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>();
  const [summaryRange, setSummaryRange] = useState<'today' | 'week'>('today');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);
  const pullStart = useRef<number | null>(null);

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
  }, [account, offline, ready, revision, syncing, refreshTick]);

  function refresh() {
    setRefreshTick(value => value + 1);
  }

  function handleTouchStart(event: TouchEvent<HTMLElement>) {
    if (window.scrollY > 0 || event.touches.length !== 1) return;
    pullStart.current = event.touches[0]?.clientY ?? null;
  }

  function handleTouchMove(event: TouchEvent<HTMLElement>) {
    const start = pullStart.current;
    if (start === null) return;
    const current = event.touches[0]?.clientY ?? start;
    const distance = current - start;
    if (distance > 0 && window.scrollY <= 0) setPullDistance(Math.min(88, distance / 2));
  }

  function handleTouchEnd() {
    const shouldRefresh = pullDistance >= 56;
    pullStart.current = null;
    setPullDistance(0);
    if (shouldRefresh && !offline && !syncing) refresh();
  }

  const month = !period || snapshot?.period === period ? snapshot?.month : undefined;
  const stats = snapshot?.[summaryRange];
  const cachedDay = snapshot ? operationalDate(snapshot.fetchedAt) : undefined;
  const currentDay = cachedDay === operationalDate();
  const firstName = userName.trim().split(/\s+/)[0] || 'Petugas';
  const initials = userName.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map(part => part[0]).join('').toUpperCase() || 'P';
  const pendingCount = syncPending ?? 0;
  const reviewCount = syncReview ?? 0;
  const totalSyncIssues = pendingCount + reviewCount;
  const syncTone: 'alert' | 'pending' | 'synced' = reviewCount > 0 ? 'alert' : pendingCount > 0 ? 'pending' : 'synced';
  const syncText = syncing ? 'Menyinkronkan…' : offline ? 'Offline'
    : totalSyncIssues > 0 ? `${totalSyncIssues} menunggu sinkron` : 'Tersinkron';
  const monthActive = month ? month.task_active ?? Math.max(0, (month.task_total || 0) - (month.task_closed || 0)) : 0;

  return (
    <section className="dashboard" aria-labelledby="dashboard-title"
      onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}>
      <header className="dashboard-hero">
        <img className="dashboard-hero-watermark" src="/logo-white.svg" alt="" aria-hidden="true" />
        <div className="dashboard-hero-top">
          <img className="dashboard-hero-logo" src="/logo-white.svg" alt="Lazisnu" />
          <div className="dashboard-hero-actions">
            <button type="button" className="hero-icon-button" aria-label="Sinkronisasi" onClick={onSync}>
              <SyncStatusIcon tone={syncTone} />
              {totalSyncIssues > 0 && <span className="sync-badge">{totalSyncIssues}</span>}
            </button>
            <button type="button" className="hero-avatar" aria-label="Buka profil akun" onClick={onProfile}>
              {initials}
            </button>
          </div>
        </div>
        <h1 id="dashboard-title" className="dashboard-greeting">Assalamu'alaikum, {firstName}</h1>
        <p className="dashboard-date">{fullDateLabel.format(new Date())}</p>
      </header>

      {banner}

      {pullDistance > 0 && (
        <div className="pull-refresh" style={{ height: pullDistance }} role="status">
          {pullDistance >= 56 ? 'Lepaskan untuk memuat ulang' : 'Tarik untuk memuat ulang'}
        </div>
      )}

      {error && (
        <div className="dashboard-error-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="secondary" onClick={refresh}>Coba lagi</button>
        </div>
      )}

      {offline && <p className="notice">{snapshot ? 'Menampilkan ringkasan server yang tersimpan.' : 'Sambungkan internet untuk memuat ringkasan pertama.'}</p>}

      {!offline && !syncing && period && (
        <PeriodReminders key={`${account}:${period}:${revision}`} account={account}
          role="PETUGAS" period={period} onSetoran={onSetoran} />
      )}

      {snapshot && stats ? (
        <>
          <section className="panel dashboard-total" aria-labelledby="dashboard-infak-title">
            <div className="mode-switch" role="group" aria-label="Rentang ringkasan infak">
              <button type="button" aria-pressed={summaryRange === 'today'} onClick={() => setSummaryRange('today')}>{currentDay ? 'Hari ini' : 'Harian'}</button>
              <button type="button" aria-pressed={summaryRange === 'week'} onClick={() => setSummaryRange('week')}>{currentDay ? 'Minggu ini' : 'Mingguan'}</button>
            </div>
            <p className="dashboard-total-label" id="dashboard-infak-title">Total infak</p>
            <div className="dashboard-total-row">
              <strong className="dashboard-amount">{rupiah.format(stats.total_nominal)}</strong>
              <span className="dashboard-trend">{stats.collected} penjemputan</span>
            </div>
            {cachedDay && !currentDay && <p className="muted">Ringkasan per {formatDay(cachedDay)}</p>}
            <div className="dashboard-meta">
              <span>{stats.collected} penjemputan terkonfirmasi</span>
              <button type="button" className="dashboard-sync-link" onClick={onSync} disabled={!onSync}>
                <SyncStatusIcon tone={syncTone} />
                <span>{syncText}</span>
              </button>
            </div>
          </section>
          {month && (
            <section className="dashboard-period" aria-labelledby="dashboard-period-title">
              <div className="dashboard-period-info">
                <p className="dashboard-period-label" id="dashboard-period-title">Periode aksi {formatPeriod(snapshot.period)}</p>
                <strong className="dashboard-period-amount">{rupiah.format(month.total_nominal)}</strong>
                <p className="dashboard-period-sub">{monthActive} belum dijemput / {month.task_closed} dari {month.task_total} selesai</p>
                {snapshot.visits && snapshot.visits.total > 0 && (
                  <p className="dashboard-period-sub">{snapshot.visits.completed} dari {snapshot.visits.total} tugas kunjungan tuntas</p>
                )}
              </div>
              <RingProgress closed={month.task_closed ?? 0} total={month.task_total ?? 0} />
            </section>
          )}
          {!month && period && <p className="muted">Ringkasan periode {formatPeriod(period)} menunggu data server.</p>}
        </>
      ) : loading || syncing ? (
        <p className="muted" role="status">Memuat ringkasan…</p>
      ) : null}

      <div className="dashboard-links dashboard-rekap-rows">
        <button type="button" className="dashboard-link-card" onClick={onSetoran}>
          <span className="dashboard-link-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5M10 13l4 2-4 2z" />
            </svg>
          </span>
          <span className="dashboard-link-text">
            <strong>Setoran &amp; TTD</strong>
            <small>Berita acara dan tanda tangan periode aksi</small>
          </span>
          <svg className="dashboard-link-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
        <button type="button" className="dashboard-link-card" onClick={onRange}>
          <span className="dashboard-link-icon gold" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 20V10h4v10H4zm6 0V4h4v16h-4zm6 0v-7h4v7h-4z" />
            </svg>
          </span>
          <span className="dashboard-link-text">
            <strong>Lihat Rekap Lengkap</strong>
            <small>Statistik berdasarkan rentang tanggal</small>
          </span>
          <svg className="dashboard-link-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    </section>
  );
}
