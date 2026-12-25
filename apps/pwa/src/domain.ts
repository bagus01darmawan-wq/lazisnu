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
  updated_at?: string;
  physical_condition: Condition;
  period: string;
  owner_whatsapp?: string | null;
  owner_address?: string | null;
  rt?: string | null;
  rw?: string | null;
  condition?: string | null;
  physical_condition_source?: string | null;
  is_active?: boolean;
  status?: string;
  last_visit?: string | null;
  last_collection?: { nominal: number; date: string } | null;
  assigned_at?: string;
}

// Detail online; sengaja terpisah dari Task dan HistoryItem yang disimpan offline.
export interface CanDetails {
  qr_code?: string | null;
  owner_whatsapp?: string | null;
  owner_address?: string | null;
  rt?: string | null;
  rw?: string | null;
  last_collection?: { nominal: number; date: string } | null;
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
  assignment_updated_at?: string;
  payload_version?: 2;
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
  protocol_version?: 1;
  assignment_updated_at?: string;
  archived?: true;
  state: CollectionEntry['state'];
  error?: string;
}

export interface SkipEntry {
  account: string;
  operation_id: string;
  assignment_id: string;
  assignment_updated_at: string;
  protocol_version?: 1;
  owner_name: string;
  qr_code: string;
  period: string;
  reason_code: SkipReason;
  notes: string;
  created_at: string;
  state: CollectionEntry['state'];
  error?: string;
}

export type SyncTarget = { kind: 'collection' | 'visit' | 'correction' | 'skip'; id: string };

export function skipBlocksTask(entry: SkipEntry, task: Pick<Task, 'id' | 'updated_at'>): boolean {
  return entry.assignment_id === task.id && (entry.state !== 'synced' || !task.updated_at
    || entry.assignment_updated_at === task.updated_at);
}

export interface UncollectedHistoryItem {
  id: string;
  owner_name: string;
  period: string;
  updated_at: string;
  skip_reason_code?: SkipReason | null;
  skip_operation_id?: string | null;
  reopenable: boolean;
  qr_code?: string | null;
  dukuh_name?: string | null;
  owner_address?: string | null;
  rt?: string | null;
  rw?: string | null;
}

export function pendingCloseCount(period: string, entries: CollectionEntry[], visits: VisitEntry[],
  skips: SkipEntry[], corrections: CorrectionEntry[]): number {
  const inScope = (entryPeriod?: string) => !entryPeriod || !/^\d{4}-(0[1-9]|1[0-2])$/.test(entryPeriod) || entryPeriod <= period;
  return [...entries, ...visits, ...skips].filter(item => item.state !== 'synced' && inScope(item.period)).length
    + corrections.filter(item => item.state !== 'synced' && inScope(item.source.period)).length;
}

export function mergeFieldHistory<T extends { id: string }, L>(official: T[], local: L[],
  officialIdentity: (item: T) => string | null | undefined, localIdentity: (item: L) => string) {
  const confirmed = new Set(official.map(officialIdentity).filter(Boolean));
  return [
    ...[...new Map(official.map(item => [item.id, item])).values()].map(item => ({ item, official: true as const })),
    ...local.filter(item => !confirmed.has(localIdentity(item))).map(item => ({ item, official: false as const })),
  ];
}

export interface VisitHistoryItem {
  id: string;
  offline_id: string | null;
  owner_name: string;
  period: string;
  outcome: VisitOutcome;
  visited_at: string;
  assignment_id?: string | null;
  can_id?: string | null;
  qr_code?: string | null;
  purpose?: string | null;
  condition?: string | null;
  notes?: string | null;
  received_at?: string | null;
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
    // Preserve the original body of records from earlier prototypes for exact replay.
    ...(entry.payload_version !== 2 ? { nominal: entry.nominal }
      : entry.nominal === 0 ? { result_outcome: 'KOSONG' as const }
      : { result_outcome: 'BERISI' as const, nominal: entry.nominal }),
    ...(entry.visit_outcome ? { visit_outcome: entry.visit_outcome } : {}),
  };
}

export function applyAcknowledgement(entry: CollectionEntry, result: BatchResult): CollectionEntry {
  if (entry.state !== 'queued' || entry.offline_id !== result.offline_id) return entry;
  if (result.status === 'COMPLETED' || result.status === 'ALREADY_SYNCED') {
    if (typeof result.server_id !== 'string' || !result.server_id.trim()) return entry;
    return { ...entry, state: 'synced', server_id: result.server_id, error: undefined };
  }
  if (result.status === 'FAILED') {
    if (result.can_retry === false) return { ...entry, state: 'review', error: result.error || 'Transaksi ditolak server.' };
    return { ...entry, error: result.error || 'Belum dikonfirmasi. Coba kirim ulang saat terhubung.' };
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
  can_id?: string | null;
  qr_code?: string | null;
  nominal: number;
  collected_at: string;
  owner_name: string;
  owner_whatsapp?: string | null;
  owner_address?: string | null;
  dukuh_name?: string | null;
  rt?: string | null;
  rw?: string | null;
  result_outcome?: 'BERISI' | 'KOSONG';
  physical_condition?: Condition | null;
  condition?: string | null;
  sync_status?: string;
  period?: string;
  submit_sequence: number;
}

export interface CorrectionEntry {
  account: string;
  operation_id: string;
  source: HistoryItem;
  protocol_version?: 1;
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

export const MAX_COLLECTION_NOMINAL = 10_000_000;

export function validCollectionNominal(amount: number, filledVisit = false): boolean {
  return Number.isSafeInteger(amount) && amount >= (filledVisit ? 1 : 0) && amount <= MAX_COLLECTION_NOMINAL;
}

export function parseNominal(value: string): number | null {
  const amount = Number(value);
  return /^[0-9]+$/.test(value) && Number.isSafeInteger(amount) ? amount : null;
}

export function failureMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Pekerjaan belum berhasil. Coba lagi.';
}

/**
 * Peringatan pada kartu setoran PPK Admin Ranting yang bertanda needs_force —
 * masih ada tugas ACTIVE pada periode itu. Kalimatnya menyesuaikan status setoran
 * agar tidak menyuruh memfinalkan setoran yang sudah Final.
 * Wajib sama dengan forceNotice di apps/mobile/src/utils/setoranNotice.ts.
 */
export function forceNotice(item: { status: string; needs_force: boolean }) {
  if (!item.needs_force) return null;
  if (item.status === 'FINAL') return 'Setoran sudah Final, tetapi masih ada tugas ACTIVE pada periode ini.';
  if (item.status === 'PPK_SIGNED') return 'Masih ada tugas ACTIVE. Baca BA dulu, lalu Admin Ranting dapat memfinalkan dengan alasan.';
  if (item.status === 'DRAFT') return 'Masih ada tugas ACTIVE. Setoran belum ditandatangani PPK.';
  return 'Masih ada tugas ACTIVE pada periode ini.';
}

export const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
export const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'short' });
