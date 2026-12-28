import { randomUUID } from 'node:crypto';
import type { Page, Route } from '@playwright/test';

export const PETUGAS = {
  id: 'f1',
  role: 'PETUGAS',
  full_name: 'Petugas Uji',
  branch_name: 'Ranting Uji',
} as const;

export const ADMIN = {
  id: 'k1',
  role: 'ADMIN_KECAMATAN',
  full_name: 'Admin Uji',
  branch_name: 'Ranting Uji',
} as const;

export const TUGAS = {
  id: '82d338be-0bf3-455d-923a-57a3be860055',
  can_id: '31df3c9d-82fe-4394-bcea-72910404c728',
  qr_code: 'LAZ-UJI-001',
  owner_name: 'Kaleng Uji',
  dukuh_name: 'Dukuh Uji',
  period: '2026-12',
  physical_condition: 'BAIK',
  condition: 'AKTIF',
  is_active: true,
  owner_whatsapp: '080000000099',
  owner_address: 'Alamat sintetis PWA',
  rt: '001',
  rw: '002',
  kind: 'PICKUP',
  status: 'ACTIVE',
  updated_at: '2026-12-01T00:00:00.000Z',
};

export interface MockPwaState {
  loggedIn: boolean;
  user: typeof PETUGAS | typeof ADMIN;
  saved: Map<string, Record<string, unknown> & { server_id: string }>;
  batchCalls: number;
  requests: string[];
}

export async function pasangMockApi(
  page: Page,
  opsi: { user?: typeof PETUGAS | typeof ADMIN; laporanRusak?: boolean } = {},
): Promise<MockPwaState> {
  const user = opsi.user ?? PETUGAS;
  const state: MockPwaState = {
    loggedIn: false,
    user,
    saved: new Map(),
    batchCalls: 0,
    requests: [],
  };

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    state.requests.push(`${method} ${path}`);

    const zat = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const ok = (data: unknown) => zat(200, { success: true, data });
    const gagal = (status: number, code: string, message: string) =>
      zat(status, { success: false, error: { code, message } });

    let body: Record<string, unknown> = {};
    try {
      body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    } catch {
      body = {};
    }

    const identifier = user.role === 'PETUGAS' ? 'petugas-uji' : 'admin-uji';
    if (path === '/api/login' && method === 'POST') {
      if (body.identifier === identifier && body.password === 'uji-saja') {
        state.loggedIn = true;
        return ok(user);
      }
      return gagal(401, 'INVALID_CREDENTIALS', 'Nomor handphone atau kata sandi salah.');
    }
    if (path === '/api/logout' && method === 'POST') {
      state.loggedIn = false;
      return ok({});
    }
    if (path === '/api/session' && method === 'GET') {
      return state.loggedIn ? ok(user) : gagal(401, 'SESSION_REQUIRED', 'Silakan masuk kembali.');
    }
    if (path === '/api/refresh' && method === 'POST') {
      return state.loggedIn ? ok(user) : gagal(401, 'REFRESH_REVOKED', 'Sesi perlu diverifikasi ulang.');
    }
    if (path === '/api/push/config' && method === 'GET') {
      return ok({ enabled: false, public_key: null });
    }
    if (path === '/api/period-context' && method === 'GET') {
      return ok({ display_period: { year: 2026, month: 12 }, awaiting_signature: [] });
    }
    if (path === '/api/period-info' && method === 'GET') {
      return ok({
        period: '2026-12',
        period_status: 'TOLERANCE',
        due_date: '2026-12-27T16:59:59.999Z',
        tolerance_end: '2027-01-09T16:59:59.999Z',
        days_to_due: 0,
        days_to_lock: 2,
      });
    }
    if (path === '/api/dashboard' && method === 'GET') {
      const items = [...state.saved.values()];
      const nominal = items.reduce((total, item) => total + Number(item.nominal ?? 0), 0);
      const stats = { collected: items.length, total_nominal: nominal };
      return ok({
        display_period: { year: 2026, month: 12 },
        today_stats: stats,
        week_stats: stats,
        month_stats: {
          ...stats,
          task_total: 1,
          task_closed: items.length,
          task_completed: items.length,
          task_active: Math.max(0, 1 - items.length),
        },
        visit_tasks: { total: 0, completed: 0 },
      });
    }
    if (path === '/api/tasks' && method === 'GET') {
      if (url.searchParams.get('status') === 'UNCOLLECTED') {
        return ok({ items: [], pagination: { total_pages: 0 } });
      }
      const items = state.saved.size > 0 ? [] : [TUGAS];
      return ok({ items, pagination: { total_pages: 1 } });
    }
    if (path === `/api/scan/${TUGAS.qr_code}` && method === 'GET') {
      return state.saved.size > 0
        ? gagal(409, 'QR_ALREADY_SUBMITTED', 'Tugas untuk kaleng ini sudah diselesaikan.')
        : ok(TUGAS);
    }
    if (path === `/api/assignments/${TUGAS.id}/proposal-status` && method === 'GET') {
      return ok({ assignment_id: TUGAS.id, can_id: TUGAS.can_id, proposal: null });
    }
    if (path === `/api/assignments/${TUGAS.id}/can-details` && method === 'GET') {
      return ok({
        assignment_id: TUGAS.id,
        can_id: TUGAS.can_id,
        qr_code: TUGAS.qr_code,
        owner_whatsapp: TUGAS.owner_whatsapp,
        owner_address: TUGAS.owner_address,
        rt: TUGAS.rt,
        rw: TUGAS.rw,
        last_collection: { nominal: 0, date: '2026-11-25T05:00:00.000Z' },
      });
    }
    if (path === `/api/assignments/${TUGAS.id}/field-state` && method === 'GET') {
      return ok({
        id: TUGAS.id,
        status: state.saved.size > 0 ? 'COMPLETED' : 'ACTIVE',
        updated_at: TUGAS.updated_at,
        skip_operation_id: null,
      });
    }
    if (path === '/api/visits' && method === 'GET') {
      return ok({ items: [], pagination: { total: 0 } });
    }
    if (path === '/api/history' && method === 'GET') {
      const items = [...state.saved.values()].map((item) => ({
        id: item.server_id,
        offline_id: item.offline_id,
        assignment_id: item.assignment_id,
        can_id: item.can_id,
        qr_code: TUGAS.qr_code,
        nominal: item.nominal,
        collected_at: item.collected_at,
        owner_name: TUGAS.owner_name,
        owner_whatsapp: TUGAS.owner_whatsapp,
        owner_address: TUGAS.owner_address,
        dukuh_name: TUGAS.dukuh_name,
        rt: TUGAS.rt,
        rw: TUGAS.rw,
        result_outcome: item.result_outcome ?? 'BERISI',
        physical_condition: item.physical_condition ?? 'BAIK',
        condition: TUGAS.condition,
        sync_status: 'COMPLETED',
        period: TUGAS.period,
        submit_sequence: 1,
      }));
      return ok({ items, pagination: { total_pages: items.length > 0 ? 1 : 0 } });
    }
    if (path === '/api/collections/batch' && method === 'POST') {
      state.batchCalls += 1;
      const collections = Array.isArray(body.collections) ? body.collections : [];
      const results = collections.map((raw) => {
        const item = raw as Record<string, unknown>;
        const offlineId = String(item.offline_id);
        const existing = state.saved.get(offlineId);
        if (existing) {
          return { offline_id: offlineId, server_id: existing.server_id, status: 'ALREADY_SYNCED' };
        }
        const server_id = randomUUID();
        state.saved.set(offlineId, { ...item, server_id });
        return { offline_id: offlineId, server_id, status: 'COMPLETED' };
      });
      return ok({ results });
    }
    if (path === '/api/admin/branch-submissions' && method === 'GET') {
      return ok([]);
    }
    if (path === '/api/admin/laporan-mwc' && method === 'GET') {
      if (opsi.laporanRusak) return ok([]);
      return ok({
        period: '2026-12',
        period_year: 2026,
        period_month: 12,
        kartu_ranting: {
          total: 46000,
          bisyaroh: 5000,
          ekspektasi_share: 13800,
          share_mwc: 13800,
          bersih: 27200,
          reported_count: 1,
          final_nol_count: 0,
          belum_lapor_count: 0,
        },
        kartu_program: { total: 90000, bisyaroh: 9000, bersih: 63000, reported_count: 1, belum_lapor_count: 0 },
        rows: [],
      });
    }

    return gagal(404, 'MOCK_NOT_FOUND', `Rute mock belum tersedia: ${method} ${path}`);
  });

  return state;
}
