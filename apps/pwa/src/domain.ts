export type Condition = 'BAIK' | 'RUSAK' | 'HILANG';

export const roleNames = {
  PETUGAS: 'Petugas penjemputan',
  STAF_PENGUMPULAN: 'Staf Pengumpulan',
  STAF_KEUANGAN: 'Staf Keuangan',
  ADMIN_RANTING: 'Admin Ranting',
  ADMIN_KECAMATAN: 'Admin Kecamatan',
} as const;

export type PwaRole = keyof typeof roleNames;

export interface PwaUser {
  role: PwaRole;
  id: string;
  full_name: string;
  branch_name: string | null;
}

export const skipReasons = {
  OWNER_ABSENT: 'Pemilik tidak di tempat',
  OWNER_REFUSED: 'Pemilik menolak dijemput',
  ACCESS_DIFFICULT: 'Akses ke lokasi sulit',
  OTHER: 'Lainnya',
} as const;
export type SkipReason = keyof typeof skipReasons;

export const visitOutcomes = {
  KOSONG: 'Kaleng kosong',
  DIKEMBALIKAN: 'Kaleng dikembalikan',
  TIDAK_DIKUNJUNGI: 'Tidak dikunjungi',
} as const;
export type VisitOutcome = keyof typeof visitOutcomes;

export interface Task {
  id: string;
  can_id: string;
  qr_code: string;
  owner_name: string;
  dukuh_name: string;
  kind?: 'PICKUP' | 'VISIT';
  skip_reason_code?: SkipReason | null;
  physical_condition: Condition;
  period: string;
}

export interface CollectionStats {
  collected: number;
  total_nominal: number;
}

export interface DashboardSnapshot {
  account: string;
  period: string;
  fetchedAt: number;
  today: CollectionStats;
  week: CollectionStats;
  month?: CollectionStats & {
    task_total: number;
    task_closed: number;
    task_active: number;
  };
  visits?: { total: number; completed: number };
}

export interface Workspace {
  account: string;
  period: string;
  fetchedAt: number;
  tasks: Task[];
}

export interface CollectionEntry {
  account: string;
  assignment_id: string;
  can_id: string;
  offline_id: string;
  collected_at: string;
  physical_condition: Condition;
  nominal: number;
  period: string;
  owner_name: string;
  state: 'queued' | 'review' | 'synced';
  visit_outcome?: 'ISI';
  attempted?: boolean;
  server_id?: string;
  error?: string;
}

export interface VisitEntry {
  account: string;
  assignment_id: string;
  can_id: string;
  offline_id: string;
  visited_at: string;
  owner_name: string;
  period: string;
  outcome: VisitOutcome;
  state: CollectionEntry['state'];
  error?: string;
}

export interface VisitHistoryItem {
  id: string;
  offline_id: string | null;
  owner_name: string;
  period: string;
  outcome: VisitOutcome;
  visited_at: string;
}

export interface BatchResult {
  offline_id: string;
  server_id?: string;
  status: string;
  can_retry?: boolean;
  error?: string;
}

export const BATCH_SIZE = 30;
export const OFFLINE_SESSION_AGE = 24 * 60 * 60 * 1000;

export function isQr(value: string): boolean {
  return value.length <= 50 && /^LAZ-[A-Z0-9]+(?:-[A-Z0-9]+)+$/.test(value);
}

export function toBatchItem(entry: CollectionEntry) {
  return {
    offline_id: entry.offline_id,
    assignment_id: entry.assignment_id,
    can_id: entry.can_id,
    collected_at: entry.collected_at,
    physical_condition: entry.physical_condition,
    nominal: entry.nominal,
    ...(entry.visit_outcome ? { visit_outcome: entry.visit_outcome } : {}),
  };
}

export function applyAcknowledgement(entry: CollectionEntry, result: BatchResult): CollectionEntry {
  if (entry.state !== 'queued' || entry.offline_id !== result.offline_id) return entry;
  if (result.status === 'COMPLETED' || result.status === 'ALREADY_SYNCED') {
    return { ...entry, state: 'synced', server_id: result.server_id ?? entry.server_id, error: undefined };
  }
  if (result.status === 'FAILED' && result.can_retry === false) {
    return { ...entry, state: 'review', error: result.error || 'Transaksi ditolak server.' };
  }
  return entry;
}

export function canRestoreOffline(verifiedAt: number, now = Date.now()) {
  return Number.isFinite(verifiedAt) && now >= verifiedAt && now - verifiedAt < OFFLINE_SESSION_AGE;
}

export interface HistoryItem {
  id: string;
  offline_id?: string | null;
  assignment_id: string;
  nominal: number;
  collected_at: string;
  owner_name: string;
  period?: string;
  submit_sequence: number;
}

export interface CorrectionEntry {
  account: string;
  operation_id: string;
  source: HistoryItem;
  nominal: number;
  alasan_resubmit: string;
  corrected_at: string;
  state: 'queued' | 'review' | 'synced';
  error?: string;
  server_id?: string;
  submit_sequence?: number;
}

export function canCorrect(collectedAt: string, now = Date.now()): boolean {
  const collected = Date.parse(collectedAt);
  return Number.isFinite(collected) && now >= collected && now - collected <= 86_400_000;
}

export function parseNominal(value: string): number | null {
  const amount = Number(value);
  return /^[0-9]+$/.test(value) && Number.isSafeInteger(amount) ? amount : null;
}

export function failureMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Pekerjaan belum berhasil. Coba lagi.';
}

export const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
export const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'short' });
