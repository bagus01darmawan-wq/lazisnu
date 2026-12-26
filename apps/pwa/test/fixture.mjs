import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const user = { id: 'f1', full_name: 'Petugas Uji', branch_name: 'Ranting Uji', role: 'PETUGAS' };
const demoTask = {
  id: '82d338be-0bf3-455d-923a-57a3be860055', can_id: '31df3c9d-82fe-4394-bcea-72910404c728',
  qr_code: 'LAZ-UJI-001', owner_name: 'Kaleng Uji', dukuh_name: 'Dukuh Uji',
  period: '2026-12', physical_condition: 'BAIK', condition: 'AKTIF', is_active: true,
  owner_whatsapp: '080000000099', owner_address: 'Alamat sintetis PWA', rt: '001', rw: '002',
  kind: 'PICKUP', status: 'ACTIVE', updated_at: '2026-12-01T00:00:00.000Z',
};

function token(type, userId = user.id, role = user.role) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ userId, role, exp: Math.floor(Date.now() / 1000) + 600 })).toString('base64url');
  return header + '.' + payload + '.fixture-' + type;
}

export async function listen(server, port = 0) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
}

const ok = data => ({ success: true, data });
const error = code => ({ success: false, error: { code, message: code } });

function jakartaDay(timestamp) {
  const millis = new Date(timestamp).getTime();
  return Number.isFinite(millis) ? new Date(millis + 7 * 3_600_000).toISOString().slice(0, 10) : '';
}

function collectionStats(items) {
  return { collected: items.length, total_nominal: items.reduce((total, item) => total + item.nominal, 0) };
}

function rupiah(amount) {
  return 'Rp ' + String(Math.max(0, Math.round(amount))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function calcBisyaroh(total) {
  return Math.ceil((total * 10) / 100 / 1000) * 1000;
}

const VAPID_PUBLIC_KEY = 'BA2sE12dFYcwKKEbYV09FLw_t6Dc92o1i-Lsw7PeHQLd9Eov0yEz8b-4JadKW_T6EsMs9PHclH0Y4hw5mWXzdME';
const DEMO_SUBMISSION_ID = '11111111-1111-4111-8111-111111111111';
// Satu setoran macet (PPK_SIGNED, masih ada tugas ACTIVE) untuk daftar Admin Ranting.
export const BLOCKED_SUBMISSION_ID = '22222222-2222-4222-8222-222222222222';
const SIGNED_BA_NUMBER = '001/BA/XII/2026';
const BA_DRAFT_WARNING = 'Draf';

export function createFixture({ freshTask = false, waitingFor, brokenRecap = false } = {}) {
  const task = { ...demoTask, ...(freshTask ? { id: randomUUID() } : {}) };
  const saved = new Map();
  const skipped = new Map();
  const submissions = new Map();
  const pushSubscriptions = new Map();
  submissions.set(BLOCKED_SUBMISSION_ID, { id: BLOCKED_SUBMISSION_ID, status: 'PPK_SIGNED', version: 2 });
  let ownerWhatsapp = task.owner_whatsapp;
  const sessions = new Set();
  const requests = [];
  function periodTotals(period) {
    const items = period === task.period ? [...saved.values()] : [];
    const total = items.reduce((sum, item) => sum + (item.result_outcome === 'KOSONG' ? 0 : Number(item.nominal ?? 0)), 0);
    const bisyaroh = calcBisyaroh(total);
    return { total_amount: total, collection_count: items.length, bisyaroh_amount: bisyaroh, net_amount: total - bisyaroh };
  }
  function submissionState(id) {
    return submissions.get(id) ?? { id, status: 'DRAFT', version: 1 };
  }
  function submissionDto(id, period = task.period) {
    const state = submissionState(id);
    const [year, month] = period.split('-').map(Number);
    const final = state.status === 'FINAL';
    return {
      id, officer_id: user.id, branch_id: 'branch-uji', period, period_year: year, period_month: month,
      ...periodTotals(period), status: state.status, version: state.version,
      ppk_signer_id: state.status === 'DRAFT' ? null : state.ppk_signer_id ?? user.id,
      bendahara_signer_id: final ? state.bendahara_signer_id ?? 'bendahara-uji' : null,
      finalized_at: final ? state.finalized_at ?? null : null,
      ba_number: final ? SIGNED_BA_NUMBER : null, pdf_url: null, formula_snapshot: null,
    };
  }
  function ppkBaText(id) {
    const state = submissionState(id);
    const totals = periodTotals(task.period);
    const final = state.status === 'FINAL';
    return {
      kind: 'ppk',
      title: 'BERITA ACARA SERAH TERIMA (BAST)',
      form_code: 'F-NUCARE/PYL-10 Rev. 0',
      ba_number: final ? SIGNED_BA_NUMBER : null,
      period: task.period,
      officer_name: user.full_name,
      branch_name: user.branch_name,
      table: [
        { label: 'Total setoran', value: rupiah(totals.total_amount) },
        { label: 'Bisyaroh (10%)', value: rupiah(totals.bisyaroh_amount) },
        { label: 'Bersih', value: rupiah(totals.net_amount) },
        { label: 'Jumlah kaleng', value: String(totals.collection_count) },
      ],
      statements: [
        'Pada hari ini Sabtu tanggal 19 bulan Desember tahun 2026 (19/12/2026) diserah terimakan hasil penghimpunan infaq/sedekah Koin NU oleh :',
        `Nama Petugas Amil / Relawan : ${user.full_name}`,
        `Alamat : ${user.branch_name}`,
        'No. SK / Surat Tugas : -',
        `Bertindak sebagai petugas amil atau relawan penghimpun koin NU Ranting ${user.branch_name} yang selanjutnya disebut PIHAK PERTAMA`,
        'Nama : Bendahara Ranting',
        'Jabatan NU Care Lazisnu : Bendahara Ranting',
        `Alamat : ${user.branch_name}`,
        `Bertindak sebagai pengurus / manajemen NU Care Lazisnu Ranting ${user.branch_name} yang selanjutnya disebut PIHAK KEDUA`,
        `PIHAK PERTAMA telah menyerahkan uang hasil penghimpunan koin NU periode bulan Desember 2026 kepada PIHAK KEDUA sejumlah ${rupiah(totals.net_amount)} (${rupiah(totals.net_amount)}) yang telah dihimpun pada Desember 2026.`,
      ],
      draft_warning: final ? null : BA_DRAFT_WARNING,
    };
  }
  const server = createServer(async (req, res) => {
    const { pathname: path, searchParams } = new URL(req.url, 'http://localhost');
    let input;
    if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'DELETE') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw) input = JSON.parse(raw);
    }
    requests.push({ path, url: req.url, input });
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const queryPeriod = () => {
      const year = Number(searchParams.get('year')) || 2026;
      const month = Number(searchParams.get('month')) || 12;
      return year + '-' + String(month).padStart(2, '0');
    };
    const session = (person = user) => {
      sessions.add(person.id);
      return { user: person, access_token: token('access', person.id, person.role),
        refresh_token: token('refresh', person.id, person.role) };
    };
    if (path === '/health/ready') return send(200, { status: 'ready' });
    if (path === '/v1/auth/login') {
      if (input.password !== 'uji-saja') return send(401, error('INVALID_CREDENTIALS'));
      if (input.identifier === 'petugas-uji') return send(200, ok(session()));
      if (input.identifier === 'staf-uji') return send(200, ok(session({ ...user, id: 's1', role: 'UNSUPPORTED' })));
      if (input.identifier === 'keuangan-uji') return send(200, ok(session({ ...user, id: 'f1', role: 'STAF_KEUANGAN' })));
      if (input.identifier === 'pengumpulan-uji') return send(200, ok(session({ ...user, id: 'p1', role: 'STAF_PENGUMPULAN' })));
      if (input.identifier === 'admin-uji') return send(200, ok(session({ ...user, id: 'a1', role: 'ADMIN_RANTING' })));
      if (input.identifier === 'kecamatan-uji') return send(200, ok(session({ ...user, id: 'k1', role: 'ADMIN_KECAMATAN' })));
      return send(401, error('INVALID_CREDENTIALS'));
    }
    if (path === '/v1/auth/request-otp') return send(200, ok({ retry_after_seconds: 300 }));
    if (path === '/v1/auth/verify-otp') {
      return input.otp === '135790' ? send(200, ok(session())) : send(400, error('OTP_INVALID'));
    }
    if (path === '/v1/auth/refresh') {
      return input.refresh_token?.endsWith('.fixture-refresh') && sessions.has(user.id)
        ? send(200, ok(session())) : send(401, error('REFRESH_REVOKED'));
    }
    if (path === '/v1/auth/logout') {
      sessions.delete(user.id);
      return send(200, ok({}));
    }
    const claims = req.headers.authorization?.endsWith('.fixture-access')
      ? JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url').toString('utf8')) : {};
    if (!sessions.has(claims.userId)) {
      return send(401, error('UNAUTHORIZED'));
    }
    if (path === '/v1/auth/me') return send(200, ok({ ...user, id: claims.userId, role: claims.role, officer: { is_active: true } }));
    if (path === '/v1/auth/password/status') return send(200, ok({ password_set: true, password_set_at: null, otp_phone: '628000000001' }));
    if (path === '/v1/mobile/web-push/config' && req.method === 'GET') {
      return send(200, ok({ enabled: true, public_key: VAPID_PUBLIC_KEY }));
    }
    if (path === '/v1/mobile/web-push/subscriptions' && req.method === 'POST') {
      if (typeof input?.endpoint !== 'string' || !input.endpoint.startsWith('https://')
          || typeof input?.keys?.p256dh !== 'string' || typeof input?.keys?.auth !== 'string') {
        return send(400, error('VALIDATION_ERROR'));
      }
      pushSubscriptions.set(input.endpoint, input);
      return send(200, ok({ saved: true }));
    }
    if (path === '/v1/mobile/web-push/subscriptions' && req.method === 'DELETE') {
      return send(200, ok({ removed: pushSubscriptions.delete(input?.endpoint) }));
    }
    if (path === '/v1/auth/sessions') return send(200, ok([{ id: 's1', device_label: 'Fixture', ip_address: 'fixture-private', is_current: true }]));
    if (path === '/v1/admin/branch-submissions' || path === '/v1/admin/period-drafts') {
      return send(200, ok([]));
    }
    // Rekap MWC: objek berbentuk seperti services/mwcRecap.ts. Daftar kosong akan
    // membuat halaman Rekap Admin Kecamatan membaca kolom yang tidak ada —
    // `brokenRecap` sengaja mengulangnya untuk menguji jaring pengaman layar.
    if (path === '/v1/admin/laporan-mwc') {
      if (brokenRecap) return send(200, ok([]));
      const [year, month] = queryPeriod().split('-').map(Number);
      return send(200, ok({
        period: queryPeriod(), period_year: year, period_month: month,
        kartu_ranting: {
          total: 46000, bisyaroh: 5000, ekspektasi_share: 13800, share_mwc: 13800, bersih: 27200,
          reported_count: 1, final_nol_count: 0, belum_lapor_count: 0,
        },
        kartu_program: { total: 90000, bisyaroh: 9000, bersih: 63000, reported_count: 1, belum_lapor_count: 0 },
        rows: [{
          branch_id: 'branch-uji', branch_name: user.branch_name, kind: 'RANTING', status: 'FINAL',
          total: 46000, selisih_share: 0, variance_reason: null, linked_periods: null,
          collection_count: 2, version: 1, aggregate_total: 46000, flags: [],
        }],
      }));
    }
    if (/^\/v1\/admin\/period-drafts\/[0-9a-f-]{36}\/approve$/.test(path)) return send(200, ok({ created_assignments: 1 }));
    if (req.method === 'GET' && /^\/v1\/admin\/period-drafts\/[0-9a-f-]{36}$/.test(path)) {
      const itemId = crypto.randomUUID();
      return send(200, ok({
        id: path.split('/').pop(), period: queryPeriod(), status: 'DRAFT',
        prepared_at: new Date().toISOString(), approved_at: null, approved_by_role: null,
        items: [{ id: itemId, qr_code: 'QR-1', owner_name: 'Warga Uji', officer_name: 'Petugas Uji', officer_id: 'p1', can_id: crypto.randomUUID() }],
        candidates: [{ id: 'p1', name: 'Petugas Uji' }],
      }));
    }
    if (/^\/v1\/admin\/period-drafts\/items\/[0-9a-f-]{36}$/.test(path) && (req.method === 'PATCH' || req.method === 'DELETE')) {
      return send(200, ok({ ok: true }));
    }
    if (/^\/v1\/admin\/branch-submissions\/[0-9a-f-]{36}\/pdf\/generate$/.test(path) && req.method === 'POST') {
      return send(200, ok({ pdf_hash: 'a'.repeat(64), version: 1, reused: false }));
    }
    if (/^\/v1\/admin\/branch-submissions\/[0-9a-f-]{36}\/pdf$/.test(path) && req.method === 'GET') {
      return send(200, ok({ download_url: 'https://signed.test/ba-ranting.pdf' }));
    }
    if (path === '/v1/mobile/submissions' && req.method === 'GET') {
      return send(200, ok(submissionDto(DEMO_SUBMISSION_ID, queryPeriod())));
    }
    if (path === '/v1/mobile/submissions/signed-history' && req.method === 'GET') {
      const state = submissionState(DEMO_SUBMISSION_ID);
      return send(200, ok(state.status === 'FINAL' ? [{
        id: DEMO_SUBMISSION_ID, period: task.period, period_year: 2026, period_month: 12,
        ba_number: SIGNED_BA_NUMBER, finalized_at: state.finalized_at ?? null,
      }] : []));
    }
    if (path === '/v1/mobile/keuangan/inbox' && req.method === 'GET') {
      const period = queryPeriod();
      const state = submissionState(DEMO_SUBMISSION_ID);
      const items = period === task.period && state.status === 'PPK_SIGNED' ? [{
        kind: 'ppk', submission_id: DEMO_SUBMISSION_ID, branch_id: 'branch-uji',
        branch_name: user.branch_name, officer_name: user.full_name,
        total: periodTotals(period).total_amount, status: state.status, version: state.version, needs_force: false,
      }] : [];
      return send(200, ok({ period, items }));
    }
    if (path === '/v1/mobile/keuangan/history' && req.method === 'GET') {
      const period = queryPeriod();
      const state = submissionState(DEMO_SUBMISSION_ID);
      const items = period === task.period && state.status === 'FINAL' ? [{
        id: DEMO_SUBMISSION_ID, period, period_year: 2026, period_month: 12, officer_name: user.full_name,
      }] : [];
      return send(200, ok({ period, items }));
    }
    if (path === '/v1/admin/branch/dashboard') {
      return send(200, ok({
        scope: { type: 'branch', branch_id: 'branch-uji', branch_name: user.branch_name },
        summary: { collection_nominal: 46000, total_officers: 3, active_cans: 5, task_closed: 1, task_total: 2 },
      }));
    }
    if (path === '/v1/mobile/ranting/setoran' && req.method === 'GET') {
      const period = queryPeriod();
      const items = period !== task.period ? [] : [BLOCKED_SUBMISSION_ID, DEMO_SUBMISSION_ID].map(id => {
        const state = submissionState(id);
        return {
          kind: 'ppk', submission_id: id, branch_id: 'branch-uji', branch_name: user.branch_name,
          officer_name: id === BLOCKED_SUBMISSION_ID ? 'Petugas Macet' : user.full_name,
          total: id === BLOCKED_SUBMISSION_ID ? 34000 : periodTotals(period).total_amount,
          status: state.status, version: state.version, needs_force: id === BLOCKED_SUBMISSION_ID,
        };
      });
      return send(200, ok({ period, items }));
    }
    const rantingAction = path.match(/^\/v1\/mobile\/submissions\/([0-9a-f-]{36})\/(force-finalize|reopen)$/);
    if (rantingAction) {
      const [, id, action] = rantingAction;
      const state = submissionState(id);
      const reopen = action === 'reopen';
      const reason = reopen ? input.reason : input.force_reason;
      // Server: alasan wajib (force min 5, reopen min 10), status dan versi harus cocok.
      if (typeof reason !== 'string' || reason.trim().length < (reopen ? 10 : 5)) {
        return send(400, error('VALIDATION_ERROR'));
      }
      if (input.expected_version !== state.version || state.status !== (reopen ? 'FINAL' : 'PPK_SIGNED')) {
        return send(409, error('CONFLICT'));
      }
      const result = { ...state, status: reopen ? 'DRAFT' : 'FINAL', version: state.version + 1 };
      submissions.set(id, result);
      return send(200, ok(result));
    }
    const submissionRoute = path.match(/^\/v1\/mobile\/submissions\/([0-9a-f-]{36})\/(sign|countersign|berita-acara|pdf|pdf-versions)$/);
    if (submissionRoute) {
      const [, id, action] = submissionRoute;
      const state = submissionState(id);
      if (action === 'berita-acara') return send(200, ok(ppkBaText(id)));
      if (action === 'pdf-versions') return send(200, ok([{ ...state, is_current: true }]));
      if (action === 'pdf') return state.status === 'FINAL'
        ? send(200, ok({ download_url: 'https://signed.example.invalid/ba.pdf?fixture=only', expires_in_seconds: 300 }))
        : send(409, error('CONFLICT'));
      if (state.version !== input.expected_version || (action === 'sign' ? state.status !== 'DRAFT' : state.status !== 'PPK_SIGNED')) {
        return send(409, error('CONFLICT'));
      }
      const signature = Buffer.from(input.signature_png ?? '', 'base64');
      if (input.consent !== true || signature.length > 50 * 1024 || signature.subarray(0, 4).toString('hex') !== '89504e47') {
        return send(400, error('VALIDATION_ERROR'));
      }
      const result = {
        ...state,
        status: action === 'countersign' ? 'FINAL' : 'PPK_SIGNED',
        ...(action === 'sign' ? { ppk_signer_id: user.id } : { bendahara_signer_id: 'bendahara-uji' }),
        ...(action === 'countersign' ? { finalized_at: new Date().toISOString() } : {}),
      };
      submissions.set(id, result);
      return send(200, ok(id === DEMO_SUBMISSION_ID ? submissionDto(id) : result));
    }
    if (path === '/v1/mobile/period-context') return send(200, ok({
      display_period: { year: 2026, month: 12 },
      awaiting_signature: waitingFor ? [{ period: task.period, waiting_for: waitingFor }] : [],
    }));
    if (path === '/v1/mobile/period-info') return send(200, ok({
      period: task.period, period_status: 'TOLERANCE', due_date: '2026-12-27T16:59:59.999Z',
      tolerance_end: '2027-01-09T16:59:59.999Z', days_to_due: 0, days_to_lock: 2,
    }));
    if (path === '/v1/mobile/assignments/' + task.id + '/proposal-status') {
      return send(200, ok({ assignment_id: task.id, can_id: task.can_id, proposal: null }));
    }
    if (path === '/v1/mobile/assignments/' + task.id + '/can-details') {
      const { id, can_id, qr_code, owner_whatsapp, owner_address, rt, rw } = task;
      if (saved.size || skipped.size) return send(404, error('ASSIGNMENT_NOT_FOUND'));
      return send(200, ok({ assignment_id: id, can_id, qr_code, owner_whatsapp, owner_address, rt, rw,
        last_collection: { nominal: 0, date: '2026-11-25T05:00:00.000Z' } }));
    }
    if (path === '/v1/mobile/dashboard') {
      const today = jakartaDay(Date.now());
      const weekday = new Date(today).getUTCDay();
      const weekStart = new Date(Date.parse(today) - weekday * 86_400_000).toISOString().slice(0, 10);
      const items = [...saved.values()];
      return send(200, ok({
        display_period: { year: 2026, month: 12 },
        today_stats: collectionStats(items.filter(item => jakartaDay(item.collected_at) === today)),
        week_stats: collectionStats(items.filter(item => jakartaDay(item.collected_at) >= weekStart)),
        month_stats: {
          ...collectionStats(items), task_total: 1, task_closed: saved.size,
          task_completed: saved.size, task_active: 1 - saved.size,
        },
        visit_tasks: { total: 0, completed: 0 },
      }));
    }
    if (path === '/v1/mobile/tasks/stats-range') {
      const start = searchParams.get('start') ?? '';
      const end = searchParams.get('end') ?? '';
      const items = [...saved.values()].filter(item => {
        const day = jakartaDay(item.collected_at);
        return !!day && day >= start && day <= end;
      });
      const stats = collectionStats(items);
      return send(200, ok({
        collected_in_range: stats.collected, nominal_in_range: stats.total_nominal,
        empty_in_range: items.filter(item => item.nominal === 0).length,
        task_closed_in_range: stats.collected, task_uncollected_in_range: 0, task_active_in_periods: 0,
        months_covered: items.length ? [task.period] : [],
      }));
    }
    if (path === '/v1/mobile/tasks') {
      const items = searchParams.get('status') === 'UNCOLLECTED'
        ? [...skipped.values()].map(item => ({ ...task, status: 'UNCOLLECTED', skip_reason_code: item.reason_code, skip_operation_id: item.operation_id }))
        : saved.size || skipped.size ? [] : [task];
      return send(200, ok({ items, pagination: { total_pages: 1 } }));
    }
    if (path === '/v1/mobile/scan/' + task.qr_code) {
      return saved.size || skipped.size ? send(409, error('QR_ALREADY_SUBMITTED')) : send(200, ok(task));
    }
    if (path === '/v1/mobile/visits') return send(200, ok({ items: [], pagination: { total: 0 } }));
    if (path === '/v1/mobile/assignments/' + task.id + '/field-state') {
      return send(200, ok({ id: task.id, status: saved.size ? 'COMPLETED' : skipped.size ? 'UNCOLLECTED' : 'ACTIVE',
        updated_at: task.updated_at, skip_operation_id: skipped.get(task.id)?.operation_id ?? null }));
    }
    if (path === '/v1/mobile/assignments/' + task.id + '/reopen') {
      if (!skipped.has(task.id) || input.assignment_updated_at !== task.updated_at) return send(409, error('ASSIGNMENT_CHANGED'));
      skipped.delete(task.id);
      task.updated_at = new Date(Date.parse(task.updated_at) + 1).toISOString();
      return send(200, ok({ id: task.id, status: 'ACTIVE' }));
    }
    if (path === '/v1/mobile/periods/complete') {
      const active = !saved.size && !skipped.size;
      if (active) skipped.set(task.id, {});
      return send(200, ok({ period: task.period, skipped_count: Number(active), expired_closed_count: 0 }));
    }
    if (path === '/v1/mobile/assignments/' + task.id + '/skip') {
      const previous = skipped.get(task.id);
      if (input.assignment_updated_at !== task.updated_at || saved.size || (previous && previous.operation_id !== input.operation_id)) {
        return send(409, error('SKIP_ASSIGNMENT_CHANGED'));
      }
      const result = previous ?? { id: task.id, status: 'UNCOLLECTED', reason_code: input.reason_code, operation_id: input.operation_id };
      skipped.set(task.id, result);
      return send(200, ok(result));
    }
    const contactId = /^\/v1\/mobile\/collections\/([^/]+)\/owner-whatsapp$/.exec(path)?.[1];
    if (contactId) {
      if (![...saved.values()].some(item => item.server_id === contactId)) return send(404, error('COLLECTION_NOT_FOUND'));
      if (req.method === 'POST') {
        if (input.expected_owner_whatsapp !== ownerWhatsapp) return send(409, error('CONFLICT'));
        ownerWhatsapp = input.owner_whatsapp;
      }
      return send(200, ok({ owner_whatsapp: ownerWhatsapp }));
    }
    if (path === '/v1/mobile/history') {
      const items = [...saved.values()].map(item => ({
        ...item, id: item.server_id, owner_name: task.owner_name, period: task.period, submit_sequence: 1,
        qr_code: task.qr_code, owner_whatsapp: ownerWhatsapp, owner_address: task.owner_address, rt: task.rt, rw: task.rw,
      }));
      return send(200, ok({ items, pagination: { total_pages: items.length ? 1 : 0 } }));
    }
    if (path === '/v1/mobile/collections/batch') {
      const results = input.collections.map(item => {
        const id = item.offline_id;
        const previous = saved.get(id);
        if (previous) return { offline_id: id, server_id: previous.server_id, status: 'ALREADY_SYNCED' };
        if (item.assignment_id !== task.id || item.can_id !== task.can_id || saved.size) {
          return { offline_id: id, status: 'FAILED', can_retry: false, error: 'Penugasan tidak dapat diproses.' };
        }
        const serverId = randomUUID();
        saved.set(id, { ...item, collected_at: item.collected_at ?? new Date().toISOString(), server_id: serverId });
        return { offline_id: id, server_id: serverId, status: 'COMPLETED' };
      });
      return send(200, ok({ results }));
    }
    return send(404, error('NOT_FOUND'));
  });
  return { server, saved, skipped, requests, pushSubscriptions, user, task };
}
