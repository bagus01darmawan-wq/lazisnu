import { api, authenticated } from './api.ts';

/** Ringkasan overview ranting (GET /admin/branch/dashboard) — hanya angka kartu rekap. */
export interface BranchDashboard {
  scope: { type: string; branch_name?: string };
  summary: {
    collection_nominal: number;
    total_officers: number;
    active_cans: number;
    task_closed: number;
    task_total: number;
  };
}

/** Satu setoran PPK ranting untuk Admin Ranting (tab Rekap). Semua status. */
export interface RantingSetoranItem {
  kind: 'ppk';
  submission_id: string;
  branch_id: string;
  branch_name: string;
  officer_name: string | null;
  total: number;
  status: 'DRAFT' | 'PPK_SIGNED' | 'FINAL';
  version: number;
  /** Masih ada tugas ACTIVE — setoran macet yang difinalkan Admin Ranting dengan alasan. */
  needs_force: boolean;
}

function yearMonth(period: string) {
  const [year, month] = period.split('-');
  return { year, month };
}

export const rantingApi = {
  async branchDashboard(account: string, requestedPeriod?: string) {
    const period = requestedPeriod ?? await api.displayPeriod(account);
    // Endpoint ini hanya membaca `year` dan `months` (jamak); `month` tunggal
    // diabaikan server dan diam-diam memakai bulan berjalan.
    const { year, month } = yearMonth(period);
    return authenticated<BranchDashboard>(
      'admin/branch/dashboard?' + new URLSearchParams({ year, months: month }), account);
  },

  async rantingSetoran(account: string, requestedPeriod?: string) {
    const period = requestedPeriod ?? await api.displayPeriod(account);
    return authenticated<{ period: string; items: RantingSetoranItem[] }>(
      'ranting/setoran?' + new URLSearchParams(yearMonth(period)), account);
  },

  // Finalkan setoran macet: alasan wajib (min 5 karakter); versi mencegah menimpa.
  forceFinalize(account: string, id: string, version: number, reason: string) {
    return authenticated<unknown>('submissions/' + encodeURIComponent(id) + '/force-finalize', account, {
      force_reason: reason, expected_version: version,
    });
  },

  // Buka kembali setoran FINAL: alasan wajib (min 10 karakter).
  reopen(account: string, id: string, version: number, reason: string) {
    return authenticated<unknown>('submissions/' + encodeURIComponent(id) + '/reopen', account, {
      reason, expected_version: version,
    });
  },
};
