import { beginWrite } from './app-activity.ts';
import { BATCH_SIZE, pendingCloseCount, toBatchItem } from './domain.ts';
import type { BatchResult, CanDetails, HistoryItem, PwaUser, SyncTarget, Task, UncollectedHistoryItem, VisitHistoryItem, Workspace } from './domain.ts';
import { matchesTask, signatureReminder } from './online-view.ts';
import { storage } from './storage.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, code = '', retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function connectionFailed(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || [502, 503, 504].includes(error.status));
}

interface Envelope<T> {
  success: boolean;
  data: T;
  error?: { code?: string; message?: string; details?: { retry_after_seconds?: number } };
}

type RequestOptions = { body?: object; account?: string; method?: 'DELETE' | 'PATCH' };

async function request<T>(route: string, opts: RequestOptions = {}): Promise<T> {
  const timeout = new AbortController();
  const method = opts.method ?? (opts.body ? 'POST' : 'GET');
  const timer = window.setTimeout(() => timeout.abort(), route.endsWith('/pdf') || route.startsWith('account/') ? 35000 : 15000);
  const finishWrite = method === 'GET' ? undefined : beginWrite();
  try {
    const headers: Record<string, string> = {};
    if (opts.body) headers['Content-Type'] = 'application/json';
    if (opts.account) headers['X-PWA-Account'] = opts.account;
    const response = await fetch('/api/' + route, {
      method,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      headers, signal: timeout.signal, cache: 'no-store',
    });
    const result: Envelope<T> = await response.json().catch(() => ({ success: false }));
    if (!response.ok || !result.success) {
      throw new ApiError(
        result.error?.message ?? 'Server belum dapat memproses permintaan.',
        response.status,
        result.error?.code,
        result.error?.details?.retry_after_seconds,
      );
    }
    return result.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('Koneksi ke server belum tersedia.', 0);
  } finally {
    window.clearTimeout(timer);
    finishWrite?.();
  }
}

const refreshing = new Map<string, Promise<void>>();

function refresh(account: string) {
  let pending = refreshing.get(account);
  if (!pending) {
    const renew = () => request<void>('refresh', { account, body: {} });
    const run = navigator.locks ? navigator.locks.request('lazisnu-session', async () => {
      try {
        const user = await request<PwaUser>('session');
        if (user.id !== account) throw new ApiError('Akun aktif telah berubah.', 403, 'ACCOUNT_CHANGED');
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        await renew();
      }
    }) : renew();
    pending = run.then(() => undefined).finally(() => {
      refreshing.delete(account);
    });
    refreshing.set(account, pending);
  }
  return pending;
}

async function requestWithSession<T>(route: string, options: RequestOptions & { account: string }): Promise<T> {
  try {
    return await request<T>(route, options);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || error.code === 'INVALID_OTP' || error.code === 'SESSION_REVOKED') {
      throw error;
    }
    await refresh(options.account);
    return request<T>(route, options);
  }
}

export function authenticated<T>(route: string, account: string, body?: object): Promise<T> {
  return requestWithSession<T>(route, { account, body });
}

export function authenticatedDelete<T>(route: string, account: string, body?: object): Promise<T> {
  return requestWithSession<T>(route, { account, method: 'DELETE', body });
}

export function authenticatedPatch<T>(route: string, account: string, body?: object): Promise<T> {
  return requestWithSession<T>(route, { account, method: 'PATCH', body });
}

export interface PushConfig {
  enabled: boolean;
  public_key: string | null;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface ConditionProposal {
  from_condition: string;
  to_condition: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  action_label?: string | null;
  created_at: string;
  decided_at?: string | null;
}

interface TaskDto extends Omit<Task, 'physical_condition' | 'kind'> {
  physical_condition?: string | null;
  condition: string;
  is_active?: boolean;
  kind: string;
  status: string;
  skip_operation_id?: string | null;
}

interface FieldState {
  id: string;
  status: string;
  updated_at: string;
  skip_operation_id?: string | null;
}

function fieldTask(item: TaskDto): Task | undefined {
  const { kind } = item;
  if ((kind !== 'PICKUP' && kind !== 'VISIT') || item.is_active === false) return undefined;
  if (kind === 'PICKUP' && item.condition === 'NON_AKTIF' && item.status === 'ACTIVE') return undefined;
  const condition = item.physical_condition ?? item.condition;
  return {
    id: item.id,
    kind,
    can_id: item.can_id,
    qr_code: item.qr_code,
    owner_name: item.owner_name,
    dukuh_name: item.dukuh_name,
    period: item.period,
    physical_condition: condition === 'RUSAK' || condition === 'HILANG' ? condition : 'BAIK',
    skip_reason_code: item.skip_reason_code,
    updated_at: item.updated_at,
    owner_whatsapp: item.owner_whatsapp ?? null,
    owner_address: item.owner_address ?? null,
    rt: item.rt ?? null,
    rw: item.rw ?? null,
    condition: item.condition,
    physical_condition_source: item.physical_condition_source ?? null,
    is_active: item.is_active,
    status: item.status,
    last_visit: item.last_visit ?? null,
    last_collection: item.last_collection ?? null,
    assigned_at: item.assigned_at,
  };
}

type PeriodRef = { year: number; month: number };
const periodKey = ({ year, month }: PeriodRef) => year + '-' + String(month).padStart(2, '0');
const getPeriodContext = (account: string) => authenticated<{
  display_period: PeriodRef; awaiting_signature?: { period: string; waiting_for: string }[];
}>('period-context', account);

interface CalendarInfo { period: string; due_date: string; tolerance_end: string }

export interface PeriodInfo {
  period: string;
  period_status?: 'OPEN' | 'TOLERANCE' | 'LOCKED' | 'DIBUKA_SEBAGIAN';
  due_date?: string;
  tolerance_end?: string;
  days_to_due?: number;
  days_to_lock?: number;
  in_tolerance?: boolean;
}

function readTasks(account: string, query: URLSearchParams) {
  return authenticated<{ items: TaskDto[]; pagination: { total_pages: number } }>('tasks?' + query, account);
}

const fieldPending = new Map<string, Promise<unknown>>();
export async function withFieldLock<T>(account: string, work: () => Promise<T>): Promise<T> {
  const finishWrite = beginWrite();
  try {
    if (navigator.locks) return await navigator.locks.request('lazisnu-sync-' + account, work);
    const current = (fieldPending.get(account) ?? Promise.resolve()).then(work, work);
    fieldPending.set(account, current);
    try { return await current; }
    finally { if (fieldPending.get(account) === current) fieldPending.delete(account); }
  } finally {
    finishWrite();
  }
}

function fieldState(account: string, id: string) {
  return authenticated<FieldState>('assignments/' + encodeURIComponent(id) + '/field-state', account);
}

// HTTP 2xx with a missing/foreign acknowledgement and network loss are
// both ambiguous. Verify from the server without replaying the action.
async function reconcileWrite(write: () => Promise<boolean>, verify: () => Promise<boolean>) {
  try {
    if (await write()) return 'acknowledged';
  } catch (error) {
    if (!connectionFailed(error) && !(error instanceof ApiError && (error.status >= 500 || error.status === 200))) throw error;
  }
  try { if (await verify()) return 'reconciled'; } catch { /* still unknown */ }
  throw new Error('Hasil tindakan belum dapat dipastikan. Muat ulang dari server sebelum mencoba lagi. Catatan lokal tetap tersimpan.');
}

export const api = {
  login(identifier: string, password: string, device_id: string) {
    return request<PwaUser>('login', { body: { identifier, password, device_id } });
  },

  requestOtp(phone: string) {
    return request<{ retry_after_seconds?: number }>('request-otp', { body: { phone } });
  },

  verifyOtp(phone: string, otp: string, device_id: string) {
    return request<PwaUser>('verify-otp', { body: { phone, otp, device_id } });
  },

  session(account?: string): Promise<PwaUser> {
    return account ? authenticated('session', account) : request('session');
  },

  logout() {
    return request<void>('logout', { body: {} });
  },

  pushConfig(account: string) {
    return authenticated<PushConfig>('push/config', account);
  },

  savePushSubscription(account: string, subscription: PushSubscriptionPayload) {
    return authenticated<{ saved: boolean }>('push/subscriptions', account, subscription);
  },

  deletePushSubscription(account: string, endpoint: string) {
    return authenticatedDelete<{ removed: boolean }>('push/subscriptions', account, { endpoint });
  },

  async displayPeriod(account: string) {
    return periodKey((await getPeriodContext(account)).display_period);
  },

  async periodInfo(account: string, requestedPeriod?: string): Promise<PeriodInfo> {
    const period = requestedPeriod ?? await api.displayPeriod(account);
    const [year, month] = period.split('-');
    const result = await authenticated<PeriodInfo>(
      'period-info?' + new URLSearchParams({ year, month }), account);
    return { ...result, period: result.period || period };
  },

  async workspace(account: string): Promise<Workspace> {
    const period = await api.displayPeriod(account);
    const [year, month] = period.split('-');
    const tasks = new Map<string, Task>();
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const query = new URLSearchParams({
        year, month, page: String(page), limit: '100', status: 'ACTIVE',
      });
      const data = await readTasks(account, query);
      pages = Math.max(0, data.pagination.total_pages);
      for (const raw of data.items) {
        const task = fieldTask(raw);
        if (raw.status === 'ACTIVE' && task) tasks.set(task.id, task);
      }
    }
    const workspace = {
      account, period, fetchedAt: Date.now(), tasks: [...tasks.values()],
    };
    await storage.putWorkspace(workspace, true);
    return workspace;
  },

  async scan(code: string, account: string): Promise<Task> {
    const result = await authenticated<TaskDto>('scan/' + encodeURIComponent(code), account);
    const task = fieldTask(result);
    if (!task || result.status !== 'ACTIVE') throw new ApiError('Kaleng ini tidak memiliki tugas aktif.', 409);
    return task;
  },

  collectionOwnerWhatsapp(account: string, id: string) {
    return authenticated<{ owner_whatsapp: string }>('collections/' + encodeURIComponent(id) + '/owner-whatsapp', account);
  },

  updateCollectionOwnerWhatsapp(account: string, id: string, number: string, expected: string) {
    return authenticated<{ owner_whatsapp: string }>(
      'collections/' + encodeURIComponent(id) + '/owner-whatsapp', account,
      { owner_whatsapp: number, expected_owner_whatsapp: expected });
  },

  async taskCanDetails(account: string, task: Task) {
    const result = await authenticated<CanDetails & { assignment_id: string; can_id: string }>(
      'assignments/' + encodeURIComponent(task.id) + '/can-details', account);
    if (!matchesTask(task, result)) throw new Error('Detail yang diterima bukan milik tugas ini.');
    return result;
  },

  async proposalStatus(account: string, task: Task) {
    const result = await authenticated<{ assignment_id: string; can_id: string; proposal: ConditionProposal | null }>(
      'assignments/' + encodeURIComponent(task.id) + '/proposal-status', account);
    if (!matchesTask(task, result)) throw new Error('Status usulan yang diterima bukan milik tugas ini.');
    return result.proposal;
  },

  async periodReminders(account: string, role: PwaUser['role'], period: string) {
    if (role !== 'PETUGAS' && role !== 'STAF_KEUANGAN') return undefined;
    const context = await getPeriodContext(account);
    const serverPeriod = periodKey(context.display_period);
    if (serverPeriod !== period) return undefined;
    const waitingFor = signatureReminder(role, period, serverPeriod, context.awaiting_signature ?? []);
    const [year, month] = period.split('-');
    const calendar = await authenticated<CalendarInfo>('period-info?' + new URLSearchParams({ year, month }), account).catch(() => undefined);
    return { waitingFor, calendar: calendar?.period === period ? calendar : undefined };
  },

  async fieldHistory(account: string, page: number, visitLimit = 50) {
    const [tasks, visits] = await Promise.all([
      readTasks(account, new URLSearchParams({ status: 'UNCOLLECTED', page: String(page), limit: '30' })),
      authenticated<{ items: VisitHistoryItem[]; pagination: { total: number } }>(
        'visits?' + new URLSearchParams({ limit: String(visitLimit), exclude_collected: 'true' }), account),
    ]);
    return {
      pages: tasks.pagination.total_pages, visitTotal: visits.pagination.total,
      skips: tasks.items.flatMap((item): UncollectedHistoryItem[] => item.status === 'UNCOLLECTED' && item.updated_at ? [{
        id: item.id, owner_name: item.owner_name, period: item.period, updated_at: item.updated_at,
        skip_reason_code: item.skip_reason_code, skip_operation_id: item.skip_operation_id,
        reopenable: !!fieldTask(item),
        ...(item.qr_code ? { qr_code: item.qr_code } : {}),
        ...(item.dukuh_name ? { dukuh_name: item.dukuh_name } : {}),
        ...(item.owner_address ? { owner_address: item.owner_address } : {}),
        ...(item.rt ? { rt: item.rt } : {}),
        ...(item.rw ? { rw: item.rw } : {}),
      }] : []),
      visits: visits.items.map(item => ({
        id: item.id, offline_id: item.offline_id, owner_name: item.owner_name, period: item.period,
        outcome: item.outcome, visited_at: item.visited_at,
        ...(item.assignment_id ? { assignment_id: item.assignment_id } : {}),
        ...(item.can_id ? { can_id: item.can_id } : {}),
        ...(item.qr_code ? { qr_code: item.qr_code } : {}),
        ...(item.purpose ? { purpose: item.purpose } : {}),
        ...(item.condition ? { condition: item.condition } : {}),
        ...(item.notes ? { notes: item.notes } : {}),
        ...(item.received_at ? { received_at: item.received_at } : {}),
      })),
    };
  },

  async reopenAssignment(account: string, item: UncollectedHistoryItem) {
    // Caller holds the field lock. Do not reopen around a local record whose
    // effect has not been confirmed, even if a different device skipped it.
    const [entries, visits, skips, corrections] = await Promise.all([
      storage.entries(account), storage.visits(account), storage.skips(account), storage.corrections(account),
    ]);
    if ([...entries, ...visits, ...skips].some(row => row.assignment_id === item.id && row.state !== 'synced')
      || corrections.some(row => row.source.assignment_id === item.id && row.state !== 'synced')) {
      throw new Error('Tinjau catatan lokal tugas ini sebelum membuka kembali.');
    }
    return reconcileWrite(async () => {
      const result = await authenticated<{ id: string; status: string }>(
        'assignments/' + encodeURIComponent(item.id) + '/reopen', account, { assignment_updated_at: item.updated_at });
      return result?.id === item.id && result.status === 'ACTIVE';
    }, async () => {
      const state = await fieldState(account, item.id);
      return state?.id === item.id && state.status === 'ACTIVE' && state.updated_at > item.updated_at;
    });
  },

  async completePeriod(account: string, period: string) {
    // Re-read IndexedDB inside the field lock, not from a stale render.
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('Periode aksi belum tersedia.');
    const [entries, visits, skips, corrections] = await Promise.all([
      storage.entries(account), storage.visits(account), storage.skips(account), storage.corrections(account),
    ]);
    const pending = pendingCloseCount(period, entries, visits, skips, corrections);
    if (pending) throw new Error(`${pending} catatan dalam cakupan penutupan belum dikonfirmasi. Sinkronkan atau tinjau dulu.`);
    const [year, month] = period.split('-');
    return reconcileWrite(async () => {
      const result = await authenticated<{ period: string; skipped_count: number; expired_closed_count: number }>(
        'periods/complete?' + new URLSearchParams({ year, month }), account, {});
      return result?.period === period && Number.isInteger(result.skipped_count) && result.skipped_count >= 0
        && Number.isInteger(result.expired_closed_count) && result.expired_closed_count >= 0;
    }, async () => {
      for (let page = 1, pages = 1; page <= pages; page++) {
        const data = await readTasks(account, new URLSearchParams({ status: 'ACTIVE', all: 'true', page: String(page), limit: '100' }));
        pages = data?.pagination?.total_pages;
        if (!Array.isArray(data?.items) || !Number.isInteger(pages) || pages < 0
          || data.items.some(item => item.status !== 'ACTIVE' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(item.period)
            || item.period <= period)) return false;
      }
      return true;
    });
  },

  async history(account: string, page: number) {
    const data = await authenticated<{ items: HistoryItem[]; pagination: { total_pages: number } }>(
      'history?' + new URLSearchParams({ page: String(page), limit: '30' }), account,
    );
    const items = data.items.map(item => ({
      id: item.id, offline_id: item.offline_id, assignment_id: item.assignment_id, can_id: item.can_id ?? null,
      qr_code: item.qr_code ?? null, nominal: item.nominal, collected_at: item.collected_at,
      owner_name: item.owner_name, owner_whatsapp: item.owner_whatsapp ?? null,
      owner_address: item.owner_address ?? null, dukuh_name: item.dukuh_name ?? null,
      rt: item.rt ?? null, rw: item.rw ?? null, result_outcome: item.result_outcome,
      physical_condition: item.physical_condition ?? null, condition: item.condition ?? null,
      sync_status: item.sync_status, period: item.period,
      submit_sequence: item.submit_sequence ?? 1,
    }));
    await storage.putHistory(account, items);
    return { pages: data.pagination.total_pages };
  },

  async correctVisit(account: string, visitId: string, nominal: number, reason: string) {
    const ack = await authenticated<{ id: string; submit_sequence: number }>(
      'visits/' + encodeURIComponent(visitId) + '/correct', account, {
        nominal, alasan_resubmit: reason, operation_id: crypto.randomUUID(), corrected_at: new Date().toISOString(),
      });
    if (!ack?.id) throw new Error('Koreksi kunjungan belum dikonfirmasi.');
    return ack;
  },

  async sync(account: string, target?: SyncTarget) {
    const selected = (kind: SyncTarget['kind'], id: string) => !target || (target.kind === kind && target.id === id);
    const terminal = (error: unknown): error is ApiError => error instanceof ApiError
      && [400, 403, 404, 409, 422].includes(error.status) && error.code !== 'ACCOUNT_CHANGED';
    const pending = (await storage.entries(account)).filter(entry =>
      entry.state === 'queued' && selected('collection', entry.offline_id));
    const assignments = pending.filter(entry => !entry.visit_outcome).map(entry => entry.assignment_id);
    for (let index = 0; index < assignments.length; index += BATCH_SIZE) {
      const batch = await storage.prepareBatch(account, assignments.slice(index, index + BATCH_SIZE));
      if (!batch.length) continue;
      const { results } = await authenticated<{ results: BatchResult[] }>('collections/batch', account, {
        collections: batch.map(toBatchItem),
      });
      if (!Array.isArray(results)) throw new Error('Konfirmasi server belum lengkap. Catatan tetap dalam antrean.');
      await storage.acknowledge(account, batch, results);
    }

    // The single collection endpoint keeps the exact VISIT assignment.
    // Do not send old prototype visits with the new payload contract.
    for (const visit of pending.filter(entry => entry.visit_outcome === 'ISI' && entry.payload_version === 2)) {
      const [entry] = await storage.prepareBatch(account, [visit.assignment_id]);
      if (!entry) continue;
      try {
        const ack = await authenticated<{ id: string; sync_status: string; offline_id?: string }>(
          'collections', account, {
            ...toBatchItem(entry),
            ...(entry.assignment_updated_at ? { assignment_updated_at: entry.assignment_updated_at } : { replay_only: true }),
          });
        if (!ack?.id || (ack.sync_status !== 'COMPLETED'
          && !(ack.sync_status === 'ALREADY_SYNCED' && ack.offline_id === entry.offline_id))) {
          throw new Error('Konfirmasi kunjungan isi belum cocok. Catatan tetap tersimpan.');
        }
        await storage.acknowledge(account, [entry], [{
          offline_id: entry.offline_id, status: ack.sync_status, server_id: ack.id,
        }]);
      } catch (error) {
        if (!terminal(error)) throw error;
        await storage.acknowledge(account, [entry], [{
          offline_id: entry.offline_id, status: 'FAILED', can_retry: false, error: error.message,
        }]);
      }
    }

    for (const entry of await storage.visits(account)) {
      if (entry.protocol_version !== 1 || entry.state !== 'queued' || !selected('visit', entry.offline_id)) continue;
      try {
        const ack = await authenticated<{ id: string; offline_id: string }>(
          'cans/' + encodeURIComponent(entry.can_id) + '/visits', account, {
            assignment_id: entry.assignment_id, offline_id: entry.offline_id,
            visited_at: entry.visited_at, outcome: entry.outcome,
            ...(entry.assignment_updated_at ? { assignment_updated_at: entry.assignment_updated_at } : { replay_only: true }),
          });
        if (!ack?.id || ack.offline_id !== entry.offline_id) {
          throw new Error('Konfirmasi kunjungan belum cocok. Catatan tetap tersimpan.');
        }
        await storage.finishVisit(entry, 'synced');
      } catch (error) {
        if (!terminal(error)) throw error;
        await storage.finishVisit(entry, 'review', error.message);
      }
    }

    for (const entry of await storage.corrections(account)) {
      if (entry.protocol_version !== 1 || entry.state !== 'queued' || !selected('correction', entry.operation_id)) continue;
      try {
        const ack = await authenticated<{ id: string; submit_sequence: number }>(
          'collections/' + encodeURIComponent(entry.source.id) + '/resubmit', account, {
            nominal: entry.nominal, alasan_resubmit: entry.alasan_resubmit,
            operation_id: entry.operation_id, corrected_at: entry.corrected_at,
          });
        if (!ack?.id || !Number.isInteger(ack.submit_sequence) || ack.submit_sequence <= entry.source.submit_sequence) {
          throw new Error('Konfirmasi koreksi belum cocok. Catatan tetap tersimpan.');
        }
        await storage.finishCorrection(entry, { state: 'synced', server_id: ack.id, submit_sequence: ack.submit_sequence });
      } catch (error) {
        if (!terminal(error)) throw error;
        await storage.finishCorrection(entry, { state: 'review', error: error.message });
      }
    }

    for (const entry of await storage.skips(account)) {
      if (entry.protocol_version !== 1 || entry.state !== 'queued'
        || (target && (target.kind !== 'skip' || target.id !== entry.operation_id))) continue;
      try {
        const state = await fieldState(account, entry.assignment_id);
        if (state?.id !== entry.assignment_id || !state.updated_at) throw new Error('Status tugas belum dapat diperiksa.');
        if (state.status === 'UNCOLLECTED' && state.skip_operation_id === entry.operation_id) {
          await storage.finishSkip(entry, 'synced');
          continue;
        }
        if (state.status !== 'ACTIVE' || state.updated_at !== entry.assignment_updated_at) {
          await storage.finishSkip(entry, 'review', 'Status atau revisi tugas berubah. Catatan lama tidak dikirim ulang.');
          continue;
        }
        const ack = await authenticated<{ id: string; status: string; reason_code: string; operation_id: string }>(
          'assignments/' + encodeURIComponent(entry.assignment_id) + '/skip', account, {
            operation_id: entry.operation_id, assignment_updated_at: entry.assignment_updated_at,
            reason_code: entry.reason_code, ...(entry.notes ? { notes: entry.notes } : {}),
          },
        );
        if (ack?.id !== entry.assignment_id || ack.operation_id !== entry.operation_id
          || ack.status !== 'UNCOLLECTED' || ack.reason_code !== entry.reason_code) {
          throw new Error('Konfirmasi Tidak Dijemput belum lengkap. Catatan tetap dalam antrean.');
        }
        await storage.finishSkip(entry, 'synced');
      } catch (error) {
        if (!terminal(error)) throw error;
        await storage.finishSkip(entry, 'review', error.message);
      }
    }
  },
};
