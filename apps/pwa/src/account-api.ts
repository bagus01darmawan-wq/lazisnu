import { authenticated, authenticatedDelete } from './api.ts';
import { periodQuery } from './period-controls.tsx';

export interface BranchSubmissionSummary {
  id: string;
  branch_id: string;
  branch_name: string | null;
  period: string;
  total_amount: number;
  status: 'DRAFT' | 'FINAL' | 'FINAL_NOL';
  ba_number?: string | null;
  pdf_url?: string | null;
}

export interface PasswordStatus {
  password_set: boolean;
  password_set_at: string | null;
  masked_phone: string | null;
}

export interface DeviceSession {
  id: string;
  device_label: string | null;
  last_used_at: string;
  created_at: string;
  is_current?: boolean;
}

export const accountApi = {
  passwordStatus(account: string) {
    return authenticated<PasswordStatus>('account/password/status', account);
  },

  requestPasswordOtp(account: string) {
    return authenticated<{ expires_in: number; retry_after_seconds: number }>('account/password/otp', account, {});
  },

  savePassword(account: string, otp: string, password: string) {
    return authenticated<{ password_set_at: string }>('account/password', account, { otp, new_password: password });
  },

  sessions(account: string) {
    return authenticated<DeviceSession[]>('account/sessions', account);
  },

  revokeSession(account: string, id: string) {
    return authenticatedDelete<{ message: string }>('account/sessions/' + encodeURIComponent(id), account);
  },

  revokeOtherSessions(account: string) {
    return authenticatedDelete<{ revoked_count: number }>('account/sessions', account);
  },

  getBranchSubmissions(account: string, period: string) {
    return authenticated<BranchSubmissionSummary[]>(
      'admin/branch-submissions?' + periodQuery(period), account);
  },
};
