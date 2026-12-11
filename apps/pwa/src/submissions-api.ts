import { api, authenticated } from './api.ts';
import { periodQuery } from './period-controls.tsx';

export interface Submission {
  id: string;
  period: string;
  total_amount: number;
  collection_count: number;
  bisyaroh_amount: number;
  net_amount: number;
  status: 'DRAFT' | 'PPK_SIGNED' | 'FINAL';
  version: number;
  bendahara_signer_id: string | null;
}

export interface BaArchive {
  id: string;
  period: string;
  ba_number?: string | null;
  officer_name?: string | null;
}

export interface FinanceItem {
  submission_id: string;
  officer_name: string | null;
  total: number;
  version: number;
  needs_force: boolean;
}

export interface BaText {
  title: string;
  form_code?: string;
  ba_number?: string | null;
  period: string;
  table: { label: string; value: string }[];
  statements: string[];
  draft_warning: string | null;
}

export interface BaVersion {
  version: number;
  status: string;
  archived_at: string | null;
  is_current: boolean;
}

export type SigningAction = 'sign' | 'countersign';

type BaTier = 'ppk' | 'branch';

function endpoint(id: string, action: string, tier: BaTier = 'ppk') {
  const base = tier === 'branch' ? 'admin/branch-submissions/' : 'submissions/';
  return base + encodeURIComponent(id) + '/' + action;
}

export const submissionApi = {
  mine(account: string) {
    return authenticated<Submission>('submissions', account);
  },

  signedHistory(account: string) {
    return authenticated<BaArchive[]>('submissions/signed-history', account);
  },

  async finance(account: string, period?: string) {
    const query = periodQuery(period ?? await api.displayPeriod(account));
    const [inbox, history] = await Promise.all([
      authenticated<{ period: string; items: FinanceItem[] }>('keuangan/inbox?' + query, account),
      authenticated<{ period: string; items: BaArchive[] }>('keuangan/history?' + query, account),
    ]);
    return { period: inbox.period, inbox: inbox.items, archives: history.items };
  },

  readBa(account: string, id: string, tier?: BaTier) {
    return authenticated<BaText>(endpoint(id, 'berita-acara', tier), account);
  },

  sign(account: string, id: string, action: SigningAction, version: number, signature: string) {
    return authenticated<Submission>(endpoint(id, action), account, {
      signature_png: signature,
      consent: true,
      expected_version: version,
    });
  },

  pdf(account: string, id: string, tier?: BaTier) {
    return authenticated<{ download_url: string }>(endpoint(id, 'pdf', tier), account);
  },

  versions(account: string, id: string, tier?: BaTier) {
    return authenticated<BaVersion[]>(endpoint(id, 'pdf-versions', tier), account);
  },
};
