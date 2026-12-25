import { api, authenticated, authenticatedDelete, authenticatedPatch } from './api.ts';
import { periodQuery } from './period-controls.tsx';

interface ApprovalSummary {
  period: string;
  period_status: string;
  days_to_due: number;
  days_to_lock: number;
  in_tolerance: boolean;
  scope: { kind: 'RANTING' | 'PROGRAM_MWC' };
  drafts: { pending: number; escalated: number; approved: number };
  ppk: { final_count: number; total_count: number };
  tugas_active: number;
}

export interface PeriodDraft {
  id: string;
  period: string;
  branch_name: string;
  status: 'DRAFT' | 'APPROVED';
  event_kind: 'APPROVED' | 'ESCALATED' | 'PENDING';
  item_count: number;
}

export interface DraftDetail {
  id: string;
  period: string;
  status: 'DRAFT' | 'APPROVED';
  prepared_at: string;
  approved_at: string | null;
  approved_by_role: string | null;
  items: {
    id: string;
    qr_code: string | null;
    owner_name: string;
    officer_name: string;
    officer_id?: string | null;
    can_id?: string | null;
  }[];
  candidates?: { id: string; name: string }[];
}

export interface BranchSubmission {
  id: string;
  branch_id: string;
  branch_name: string | null;
  period: string;
  total_amount: number;
  bisyaroh_total: number;
  share_mwc: number;
  net_amount: number;
  status: 'DRAFT' | 'FINAL' | 'FINAL_NOL';
  ba_number: string | null;
}

interface DistrictRecap {
  period: string;
  kartu_ranting: { total: number; share_mwc: number; reported_count: number; final_nol_count: number; belum_lapor_count: number };
  kartu_program: { total: number; bersih: number; reported_count: number; belum_lapor_count: number };
  rows: {
    branch_id: string;
    branch_name: string;
    kind: 'RANTING' | 'PROGRAM_MWC';
    status: 'FINAL' | 'FINAL_NOL' | 'BELUM_LAPOR';
    total: number;
    selisih_share: number;
    flags: string[];
  }[];
}

export const officeApi = {
  async approvals(account: string, requestedPeriod?: string, role?: string) {
    const period = requestedPeriod ?? await api.displayPeriod(account);
    const query = periodQuery(period);
    const drafts = await authenticated<PeriodDraft[]>('admin/period-drafts?' + query, account);
    // SK (Keuangan) tidak punya ringkasan staf pengumpulan; layanannya daftar draf + setujui.
    // SP tetap memuat ringkasan seperti sebelumnya.
    if (role === 'STAF_KEUANGAN') return { period, summary: undefined as ApprovalSummary | undefined, drafts };
    const summary = await authenticated<ApprovalSummary>('staf/ringkasan?' + query, account);
    return { period, summary, drafts };
  },

  draft(account: string, id: string) {
    return authenticated<DraftDetail>('admin/period-drafts/' + encodeURIComponent(id), account);
  },

  approve(account: string, id: string) {
    return authenticated<{ draft_id: string; period: string; created_assignments: number }>(
      'admin/period-drafts/' + encodeURIComponent(id) + '/approve', account, {},
    );
  },

  updateDraftItem(account: string, itemId: string, officerId: string) {
    return authenticatedPatch<unknown>(
      'admin/period-drafts/items/' + encodeURIComponent(itemId), account, { officer_id: officerId },
    );
  },

  deleteDraftItem(account: string, itemId: string) {
    return authenticatedDelete<unknown>(
      'admin/period-drafts/items/' + encodeURIComponent(itemId), account,
    );
  },

  async reports(account: string, district: boolean, requestedPeriod?: string) {
    const period = requestedPeriod ?? await api.displayPeriod(account);
    const query = periodQuery(period);
    const [submissions, recap] = await Promise.all([
      authenticated<BranchSubmission[]>('admin/branch-submissions?' + query, account),
      district ? authenticated<DistrictRecap>('admin/laporan-mwc?' + query, account) : undefined,
    ]);
    return { period, submissions, recap };
  },

  generateBranchBaPdf(account: string, id: string) {
    return authenticated<{ pdf_hash?: string; version?: number; reused?: boolean }>(
      'admin/branch-submissions/' + encodeURIComponent(id) + '/pdf/generate', account, {});
  },

  branchBaPdf(account: string, id: string) {
    return authenticated<{ download_url: string }>(
      'admin/branch-submissions/' + encodeURIComponent(id) + '/pdf', account);
  },
};
