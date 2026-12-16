/**
 * Tipe view overview (camelCase) — hasil normalisasi caseConverter atas
 * OverviewResponse backend yang berkawat snake_case. Kontrak kawat
 * (shared-types) TIDAK diubah; tipe ini hanya untuk konsumsi komponen web.
 */

export interface OverviewScopeView {
  type: 'branch' | 'district';
  districtId: string;
  branchId?: string;
  branchName?: string;
}

export interface OverviewPeriodView {
  year: number;
  month: number;
  months: number[];
  timezone: string;
  generatedAt: string;
}

export interface OverviewSummaryView {
  placementCoverage: number;
  activeCans: number;
  inactiveCans: number;
  damagedCans: number;
  lostCans: number;
  returnedThisMonth: number;
  returnedTotal: number;
  actionRequired: number;
  totalOfficers: number;
  collectionNominal: number;
  successfulCollections: number;
  reactivated: number;
  taskActive: number;
  taskClosed: number;
  taskCompleted: number;
  /** Ditutup sebagai pengembalian oleh admin, bukan keberhasilan petugas. */
  taskReturnedAdmin?: number;
  /** Ditutup sebagai pengembalian oleh petugas. */
  taskReturnedOfficer?: number;
  taskUncollected: number;
  taskTotal: number;
}

export interface OverviewConditionBreakdownItemView {
  condition: string;
  count: number;
}

/** Snapshot dua kelompok independen pada akhir periode filter. */
export interface OverviewCanStateSnapshotView {
  cutoffAt: string;
  cutoverAt: string | null;
  historyComplete: boolean;
  status: {
    AKTIF: number;
    NON_AKTIF: number;
    DIKEMBALIKAN: number;
  };
  physicalCondition: {
    BAIK: number;
    RUSAK: number;
    HILANG: number;
  };
  assumptionBaik: number;
  placementCoverage: number;
  actionRequired: number;
  legacyBreakdown: OverviewConditionBreakdownItemView[];
}

export type OverviewCanChangeCompletenessView =
  | 'complete'
  | 'partial'
  | 'unavailable'
  | 'provisional';

export interface OverviewCanChangeDimensionCountsView {
  total: number;
  byCategory: Record<string, number>;
}

export interface OverviewCanChangeTaskPeriodView {
  period: string;
  year: number;
  month: number;
  completeness: OverviewCanChangeCompletenessView;
  lifecycle: OverviewCanChangeDimensionCountsView;
  physicalCondition: OverviewCanChangeDimensionCountsView;
}

/** Rekap kaleng unik yang berubah, diatribusikan ke periode tugas. */
export interface OverviewCanChangesByTaskPeriodView {
  coverageStart: string | null;
  completeness: OverviewCanChangeCompletenessView;
  unattributedEvents: number;
  periods: OverviewCanChangeTaskPeriodView[];
  lifecycle: OverviewCanChangeDimensionCountsView;
  physicalCondition: OverviewCanChangeDimensionCountsView;
}

export interface OverviewMonthlyTrendItemView {
  month: string;
  /** Semua penjemputan berhasil, termasuk nominal nol. */
  collected: number;
  /** Bagian dari collected dengan nominal nol; kaleng berisi = collected - empty. */
  empty: number;
  uncollected: number;
  taskClosed: number;
  taskTotal: number;
  nominal: number;
}

export interface OverviewBranchComparisonItemView {
  branchId: string;
  branchName: string;
  placementCoverage: number;
  lostCans: number;
  actionRequired: number;
  taskClosed: number;
  taskTotal: number;
  collectionNominal: number;
  collectionFilled: number;
}

export interface OverviewProductivityTotalsView {
  taskTotal: number;
  filled: number;
  empty: number;
  /** Penutupan admin + petugas (Dikembalikan) — kategori terpisah. */
  dikembalikan?: number;
  uncollected: number;
  active: number;
}

export interface OverviewResponseView {
  scope: OverviewScopeView;
  period: OverviewPeriodView;
  summary: OverviewSummaryView;
  conditionBreakdown: OverviewConditionBreakdownItemView[];
  canStateSnapshot: OverviewCanStateSnapshotView;
  canStateChangesByTaskPeriod: OverviewCanChangesByTaskPeriodView;
  monthlyTrend: OverviewMonthlyTrendItemView[];
  productivity: OverviewProductivityTotalsView;
  branchComparison?: OverviewBranchComparisonItemView[];
}
