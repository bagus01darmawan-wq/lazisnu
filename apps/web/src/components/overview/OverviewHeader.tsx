'use client';

import React from 'react';
import { MapPin, RefreshCw } from 'lucide-react';
import type { OverviewResponseView } from './overviewView';
import { formatPeriodRange, formatUpdatedAt } from './format';
import { PeriodPicker } from '@/components/ui/PeriodPicker';

interface OverviewHeaderProps {
  data: OverviewResponseView | null;
  /** Periode terpilih (filter multi-bulan ala assignments). */
  months: number[];
  year: number;
  onPeriodChange: (months: number[], year: number) => void;
  onRefresh: () => void;
  refreshing?: boolean;
  /** Tampilkan tombol kembali ke kecamatan saat drill-down ranting (admin kecamatan). */
  showBackToDistrict?: boolean;
  onBackToDistrict?: () => void;
}

/**
 * Header overview: judul, scope aktif, periode, filter bulan, dan tombol
 * perbarui. Filter ranting dihapus — scope selalu kecamatan (admin kecamatan)
 * atau ranting akun (admin ranting); drill-down ranting lewat daftar
 * perbandingan.
 */
export function OverviewHeader({
  data,
  months,
  year,
  onPeriodChange,
  onRefresh,
  refreshing = false,
  showBackToDistrict = false,
  onBackToDistrict,
}: OverviewHeaderProps) {
  const scopeLabel = data?.scope.branchName
    ? `Ranting ${data.scope.branchName}`
    : 'Seluruh ranting kecamatan';
  const periodMonths = data?.period.months?.length ? data.period.months : months;
  const eyebrow = data?.scope.branchName ? 'PEMANTAUAN RANTING' : 'PEMANTAUAN KECAMATAN';

  return (
    <header className="mk-page-head">
      <div>
        <p className="mk-eyebrow">{eyebrow}</p>
        <h1>Ringkasan kaleng</h1>
        <p className="mk-scope-line">
          <MapPin size={15} aria-hidden="true" />
          <span>{scopeLabel}</span>
          {showBackToDistrict && onBackToDistrict && (
            <button type="button" onClick={onBackToDistrict} className="mk-quiet">
              Kembali ke kecamatan
            </button>
          )}
        </p>
        <p className="mk-status-text" style={{ marginTop: 6 }}>
          {data
            ? `Periode ${formatPeriodRange(data.period.year, periodMonths)} • Zona ${data.period.timezone} • Diperbarui ${formatUpdatedAt(data.period.generatedAt)}`
            : 'Memuat periode dan scope…'}
        </p>
      </div>

      <div className="mk-head-actions">
        <div className="mk-period">
          <span>Periode laporan</span>
          <PeriodPicker tone="mockup" months={months} year={year} onChange={onPeriodChange} disableFuture />
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="mk-refresh-btn"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
          {refreshing ? 'Memperbarui…' : 'Perbarui'}
        </button>
      </div>
    </header>
  );
}

export default OverviewHeader;
