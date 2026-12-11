import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createPwaServer } from '../server.mjs';
import { createFixture, listen } from './fixture.mjs';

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
  const details = await fetch(host + '/api/assignments/' + fixture.task.id + '/can-details', { headers });
  assert.equal(details.status, 200);
  assert.equal(details.headers.get('cache-control'), 'no-store');
  assert.equal((await details.json()).data.owner_address, fixture.task.owner_address);
  const calendar = await fetch(host + '/api/period-info?year=2026&month=12', { headers });
  assert.equal((await calendar.json()).data.period_status, 'TOLERANCE');
  assert.equal(fixture.requests.at(-1).url, '/v1/mobile/period-info?year=2026&month=12');
  const wrong = await fetch(host + '/api/tasks', { headers: { ...headers, 'X-PWA-Account': 'different' } });
  assert.equal(wrong.status, 403);

  const item = { assignment_id: fixture.task.id, can_id: fixture.task.can_id, offline_id: 'uji-1', nominal: 0 };
  const first = await post('collections/batch', { collections: [item] }, headers);
  const firstResult = (await first.json()).data.results[0];
  assert.equal(firstResult.status, 'COMPLETED');
  const contactRoute = 'collections/' + firstResult.server_id + '/owner-whatsapp';
  const contact = await fetch(host + '/api/' + contactRoute, { headers });
  assert.equal(contact.headers.get('cache-control'), 'no-store');
  assert.equal((await contact.json()).data.owner_whatsapp, fixture.task.owner_whatsapp);
  const updated = await post(contactRoute, { owner_whatsapp: '6285500000001', expected_owner_whatsapp: fixture.task.owner_whatsapp }, headers);
  assert.equal((await updated.json()).data.owner_whatsapp, '6285500000001');
  assert.equal((await post(contactRoute, { owner_whatsapp: '6285500000009', expected_owner_whatsapp: fixture.task.owner_whatsapp }, headers)).status, 409);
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
  assert.equal(fixture.requests.length, count);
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
