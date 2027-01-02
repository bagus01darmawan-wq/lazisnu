'use client';

import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import api from '@/lib/api';
import { useAuthStore } from '@/store/useAuthStore';
import { ApiResponse } from '@lazisnu/shared-types';
import type { OverviewResponseView } from '@/components/overview/overviewView';
import OverviewHeader from '@/components/overview/OverviewHeader';
import PerolehanHero from '@/components/overview/PerolehanHero';
import ProductivitySection from '@/components/overview/ProductivitySection';
import CollectionTrendChart from '@/components/overview/CollectionTrendChart';
import ConditionBreakdown from '@/components/overview/ConditionBreakdown';
import BranchComparisonList from '@/components/overview/BranchComparisonList';
import { useOperationalPeriod } from '@/hooks/useOperationalPeriod';
import { formatPeriodRange, taskClosedRate } from '@/components/overview/format';

interface ApiError {
  message?: string;
  response?: { data?: { message?: string } };
}

/**
 * Overview kaleng — pusat monitoring operasional untuk dua role.
 *
 * Semua angka berasal dari server (OverviewResponse); tidak ada perhitungan definisi
 * metrik di browser. Scope ditentukan server dari token:
 * - ADMIN_RANTING   : /admin/branch/dashboard (tanpa pemilih ranting)
 * - ADMIN_KECAMATAN : /admin/district/dashboard (opsional branch_id, divalidasi server)
 */
export default function OverviewPage() {
  const user = useAuthStore((state) => state.user);
  const isDistrictAdmin = user?.role === 'ADMIN_KECAMATAN';

  const [data, setData] = React.useState<OverviewResponseView | null>(null);
  // Filter periode multi-bulan ala assignments. Nilai awal = periode belum
  // tuntas tertua dari konteks aksi; pilihan manual mengalahkan konteks.
  const periodContext = useOperationalPeriod();
  const [filterOverride, setFilterOverride] = React.useState<{ year: number; months: number[] } | null>(null);
  const fallbackFilter = React.useMemo(() => {
    const now = new Date();
    return {
      year: periodContext.displayYear ?? now.getFullYear(),
      months: [periodContext.displayMonth ?? now.getMonth() + 1],
    };
  }, [periodContext.displayYear, periodContext.displayMonth]);
  const filter = filterOverride ?? fallbackFilter;
  // Scope ranting hanya via drill-down daftar perbandingan (dropdown dihapus).
  const [branchId, setBranchId] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const fetchOverview = React.useCallback(async (
    nextBranchId: string,
    nextYear: number,
    nextMonths: number[],
    mode: 'first' | 'refresh',
  ) => {
    if (mode === 'first') setLoading(true);
    else setRefreshing(true);
    setError(null);

    try {
      // Admin ranting tidak mengirim scope pengganti; admin kecamatan boleh
      // drill-down branch_id via daftar perbandingan dan server memvalidasi
      // kepemilikannya. Periode selalu dikirim eksplisit (default bulan berjalan).
      const params = new URLSearchParams({ year: String(nextYear) });
      if (nextMonths.length > 0) params.set('months', nextMonths.join(','));
      if (nextBranchId) params.set('branch_id', nextBranchId);
      const endpoint = isDistrictAdmin
        ? `/admin/district/dashboard?${params.toString()}`
        : `/admin/branch/dashboard?${params.toString()}`;

      const response = await api.get(endpoint) as unknown as ApiResponse<OverviewResponseView>;
      if (response.success && response.data) {
        setData(response.data);
      } else {
        setError(response.error?.message || 'Gagal memuat data overview');
      }
    } catch (err) {
      const errorResponse = err as ApiError;
      setError(
        errorResponse?.response?.data?.message
        || errorResponse?.message
        || 'Terjadi kesalahan koneksi ke server',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isDistrictAdmin]);

  // Muat data saat akun berganti. Guard (!user) ditangani saat render
  // (lihat baris "Sesi tidak ditemukan"). fetchOverview memanggil setState
  // sinkron (setLoading) — bungkus agar pemanggilan tidak dianggap render
  // ganda oleh react-hooks v7.
  React.useEffect(() => {
    if (!user) return;
    void Promise.resolve().then(() => fetchOverview('', filter.year, filter.months, 'first'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, isDistrictAdmin]);

  // Terapkan periode tampilan setelah konteks aksi termuat. Tidak memanggil
  // setState di efek (aturan react-hooks v6); cukup muat ulang data.
  React.useEffect(() => {
    if (!user || periodContext.displayYear == null) return;
    void Promise.resolve().then(() =>
      fetchOverview('', fallbackFilter.year, fallbackFilter.months, 'first'),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, periodContext.displayYear, periodContext.displayMonth]);

  // Ganti periode: data lama dipertahankan dengan indikator kecil.
  const handlePeriodChange = React.useCallback((months: number[], year: number) => {
    // PeriodPicker bisa melepas semua bulan — jangan kirim months kosong
    // (backend menolak); pertahankan pilihan terakhir hingga ada yang dicentang.
    if (months.length === 0) return;
    setFilterOverride({ year, months: [...months].sort((a, b) => a - b) });
    void fetchOverview(branchId, year, [...months].sort((a, b) => a - b), 'refresh');
  }, [branchId, fetchOverview]);

  // Drill-down ranting via daftar perbandingan (dropdown ranting dihapus).
  const handleBranchChange = React.useCallback((nextBranchId: string) => {
    setBranchId(nextBranchId);
    void fetchOverview(nextBranchId, filter.year, filter.months, 'refresh');
  }, [fetchOverview, filter.year, filter.months]);

  const handleBackToDistrict = React.useCallback(() => {
    setBranchId('');
    void fetchOverview('', filter.year, filter.months, 'refresh');
  }, [fetchOverview, filter.year, filter.months]);

  const handleRefresh = React.useCallback(() => {
    void fetchOverview(branchId, filter.year, filter.months, 'refresh');
  }, [branchId, filter.year, filter.months, fetchOverview]);

  if (loading && !data) {
    // Skeleton mengikuti struktur akhir agar layout tidak meloncat saat data datang.
    return (
      <div className="flex flex-col gap-6" role="status" aria-live="polite" aria-busy="true">
        <span className="sr-only">Memuat overview kaleng</span>
        <div className="mk-skeleton h-24" />
        <div className="flex flex-col gap-4 px-1">
          <div className="mk-skeleton h-10 w-2/3" />
          <div className="grid grid-cols-2 gap-4">
            <div className="mk-skeleton h-14" />
            <div className="mk-skeleton h-14" />
          </div>
        </div>
        <div className="mk-skeleton h-64" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="mk-skeleton h-72" />
          <div className="mk-skeleton h-72" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mk-panel text-center" style={{ padding: 32 }}>
        <p style={{ fontSize: '0.875rem', fontWeight: 700 }}>Sesi tidak ditemukan</p>
        <p style={{ marginTop: 4, color: 'var(--mk-muted)', fontSize: '0.75rem' }}>
          Muat ulang halaman untuk masuk kembali. Data scope sebelumnya tidak ditampilkan.
        </p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mk-panel text-center" style={{ padding: 32 }} role="alert">
        <AlertTriangle size={22} style={{ color: 'var(--mk-badge-fail-ink)' }} className="mx-auto" aria-hidden="true" />
        <p style={{ marginTop: 8, fontSize: '0.875rem', fontWeight: 700 }}>Gagal memuat overview</p>
        <p style={{ marginTop: 4, color: 'var(--mk-muted)', fontSize: '0.75rem' }}>{error}</p>
        <button type="button" onClick={handleRefresh} className="mk-refresh-btn" style={{ marginTop: 16 }}>
          <Loader2 size={14} aria-hidden="true" /> Coba lagi
        </button>
      </div>
    );
  }

  if (!data) return null;

  const periodEmpty = data.summary.successfulCollections === 0 && data.summary.taskTotal === 0;
  const scopeLabel = data.scope.branchName ? `Ranting ${data.scope.branchName}` : 'Seluruh ranting kecamatan';

  return (
    <div>
      <OverviewHeader
        data={data}
        months={filter.months}
        year={filter.year}
        onPeriodChange={handlePeriodChange}
        onRefresh={handleRefresh}
        refreshing={refreshing}
        showBackToDistrict={Boolean(branchId)}
        onBackToDistrict={handleBackToDistrict}
      />

      {refreshing && (
        <p className="mk-status-text flex items-center gap-2" role="status" style={{ marginBottom: 12 }}>
          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
          Memperbarui data untuk periode yang dipilih…
        </p>
      )}

      <PerolehanHero
        nominal={data.summary.collectionNominal}
        filled={data.productivity.filled}
        summary={data.summary}
        periodLabel={formatPeriodRange(data.period.year, data.period.months?.length ? data.period.months : filter.months)}
      />

      {periodEmpty && (
        <p className="mk-note" style={{ marginTop: 13 }}>
          Belum ada penjemputan dan tugas pada periode ini. Angka di atas menampilkan nol sampai data periode berjalan masuk.
        </p>
      )}

      <div className="mk-section">
        <div className="mk-section-head">
          <h2>Penjemputan kaleng</h2>
        </div>
        <div className="mk-split">
          <CollectionTrendChart trend={data.monthlyTrend} year={data.period.year} />
          <ProductivitySection
            productivity={data.productivity}
            activeCans={data.summary.activeCans}
            reactivated={data.summary.reactivated}
            months={filter.months}
            year={filter.year}
            branchId={branchId || undefined}
            scopeLabel={scopeLabel}
            completionRate={taskClosedRate(data.summary)}
          />
        </div>
      </div>

      <ConditionBreakdown changes={data.canStateChangesByTaskPeriod} />

      <BranchComparisonList
        comparison={data.branchComparison ?? []}
        hidden={!isDistrictAdmin || Boolean(branchId)}
        onPickBranch={handleBranchChange}
      />
    </div>
  );
}
