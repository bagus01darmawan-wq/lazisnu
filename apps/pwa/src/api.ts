import { beginWrite } from './app-activity.ts';
import { BATCH_SIZE, toBatchItem } from './domain.ts';
import type { BatchResult, CanDetails, HistoryItem, PwaUser, SkipEntry, SyncTarget, Task, VisitHistoryItem, Workspace } from './domain.ts';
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

type RequestOptions = { body?: object; account?: string; method?: 'DELETE' };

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

export function authenticatedDelete<T>(route: string, account: string): Promise<T> {
  return requestWithSession<T>(route, { account, method: 'DELETE' });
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
  };
}

type PeriodRef = { year: number; month: number };
type PeriodContext = {
  display_period: PeriodRef;
  awaiting_signature?: { period: string; waiting_for: string }[];
};

const periodKey = ({ year, month }: PeriodRef) => year + '-' + String(month).padStart(2, '0');
const getPeriodContext = (account: string) => authenticated<PeriodContext>('period-context', account);

interface PeriodCalendar {
  period: string;
  period_status: 'OPEN' | 'TOLERANCE' | 'LOCKED';
  due_date: string;
  tolerance_end: string;
  days_to_due: number;
  days_to_lock: number;
}

function readTasks(account: string, query: URLSearchParams) {
  return authenticated<{ items: TaskDto[]; pagination: { total_pages: number } }>('tasks?' + query, account);
}

function terminalActionFailure(error: unknown): error is ApiError {
  return error instanceof ApiError && [400, 403, 404, 409, 422].includes(error.status)
    && error.code !== 'ACCOUNT_CHANGED';
}

export async function withFieldLock<T>(account: string, work: () => Promise<T>): Promise<T> {
  const finishWrite = beginWrite();
  try {
    if (navigator.locks) return await navigator.locks.request('lazisnu-sync-' + account, work);
    return await work();
  } finally {
    finishWrite();
  }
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

  async displayPeriod(account: string) {
    return periodKey((await getPeriodContext(account)).display_period);
  },

  async periodReminders(account: string, period: string) {
    const [year, month] = period.split('-');
    const [context, schedule] = await Promise.allSettled([
      getPeriodContext(account),
      authenticated<PeriodCalendar>('period-info?' + new URLSearchParams({ year, month }), account),
    ]);
    const current = context.status === 'fulfilled' && context.value?.display_period
      && periodKey(context.value.display_period) === period ? context.value : undefined;
    const waiting = current?.awaiting_signature?.find(item => item.period === period)?.waiting_for;
    const calendar = schedule.status === 'fulfilled' && schedule.value?.period === period
      && ['OPEN', 'TOLERANCE', 'LOCKED'].includes(schedule.value.period_status)
      && [schedule.value.due_date, schedule.value.tolerance_end].every(date => Number.isFinite(Date.parse(date)))
      && [schedule.value.days_to_due, schedule.value.days_to_lock].every(days => Number.isInteger(days) && days >= 0)
      ? schedule.value : undefined;
    return {
      calendar,
      waitingFor: waiting === 'PPK' || waiting === 'BENDAHARA_RANTING' ? waiting : undefined,
      incomplete: !current || !calendar,
    };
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
    await storage.putWorkspace(workspace);
    return workspace;
  },

  async scan(code: string, account: string): Promise<Task> {
    const result = await authenticated<TaskDto>('scan/' + encodeURIComponent(code), account);
    const task = fieldTask(result);
    if (!task || result.status !== 'ACTIVE') throw new ApiError('Kaleng ini tidak memiliki tugas aktif.', 409);
    return task;
  },

  async taskDetails(account: string, task: Pick<Task, 'id' | 'can_id'>): Promise<CanDetails> {
    const result = await authenticated<CanDetails & { assignment_id: string; can_id: string }>(
      'assignments/' + encodeURIComponent(task.id) + '/can-details', account,
    );
    if (result?.assignment_id !== task.id || result.can_id !== task.can_id) {
      throw new Error('Detail kaleng tidak cocok dengan tugas ini.');
    }
    return result;
  },

  async proposalStatus(account: string, task: Task) {
    const result = await authenticated<{ assignment_id: string; can_id: string; proposal: ConditionProposal | null }>(
      'assignments/' + encodeURIComponent(task.id) + '/proposal-status', account,
    );
    if (result.assignment_id !== task.id || result.can_id !== task.can_id) {
      throw new Error('Status usulan untuk tugas ini belum tersedia.');
    }
    return result.proposal;
  },

  async uncollected(account: string, page: number, period?: string) {
    const query = new URLSearchParams({ page: String(page), limit: '30', kind: 'PICKUP', status: 'UNCOLLECTED' });
    if (period) {
      const [year, month] = period.split('-');
      query.set('year', year);
      query.set('month', month);
    }
    const data = await readTasks(account, query);
    return {
      items: data.items.flatMap(item => {
        const task = fieldTask(item);
        return task?.kind === 'PICKUP' && item.status === 'UNCOLLECTED' ? [task] : [];
      }),
      pages: data.pagination.total_pages,
    };
  },

  skipAssignment(account: string, entry: SkipEntry) {
    return authenticated<{ id: string; status: 'UNCOLLECTED'; operation_id: string; reason_code: string }>(
      'assignments/' + encodeURIComponent(entry.assignment_id) + '/skip', account,
      { reason_code: entry.reason_code, ...(entry.notes ? { notes: entry.notes } : {}),
        operation_id: entry.operation_id, assignment_updated_at: entry.assignment_updated_at },
    );
  },

  reopenAssignment(account: string, task: Task) {
    return authenticated<{ id: string; status: 'ACTIVE' }>(
      'assignments/' + encodeURIComponent(task.id) + '/reopen', account, {},
    );
  },

  completePeriod(account: string, period: string) {
    const [year, month] = period.split('-');
    return authenticated<{ period: string; skipped_count: number; expired_closed_count: number; message: string }>(
      'periods/complete?' + new URLSearchParams({ year, month }), account, {},
    );
  },

  visits(account: string, limit: number) {
    return authenticated<{ items: VisitHistoryItem[]; pagination: { total: number } }>(
      'visits?' + new URLSearchParams({ limit: String(limit), exclude_collected: 'true' }), account,
    );
  },

  collectionOwnerWhatsapp(account: string, id: string) {
    return authenticated<{ owner_whatsapp: string }>(
      'collections/' + encodeURIComponent(id) + '/owner-whatsapp', account,
    );
  },

  updateCollectionOwnerWhatsapp(account: string, id: string, number: string, expected: string) {
    return authenticated<{ owner_whatsapp: string }>(
      'collections/' + encodeURIComponent(id) + '/owner-whatsapp', account,
      { owner_whatsapp: number, expected_owner_whatsapp: expected },
    );
  },

  async history(account: string, page: number) {
    const data = await authenticated<{ items: (HistoryItem & CanDetails)[]; pagination: { total_pages: number } }>(
      'history?' + new URLSearchParams({ page: String(page), limit: '30' }), account,
    );
    const items = data.items.map(item => ({
      id: item.id, offline_id: item.offline_id, assignment_id: item.assignment_id, nominal: item.nominal,
      collected_at: item.collected_at, owner_name: item.owner_name, period: item.period,
      submit_sequence: item.submit_sequence ?? 1,
    }));
    await storage.putHistory(account, items);
    // Kontak hanya untuk UI online; jangan masukkan ke riwayat atau koreksi offline.
    const details = new Map<string, CanDetails>(data.items.map(({ id, qr_code, owner_whatsapp, owner_address, rt, rw }) =>
      [id, { qr_code, owner_whatsapp, owner_address, rt, rw }]));
    return { pages: data.pagination.total_pages, details };
  },

  async sync(account: string, target?: SyncTarget) {
    const selected = (kind: SyncTarget['kind'], id: string) => !target || (target.kind === kind && target.id === id);
    const pending = (await storage.entries(account)).filter(entry => entry.state === 'queued'
      && selected('collection', entry.offline_id));
    const assignments = pending.filter(entry => !entry.visit_outcome).map(entry => entry.assignment_id);
    for (let index = 0; index < assignments.length; index += BATCH_SIZE) {
      const batch = await storage.prepareBatch(account, assignments.slice(index, index + BATCH_SIZE));
      if (!batch.length) continue;
      const { results } = await authenticated<{ results: BatchResult[] }>('collections/batch', account, {
        collections: batch.map(toBatchItem),
      });
      await storage.acknowledge(account, batch, results);
    }
    for (const { assignment_id } of pending.filter(entry => entry.visit_outcome === 'ISI')) {
      const [entry] = await storage.prepareBatch(account, [assignment_id]);
      if (!entry) continue;
      try {
        // The single-item route keeps the exact VISIT assignment when periods change.
        const result = await authenticated<{ id?: string; sync_status: string; offline_id?: string }>(
          'collections', account, toBatchItem(entry),
        );
        const confirmed = result?.id && (result.sync_status === 'COMPLETED'
          || (result.sync_status === 'ALREADY_SYNCED' && result.offline_id === entry.offline_id));
        if (!confirmed) throw new Error('Konfirmasi kunjungan isi belum lengkap. Catatan tetap dalam antrean.');
        await storage.acknowledge(account, [entry], [{
          offline_id: entry.offline_id, status: result.sync_status, server_id: result.id,
        }]);
      } catch (error) {
        if (!terminalActionFailure(error)) throw error;
        await storage.acknowledge(account, [entry], [{
          offline_id: entry.offline_id, status: 'FAILED', can_retry: false, error: error.message,
        }]);
      }
    }
    for (const entry of await storage.visits(account)) {
      if (entry.state !== 'queued' || !selected('visit', entry.offline_id)) continue;
      try {
        const result = await authenticated<{ id: string; offline_id: string }>(
          'cans/' + encodeURIComponent(entry.can_id) + '/visits', account, {
            assignment_id: entry.assignment_id,
            offline_id: entry.offline_id,
            visited_at: entry.visited_at,
            outcome: entry.outcome,
          },
        );
        if (!result?.id || result.offline_id !== entry.offline_id) {
          throw new Error('Konfirmasi kunjungan belum lengkap. Catatan tetap dalam antrean.');
        }
        await storage.finishVisit(entry, 'synced');
      } catch (error) {
        if (!terminalActionFailure(error)) throw error;
        await storage.finishVisit(entry, 'review', error.message);
      }
    }
    for (const entry of await storage.skips(account)) {
      if (entry.state !== 'queued' || !selected('skip', entry.operation_id)) continue;
      try {
        const ack = await api.skipAssignment(account, entry);
        if (ack?.id !== entry.assignment_id || ack.status !== 'UNCOLLECTED'
          || ack.operation_id !== entry.operation_id || ack.reason_code !== entry.reason_code) {
          throw new Error('Konfirmasi Tidak Dijemput belum lengkap. Catatan tetap dalam antrean.');
        }
        await storage.finishSkip(entry, 'synced');
      } catch (error) {
        if (!terminalActionFailure(error)) throw error;
        await storage.finishSkip(entry, 'review', error.message);
      }
    }
    for (const entry of await storage.corrections(account)) {
      if (entry.state !== 'queued' || !selected('correction', entry.operation_id)) continue;
      try {
        const result = await authenticated<{ id: string; submit_sequence: number }>(
          'collections/' + encodeURIComponent(entry.source.id) + '/resubmit', account, {
            nominal: entry.nominal,
            alasan_resubmit: entry.alasan_resubmit,
            operation_id: entry.operation_id,
            corrected_at: entry.corrected_at,
          },
        );
        if (!result?.id || !Number.isInteger(result.submit_sequence) || result.submit_sequence <= entry.source.submit_sequence) {
          throw new Error('Konfirmasi koreksi belum lengkap. Koreksi tetap dalam antrean.');
        }
        await storage.finishCorrection(entry, { state: 'synced', server_id: result.id, submit_sequence: result.submit_sequence });
      } catch (error) {
        if (!(error instanceof ApiError) || ![400, 404, 409, 422].includes(error.status)) throw error;
        await storage.finishCorrection(entry, { state: 'review', error: error.message });
      }
    }
  },
};
