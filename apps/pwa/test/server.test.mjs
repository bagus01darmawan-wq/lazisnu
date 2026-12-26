import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createPwaServer } from '../server.mjs';
import { BLOCKED_SUBMISSION_ID, createFixture, listen } from './fixture.mjs';
import signatureFixture from './signature-fixture.cjs';

const fixture = createFixture();
const origin = 'http://127.0.0.1';
let server;
let host;

before(async () => {
  const apiUrl = await listen(fixture.server);
  server = createPwaServer({ apiUrl, origin });
  host = await listen(server);
});

after(() => Promise.all([server, fixture.server].map(service => new Promise(resolve => service.close(resolve)))));

function post(route, body, headers = {}) {
  return fetch(host + '/api/' + route, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}
function cookieHeader(response) {
  return response.headers.getSetCookie().map(line => line.split(';')[0]).join('; ');
}

test('konfigurasi staging menolak origin non-HTTPS atau origin dengan path', () => {
  for (const origin of ['http://pwa.test', 'https://pwa.test/pwa', 'https://name@pwa.test']) {
    assert.throws(() => createPwaServer({ apiUrl: 'http://backend-staging:4001', origin, requireHttps: true }), /origin HTTPS kanonis/);
  }
});

test('upstream HTTP hanya untuk nama service internal, bukan host publik atau IP', () => {
  const origin = 'https://pwa.test';
  assert.ok(createPwaServer({ apiUrl: 'http://backend-staging:4001', origin, requireHttps: true }));
  for (const apiUrl of ['http://backend.example.test:4001', 'http://10.0.0.5:4001', 'http://[fd00::1]:4001']) {
    assert.throws(
      () => createPwaServer({ apiUrl, origin, requireHttps: true }),
      /HTTPS, loopback HTTP, atau nama service internal HTTP/,
    );
  }
});

test('login, profil, unggah batch, replay dan logout lewat origin PWA', async () => {
  const login = await post('login', { identifier: 'petugas-uji', password: 'uji-saja', device_id: 'pwa' });
  assert.equal(login.status, 200);
  assert.equal(login.headers.get('cache-control'), 'no-store');
  assert.ok(login.headers.getSetCookie().every(cookie => /HttpOnly; SameSite=Strict/.test(cookie)));
  const { data } = await login.json();
  assert.equal(data.id, fixture.user.id);
  assert.deepEqual(Object.keys(data).sort(), ['branch_name', 'full_name', 'id', 'role']);
  const cookie = cookieHeader(login);
  const headers = { Cookie: cookie, 'X-PWA-Account': data.id };
  const profile = await fetch(host + '/api/session', { headers });
  assert.equal((await profile.json()).data.id, data.id);

  const tasks = await fetch(host + '/api/tasks?kind=PICKUP', { headers });
  assert.equal((await tasks.json()).data.items.length, 1);
  assert.equal(fixture.requests.at(-1).url, '/v1/mobile/tasks?kind=PICKUP');
  const wrong = await fetch(host + '/api/tasks', { headers: { ...headers, 'X-PWA-Account': 'different' } });
  assert.equal(wrong.status, 403);

  const item = { assignment_id: fixture.task.id, can_id: fixture.task.can_id, offline_id: 'uji-1', result_outcome: 'KOSONG' };
  const first = await post('collections/batch', { collections: [item] }, headers);
  const firstResult = (await first.json()).data.results[0];
  assert.equal(firstResult.status, 'COMPLETED');
  const replay = await post('collections/batch', { collections: [item] }, headers);
  assert.equal((await replay.json()).data.results[0].status, 'ALREADY_SYNCED');
  assert.equal(fixture.saved.size, 1);

  const refresh = await post('refresh', {}, headers);
  assert.equal(refresh.status, 200);
  assert.equal((await refresh.json()).data, undefined);
  const logout = await post('logout', {}, headers);
  assert.ok(logout.headers.getSetCookie().every(line => line.includes('Max-Age=0')));
});

test('scope peran, origin permintaan, dan daftar route', async () => {
  const login = await post('login', { identifier: 'staf-uji', password: 'uji-saja' });
  assert.equal(login.status, 403);
  assert.equal(login.headers.getSetCookie().length, 0);
  const count = fixture.requests.length;
  const crossOrigin = await post('login', { identifier: 'petugas-uji', password: 'uji-saja' },
    { Origin: 'https://elsewhere.invalid' });
  assert.equal(crossOrigin.status, 403);
  const privateRoute = await fetch(host + '/api/admin/config');
  assert.equal(privateRoute.status, 404);
  const reopen = await post('assignments/' + fixture.task.id + '/reopen', {});
  assert.equal(reopen.status, 401);
  assert.equal(fixture.requests.length, count);
});

test('BA dan PDF: peran, versi dan payload PNG mendekati batas via proxy', async () => {
  const petugas = await post('login', { identifier: 'petugas-uji', password: 'uji-saja' });
  const finance = await post('login', { identifier: 'keuangan-uji', password: 'uji-saja' });
  assert.equal(petugas.status, 200);
  assert.equal(finance.status, 200);
  const field = { Cookie: cookieHeader(petugas), 'X-PWA-Account': (await petugas.json()).data.id };
  const office = { Cookie: cookieHeader(finance), 'X-PWA-Account': (await finance.json()).data.id };
  const route = 'submissions/' + crypto.randomUUID();
  const png = signatureFixture.syntheticSignature();
  const input = { signature_png: png.toString('base64'), consent: true, expected_version: 1 };
  assert.ok(png.length <= 50 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(input)) > 64 * 1024);
  const before = fixture.requests.length;
  assert.equal((await post(route + '/countersign', input, field)).status, 403);
  assert.equal((await post(route + '/sign', input, office)).status, 403);
  assert.equal((await post('collections/batch', { collections: [] }, office)).status, 403);
  const assignment = 'assignments/' + fixture.task.id;
  assert.equal((await post(assignment + '/reopen', {}, office)).status, 403);
  assert.equal((await post('periods/complete?year=2026&month=12', {}, office)).status, 403);
  assert.equal((await fetch(host + '/api/visits', { headers: office })).status, 403);
  assert.equal((await fetch(host + '/api/' + assignment + '/can-details', { headers: office })).status, 403);
  assert.equal((await fetch(host + '/api/' + assignment + '/proposal-status', { headers: office })).status, 403);
  assert.equal(fixture.requests.length, before);
  const proposal = await fetch(host + '/api/' + assignment + '/proposal-status', { headers: field });
  assert.equal(proposal.status, 200);
  assert.equal(proposal.headers.get('cache-control'), 'no-store');
  assert.equal((await proposal.json()).data.assignment_id, fixture.task.id);
  const calendar = await fetch(host + '/api/period-info?year=2026&month=12', { headers: office });
  assert.equal(calendar.status, 200);
  assert.equal(calendar.headers.get('cache-control'), 'no-store');
  const state = await fetch(host + '/api/' + assignment + '/field-state', { headers: field });
  assert.equal(state.status, 200);
  assert.equal(state.headers.get('cache-control'), 'no-store');
  assert.equal((await state.json()).data.id, fixture.task.id);
  assert.equal((await post(assignment + '/reopen', { assignment_updated_at: fixture.task.updated_at }, field)).status, 409);
  assert.equal(fixture.requests.at(-1).path, '/v1/mobile/' + assignment + '/reopen');
  assert.equal((await post('periods/complete?year=2026&month=12', {}, field)).status, 200);
  assert.equal(fixture.requests.at(-1).url, '/v1/mobile/periods/complete?year=2026&month=12');
  const read = (path, headers = field) => fetch(host + '/api/' + route + '/' + path, { headers });
  assert.equal((await (await read('berita-acara')).json()).data.draft_warning, 'Draf');
  assert.equal((await read('pdf')).status, 409);
  const signed = await post(route + '/sign', input, field);
  assert.equal(signed.status, 200);
  assert.deepEqual(fixture.requests.at(-1).input, input);
  assert.equal((await signed.json()).data.status, 'PPK_SIGNED');
  assert.equal((await post(route + '/countersign', { ...input, expected_version: 2 }, office)).status, 409);
  const final = await post(route + '/countersign', input, office);
  assert.equal(final.status, 200);
  assert.deepEqual(fixture.requests.at(-1).input, input);
  assert.equal((await final.json()).data.status, 'FINAL');
  assert.equal((await (await read('berita-acara', office)).json()).data.draft_warning, null);
  const pdf = await read('pdf', office);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('cache-control'), 'no-store');
  assert.equal(new URL((await pdf.json()).data.download_url).protocol, 'https:');
  assert.deepEqual((await (await read('pdf-versions')).json()).data.map(item => [item.version, item.status, item.is_current]), [[1, 'FINAL', true]]);
});

test('persetujuan dan rekap punya izin terpisah; admin ranting tidak dapat membuka rekap MWC', async () => {
  async function login(identifier) {
    const response = await post('login', { identifier, password: 'uji-saja' });
    assert.equal(response.status, 200);
    return { Cookie: cookieHeader(response), 'X-PWA-Account': (await response.json()).data.id };
  }
  const staf = await login('pengumpulan-uji');
  const admin = await login('admin-uji');
  const district = await login('kecamatan-uji');
  const field = await login('petugas-uji');
  const route = 'admin/period-drafts/' + crypto.randomUUID() + '/approve';
  for (const forbidden of [admin, district, field]) assert.equal((await post(route, {}, forbidden)).status, 403);
  assert.equal((await post(route, { branch_id: 'tidak-diizinkan' }, staf)).status, 400);
  assert.equal((await post(route, {}, staf)).status, 200);
  assert.equal((await fetch(host + '/api/admin/branch-submissions', { headers: admin })).status, 200);
  assert.equal((await fetch(host + '/api/admin/laporan-mwc', { headers: admin })).status, 403);
  assert.equal((await fetch(host + '/api/admin/laporan-mwc', { headers: district })).status, 200);
  assert.equal((await fetch(host + '/api/admin/branch-submissions', { headers: staf })).status, 403);
  const edit = 'collections/' + crypto.randomUUID() + '/owner-whatsapp';
  assert.equal((await post(edit, { owner_whatsapp: '628000000001' }, staf)).status, 403);
});

test('Batch 9: SK draft+BA, SP ubah/hapus item, dan batas peran proxy', async () => {
  async function login(identifier) {
    const response = await post('login', { identifier, password: 'uji-saja' });
    assert.equal(response.status, 200);
    return { Cookie: cookieHeader(response), 'X-PWA-Account': (await response.json()).data.id };
  }
  const sp = await login('pengumpulan-uji');
  const sk = await login('keuangan-uji');
  const ar = await login('admin-uji');
  const field = await login('petugas-uji');
  const id = () => crypto.randomUUID();
  const get = (route, headers) => fetch(host + '/api/' + route, { headers });
  const write = (method, route, headers, body) => fetch(host + '/api/' + route, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const patch = (route, headers, body) => write('PATCH', route, headers, body);
  const del = (route, headers) => write('DELETE', route, headers);

  // SK: daftar, rincian, dan setujui draft kini diizinkan proxy.
  const draftId = id();
  assert.equal((await get('admin/period-drafts', sk)).status, 200);
  assert.equal((await get('admin/period-drafts/' + draftId, sk)).status, 200);
  assert.equal((await post('admin/period-drafts/' + draftId + '/approve', {}, sk)).status, 200);

  // SP: ubah petugas (PATCH) dan keluarkan item (DELETE) diizinkan.
  const itemId = id();
  assert.equal((await patch('admin/period-drafts/items/' + itemId, sp, { officer_id: 'p1' })).status, 200);
  assert.equal((await del('admin/period-drafts/items/' + itemId, sp)).status, 200);

  // SK/AR/PETUGAS tidak boleh ubah/hapus item; tanpa sesi 401; GET item 404.
  assert.equal((await patch('admin/period-drafts/items/' + itemId, sk, {})).status, 403);
  assert.equal((await del('admin/period-drafts/items/' + itemId, sk)).status, 403);
  assert.equal((await patch('admin/period-drafts/items/' + itemId, ar, {})).status, 403);
  assert.equal((await patch('admin/period-drafts/items/' + itemId, field, {})).status, 403);
  assert.equal((await patch('admin/period-drafts/items/' + itemId, {}, {})).status, 401);
  assert.equal((await get('admin/period-drafts/items/' + itemId, sp)).status, 404);

  // BA ranting: SK boleh daftar, baca PDF, dan terbitkan PDF (keputusan pemilik).
  const baId = id();
  assert.equal((await get('admin/branch-submissions', sk)).status, 200);
  assert.equal((await get('admin/branch-submissions/' + baId + '/pdf', sk)).status, 200);
  assert.equal((await post('admin/branch-submissions/' + baId + '/pdf/generate', {}, sk)).status, 200);
  // SP tetap ditolak untuk BA ranting.
  assert.equal((await get('admin/branch-submissions', sp)).status, 403);
});

test('Batch 12: Web Push config dan langganan untuk semua peran PWA lewat proxy', async () => {
  async function login(identifier) {
    const response = await post('login', { identifier, password: 'uji-saja' });
    assert.equal(response.status, 200);
    return { Cookie: cookieHeader(response), 'X-PWA-Account': (await response.json()).data.id };
  }
  const accounts = await Promise.all(
    ['petugas-uji', 'keuangan-uji', 'pengumpulan-uji', 'admin-uji', 'kecamatan-uji'].map(login),
  );
  const get = (route, headers) => fetch(host + '/api/' + route, { headers });
  const write = (method, route, headers, body) => fetch(host + '/api/' + route, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const keys = { p256dh: 'p256dh-uji', auth: 'auth-uji' };

  for (const account of accounts) {
    const config = await get('push/config', account);
    assert.equal(config.status, 200);
    assert.equal(config.headers.get('cache-control'), 'no-store');
    const configBody = await config.json();
    assert.equal(configBody.data.enabled, true);
    assert.equal(typeof configBody.data.public_key, 'string');
    assert.equal(fixture.requests.at(-1).path, '/v1/mobile/web-push/config');
  }

  const endpoints = accounts.map((_, index) => `https://fcm.googleapis.com/fcm/send/pwa-batch12-${index}-${crypto.randomUUID()}`);
  for (const [index, account] of accounts.entries()) {
    const saved = await write('POST', 'push/subscriptions', account, { endpoint: endpoints[index], keys });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).data.saved, true);
    assert.equal(fixture.requests.at(-1).path, '/v1/mobile/web-push/subscriptions');
    assert.deepEqual(fixture.requests.at(-1).input, { endpoint: endpoints[index], keys });
  }
  const removed = await write('DELETE', 'push/subscriptions', accounts[0], { endpoint: endpoints[0] });
  assert.equal(removed.status, 200);
  assert.equal((await removed.json()).data.removed, true);
  assert.equal(fixture.requests.at(-1).path, '/v1/mobile/web-push/subscriptions');
  assert.deepEqual(fixture.requests.at(-1).input, { endpoint: endpoints[0] });

  const before = fixture.requests.length;
  assert.equal((await get('push/config', {})).status, 401);
  assert.equal((await write('POST', 'push/subscriptions', {}, { endpoint: endpoints[1], keys })).status, 401);
  assert.equal((await write('DELETE', 'push/subscriptions', {}, { endpoint: endpoints[1] })).status, 401);
  assert.equal((await get('push/config', { ...accounts[0], 'X-PWA-Account': 'akun-lain' })).status, 403);
  const foreign = await write('POST', 'push/subscriptions', { ...accounts[0], Origin: 'https://elsewhere.invalid' },
    { endpoint: endpoints[1], keys });
  assert.equal(foreign.status, 403);
  // Peran di luar 5 peran PWA ditolak walau memakai sesi akun yang sah.
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    userId: 'f1', role: 'PERAN_ASING', exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const forged = header + '.' + claims + '.fixture-access';
  const badRole = await get('push/config', {
    Cookie: 'lazisnu_pwa_access=' + forged, 'X-PWA-Account': 'f1',
  });
  assert.equal(badRole.status, 403);
  assert.equal(fixture.requests.length, before);
});

test('Batch 10: AR daftar setoran, ringkasan, baca BA PPK, force/reopen; peran lain ditolak proxy', async () => {
  async function login(identifier) {
    const response = await post('login', { identifier, password: 'uji-saja' });
    assert.equal(response.status, 200);
    return { Cookie: cookieHeader(response), 'X-PWA-Account': (await response.json()).data.id };
  }
  const ar = await login('admin-uji');
  const others = [await login('kecamatan-uji'), await login('keuangan-uji'), await login('pengumpulan-uji'), await login('petugas-uji')];
  const sk = others[1];
  const id = () => crypto.randomUUID();
  const get = (route, headers) => fetch(host + '/api/' + route, { headers });
  const send = (route, headers, body) => fetch(host + '/api/' + route, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

  // Daftar setoran PPK dan ringkasan ranting: hanya AR, diteruskan ke jalur server yang benar.
  const list = await get('ranting/setoran?year=2026&month=12', ar);
  assert.equal(list.status, 200);
  assert.equal(list.headers.get('cache-control'), 'no-store');
  const items = (await list.json()).data.items;
  assert.equal(items.find(item => item.needs_force).status, 'PPK_SIGNED');
  assert.equal(fixture.requests.at(-1).url, '/v1/mobile/ranting/setoran?year=2026&month=12');
  const dashboard = await get('admin/branch/dashboard?year=2026&months=12', ar);
  assert.equal(dashboard.status, 200);
  assert.equal((await dashboard.json()).data.summary.collection_nominal, 46000);
  assert.equal(fixture.requests.at(-1).url, '/v1/admin/branch/dashboard?year=2026&months=12');
  const before = fixture.requests.length;
  for (const other of others) {
    assert.equal((await get('ranting/setoran', other)).status, 403);
    assert.equal((await get('admin/branch/dashboard', other)).status, 403);
  }
  assert.equal(fixture.requests.length, before);

  // Baca BA PPK: AR kini diizinkan; petugas & SK tetap; AK & SP tetap ditolak.
  for (const [path, status] of [['berita-acara', 200], ['pdf-versions', 200], ['pdf', 409]]) {
    const response = await get('submissions/' + id() + '/' + path, ar);
    assert.equal(response.status, status);
    assert.equal(fixture.requests.at(-1).path.split('/').at(-1), path);
  }
  const read = fixture.requests.length;
  for (const allowed of [sk, others[3]]) {
    assert.equal((await get('submissions/' + id() + '/berita-acara', allowed)).status, 200);
  }
  for (const denied of [others[0], others[2]]) {
    assert.equal((await get('submissions/' + id() + '/berita-acara', denied)).status, 403);
  }
  assert.equal(fixture.requests.length, read + 2);

  // Penolakan aturan server (alasan terlalu pendek; status/versi tidak cocok) diteruskan apa adanya.
  const submission = 'submissions/' + BLOCKED_SUBMISSION_ID + '/';
  assert.equal((await send(submission + 'force-finalize', ar, { force_reason: 'a', expected_version: 2 })).status, 400);
  assert.equal((await send(submission + 'reopen', ar, { reason: 'alasan yang cukup panjang', expected_version: 2 })).status, 409);

  // Force-finalize dan reopen: hanya AR; alasan dan versi diteruskan apa adanya.
  const force = await send(submission + 'force-finalize', ar, { force_reason: 'PPK sakit, sisa 1 kaleng', expected_version: 2 });
  assert.equal(force.status, 200);
  assert.equal((await force.json()).data.status, 'FINAL');
  assert.equal(fixture.requests.at(-1).path, '/v1/mobile/' + submission + 'force-finalize');
  assert.deepEqual(fixture.requests.at(-1).input, { force_reason: 'PPK sakit, sisa 1 kaleng', expected_version: 2 });
  const reopened = await send(submission + 'reopen', ar, { reason: 'ada koreksi nominal dari PPK', expected_version: 3 });
  assert.equal(reopened.status, 200);
  assert.equal((await reopened.json()).data.status, 'DRAFT');
  assert.equal(fixture.requests.at(-1).path, '/v1/mobile/' + submission + 'reopen');
  assert.deepEqual(fixture.requests.at(-1).input, { reason: 'ada koreksi nominal dari PPK', expected_version: 3 });

  const blocked = fixture.requests.length;
  for (const other of others) {
    assert.equal((await send(submission + 'force-finalize', other, { force_reason: 'alasan uji' })).status, 403);
    assert.equal((await send(submission + 'reopen', other, { reason: 'alasan uji panjang' })).status, 403);
  }
  assert.equal((await send(submission + 'force-finalize', {}, { force_reason: 'alasan uji' })).status, 401);
  // Rute yang tidak dibuka tetap ditolak: metode salah, generate PDF PPK, dan
  // buka kembali BA ranting (bukan lingkup batch ini).
  assert.equal((await send('admin/branch/dashboard', ar, {})).status, 404);
  assert.equal((await send(submission + 'pdf/generate', ar, {})).status, 404);
  assert.equal((await send('admin/branch-submissions/' + id() + '/reopen', ar, { reason: 'bukan lingkup batch ini' })).status, 404);
  assert.equal(fixture.requests.length, blocked);
});

test('profil menyembunyikan nomor penuh, alamat IP sesi, dan tidak meneruskan nomor OTP kiriman klien', async () => {
  const login = await post('login', { identifier: 'petugas-uji', password: 'uji-saja' });
  const headers = { Cookie: cookieHeader(login), 'X-PWA-Account': (await login.json()).data.id };
  const status = await fetch(host + '/api/account/password/status', { headers });
  assert.deepEqual((await status.json()).data, { password_set: true, password_set_at: null, masked_phone: '6280••••001' });
  const sessions = await fetch(host + '/api/account/sessions', { headers });
  assert.deepEqual((await sessions.json()).data, [{ id: 's1', device_label: 'Fixture', is_current: true }]);
  assert.equal((await post('account/password/otp', { phone: 'nomor-lain' }, headers)).status, 200);
  assert.deepEqual(fixture.requests.at(-1).input, { phone: '628000000001' });
});

test('OTP memakai kontrak petugas dan token tetap di cookie HttpOnly', async () => {
  const requested = await post('request-otp', { phone: '080000000001', irrelevant: 'discard' });
  assert.equal(requested.status, 200);
  assert.deepEqual(fixture.requests.at(-1).input, { phone: '080000000001' });
  const verified = await post('verify-otp', { phone: '080000000001', otp: '135790', device_id: 'pwa-otp' });
  assert.equal(verified.status, 200);
  assert.equal(verified.headers.getSetCookie().length, 2);
  const { data } = await verified.json();
  assert.deepEqual(Object.keys(data).sort(), ['branch_name', 'full_name', 'id', 'role']);
});

test('proxy tidak mengikuti atau meneruskan pengalihan dari backend', async (t) => {
  const requests = [];
  const backend = createServer((req, res) => {
    requests.push(req.url);
    res.writeHead(307, { Location: '/v1/auth/me' });
    res.end();
  });
  t.after(() => new Promise(resolve => backend.close(resolve)));
  const proxy = createPwaServer({ apiUrl: await listen(backend), origin });
  t.after(() => new Promise(resolve => proxy.close(resolve)));
  const address = await listen(proxy);
  const response = await fetch(address + '/api/login', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'petugas-uji', password: 'uji-saja' }),
    redirect: 'manual',
  });
  assert.equal(response.status, 502);
  assert.equal(response.headers.has('location'), false);
  assert.equal((await response.json()).error.code, 'BACKEND_UNAVAILABLE');
  assert.deepEqual(requests, ['/v1/auth/login']);
});

test('demo setoran: subjek PPK selalu tampil, total mengikuti penjemputan, teks BA dan antrean keuangan tersedia', async (t) => {
  const setoranFixture = createFixture();
  const apiUrl = await listen(setoranFixture.server);
  const proxy = createPwaServer({ apiUrl, origin });
  t.after(() => Promise.all([proxy, setoranFixture.server].map(service => new Promise(resolve => service.close(resolve)))));
  const base = await listen(proxy);
  const request = (route, options = {}) => fetch(base + '/api/' + route, options);
  const login = async identifier => {
    const response = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password: 'uji-saja' }),
    });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    return { Cookie: cookieHeader(response), 'X-PWA-Account': data.id };
  };
  const field = await login('petugas-uji');
  const office = await login('keuangan-uji');

  const initial = await (await request('submissions', { headers: field })).json();
  assert.equal(initial.data.status, 'DRAFT');
  assert.equal(initial.data.total_amount, 0);
  assert.equal(initial.data.collection_count, 0);
  assert.deepEqual((await (await request('submissions/signed-history', { headers: field })).json()).data, []);

  const batch = await fetch(base + '/api/collections/batch', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...field },
    body: JSON.stringify({ collections: [{
      assignment_id: setoranFixture.task.id, can_id: setoranFixture.task.can_id,
      offline_id: 'setoran-1', result_outcome: 'BERISI', nominal: 12000,
    }] }),
  });
  assert.equal(batch.status, 200);
  const filled = await (await request('submissions', { headers: field })).json();
  assert.equal(filled.data.total_amount, 12000);
  assert.equal(filled.data.collection_count, 1);
  assert.equal(filled.data.bisyaroh_amount, 2000);
  assert.equal(filled.data.net_amount, 10000);
  const historyItems = await (await request('history?page=1&limit=30', { headers: field })).json();
  assert.equal(historyItems.data.items.length, 1);
  assert.equal(typeof historyItems.data.items[0].collected_at, 'string');

  const id = filled.data.id;
  const ba = await (await request('submissions/' + id + '/berita-acara', { headers: field })).json();
  assert.equal(ba.data.title, 'BERITA ACARA SERAH TERIMA (BAST)');
  assert.equal(ba.data.draft_warning, 'Draf');
  assert.equal(ba.data.table.length, 4);
  assert.ok(ba.data.statements.length > 0);

  const png = signatureFixture.syntheticSignature().toString('base64');
  const sign = await fetch(base + '/api/submissions/' + id + '/sign', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...field },
    body: JSON.stringify({ signature_png: png, consent: true, expected_version: 1 }),
  });
  assert.equal(sign.status, 200);
  assert.equal((await sign.json()).data.status, 'PPK_SIGNED');

  const inbox = await (await request('keuangan/inbox?year=2026&month=12', { headers: office })).json();
  assert.equal(inbox.data.period, '2026-12');
  assert.equal(inbox.data.items.length, 1);
  assert.deepEqual(
    [inbox.data.items[0].submission_id, inbox.data.items[0].officer_name, inbox.data.items[0].total, inbox.data.items[0].needs_force],
    [id, 'Petugas Uji', 12000, false],
  );

  const countersign = await fetch(base + '/api/submissions/' + id + '/countersign', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...office },
    body: JSON.stringify({ signature_png: png, consent: true, expected_version: 1 }),
  });
  assert.equal(countersign.status, 200);
  assert.equal((await countersign.json()).data.status, 'FINAL');

  const history = await (await request('submissions/signed-history', { headers: field })).json();
  assert.equal(history.data.length, 1);
  assert.equal(history.data[0].period, '2026-12');
  const archives = await (await request('keuangan/history?year=2026&month=12', { headers: office })).json();
  assert.equal(archives.data.items.length, 1);
  assert.equal(archives.data.items[0].id, id);
});
