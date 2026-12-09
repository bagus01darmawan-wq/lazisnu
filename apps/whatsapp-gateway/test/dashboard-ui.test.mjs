import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { dashboardJs } from '../dist/dashboard-ui.js';

// A small browser-event harness: browsers clear event.currentTarget as soon as
// dispatch returns, before any awaited fetch resolves. HTTP is stubbed here;
// endpoint and real loopback tests are in dashboard.test.mjs.
class Element {
  constructor() { this.listeners = {}; this.children = []; this.hidden = false; this.textContent = ''; this.fields = {}; this.resets = 0; }
  addEventListener(type, handler) { this.listeners[type] = handler; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
  reset() { this.resets += 1; }
}
class FakeFormData {
  constructor(form) { if (!form) throw new Error('Missing form'); this.fields = { ...form.fields }; }
  get(name) { return this.fields[name] ?? null; }
}
class Option { constructor(text, value) { this.text = text; this.value = value; } }
const ok = (data) => ({ ok: true, async json() { return data; } });
const denied = () => ({ ok: false, async json() { return { error: 'session_expired' }; } });

test('formulir tetap menyelesaikan aksi setelah currentTarget dikosongkan browser', async () => {
  const elements = new Map();
  const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); }, createElement() { return new Element(); } };
  let loggedIn = false;
  const calls = [];
  async function fetch(url, options = {}) {
    calls.push({ url, method: options.method ?? 'GET' });
    await Promise.resolve();
    if (url === '/api/login') { loggedIn = true; return ok({ ok: true }); }
    if (url === '/api/me') return loggedIn ? ok({ username: 'admin.demo', role: 'admin', mustChange: false, csrf: 'dummy' }) : denied();
    if (url === '/api/branches') return ok({ branches: [] });
    if (url === '/api/accounts' && options.method !== 'POST') return ok({ accounts: [] });
    return ok({ ok: true });
  }
  runInNewContext(dashboardJs, { document, FormData: FakeFormData, Option, fetch, confirm: () => true, console });
  await new Promise((resolve) => setImmediate(resolve));
  async function submit(id, fields) {
    const form = document.getElementById(id); form.fields = fields;
    const event = { currentTarget: form, preventDefault() {} };
    const completion = form.listeners.submit(event);
    event.currentTarget = null;
    await completion;
    return form;
  }
  const login = await submit('login-form', { username: 'admin.demo', password: 'dummy' });
  assert.equal(login.resets, 2); // initial logged-out render and successful login
  assert.equal(document.getElementById('app').hidden, false);
  assert.equal(document.getElementById('notice').textContent, '');
  const create = await submit('account-form', { username: 'user.demo', password: 'dummy', role: 'admin', branchId: '' });
  assert.equal(create.resets, 1); assert.equal(document.getElementById('notice').textContent, 'Akun dibuat.');
  const reset = await submit('reset-form', { id: 'dummy-id', password: 'dummy' });
  assert.equal(reset.resets, 1); assert.equal(document.getElementById('notice').textContent, 'Kata sandi direset.');
  const password = await submit('password-form', { current: 'dummy-old', next: 'dummy-new' });
  assert.equal(password.resets, 1); assert.equal(document.getElementById('notice').textContent, 'Kata sandi diganti. Silakan masuk kembali.');
  assert.ok(calls.some((call) => call.url === '/api/login'));
});

test('dashboard menampilkan hasil belum pasti dan tidak mengulang pesan otomatis', async () => {
  const elements = new Map();
  const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); }, createElement() { return new Element(); } };
  const branch = { id: '90000000-0000-4000-8000-000000000001', name: 'Ranting Uji A', code: 'UJI-A' }; let sends = 0;
  async function fetch(url, options = {}) {
    if (url === '/api/me') return ok({ username: 'admin.demo', role: 'admin', mustChange: false, csrf: 'dummy' });
    if (url === '/api/branches') return ok({ branches: [branch] });
    if (url === '/api/accounts') return ok({ accounts: [] });
    if (url === '/api/branches/' + branch.id) return ok({ revision: 1, primary: { status: 'connected', masked_number: '••••0001' }, backup: null, owned: [] });
    if (url === '/api/branches/' + branch.id + '/pair') return ok({ pairings: [] });
    if (url === '/api/branches/' + branch.id + '/messages' && options.method === 'POST') { sends++; return ok({ result: 'unknown' }); }
    return ok({ ok: true });
  }
  runInNewContext(dashboardJs, { document, FormData: FakeFormData, Option, fetch, confirm: () => true, console, setTimeout: () => 0, clearTimeout: () => {} });
  await new Promise((resolve) => setImmediate(resolve));
  await document.getElementById('branches').children[0].children[1].listeners.click();
  const area = document.getElementById('branch-details');
  const form = area.children.find((item) => item.children.some((child) => child.textContent === 'Kirim pesan uji') && item.listeners.submit);
  const phone = form.children.find((item) => item.children?.some((child) => child.name === 'phone')).children[0]; phone.value = '628123456789';
  const message = form.children.find((item) => item.textContent === 'Pesan').children[0]; message.value = 'uji';
  await form.listeners.submit({ preventDefault() {} });
  assert.ok(form.children.some((item) => item.textContent.includes('Hasil pengiriman belum diketahui')));
  assert.equal(sends, 1);
});

test('dashboard memperbarui otomatis setelah penautan disimpan tanpa tombol tambahan', async () => {
  const elements = new Map(); const timers = [];
  const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); }, createElement() { return new Element(); } };
  const branch = { id: '90000000-0000-4000-8000-000000000001', name: 'Ranting Uji A', code: 'UJI-A' };
  const id = '10000000-0000-4000-8000-000000000001'; let mapped = false;
  async function fetch(url, options = {}) {
    if (url === '/api/me') return ok({ username: 'admin.demo', role: 'admin', mustChange: false, csrf: 'dummy' });
    if (url === '/api/branches') return ok({ branches: [branch] });
    if (url === '/api/accounts') return ok({ accounts: [] });
    if (url === '/api/branches/' + branch.id) return ok({ revision: mapped ? 1 : 0, primary: null, backup: mapped ? { status: 'connected', masked_number: '••••6789' } : null, owned: [] });
    if (url === '/api/branches/' + branch.id + '/jobs') return ok({ jobs: [], revision: mapped ? 1 : 0, primary: null, backup: mapped ? { status: 'connected', masked_number: '••••6789' } : null });
    if (url === '/api/branches/' + branch.id + '/pair' && options.method === 'POST') return ok({ session_id: id, code: 'ABCD1234' });
    if (url === '/api/branches/' + branch.id + '/pair') return ok({ pairings: mapped ? [] : [{ session_id: id, slot: 'backup', status: 'pairing', linked: false }] });
    return ok({ ok: true });
  }
  runInNewContext(dashboardJs, { document, FormData: FakeFormData, Option, fetch, confirm: () => true, console, setTimeout: (fn, delay) => { timers.push({ fn, delay: delay ?? 0 }); return timers.length; }, clearTimeout: () => {} });
  const runNextTimer = async () => { timers.sort((a, b) => a.delay - b.delay); await timers.shift().fn(); };
  await new Promise((resolve) => setImmediate(resolve));
  const branchRow = document.getElementById('branches').children[0];
  await branchRow.children[1].listeners.click();
  const area = document.getElementById('branch-details');
  const form = area.children.find((item) => item.listeners.submit);
  const input = form.children.find((item) => item.children?.some((child) => child.name === 'phone')).children[0]; input.value = '628123456789';
  const select = form.children.find((item) => item.children?.some((child) => child.children?.some((option) => option.value === 'backup'))).children[0]; select.value = 'backup';
  await form.listeners.submit({ preventDefault() {} });
  assert.ok(form.children.some((item) => item.textContent.includes('ABCD1234')));
  await runNextTimer();
  assert.ok(form.children.some((item) => item.textContent.includes('ABCD1234')));
  mapped = true; await runNextTimer();
  assert.equal(document.getElementById('notice').textContent, 'Nomor tertaut dan tersimpan pada ranting.');
  assert.ok(area.children.some((item) => item.textContent.includes('••••6789') && item.textContent.includes('Terhubung')));
});

test('formulir QR mengirim method qrcode dan menampilkan gambar QR', async () => {
  const elements = new Map(); const timers = []; const calls = [];
  const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); }, createElement() { return new Element(); } };
  const branch = { id: '90000000-0000-4000-8000-000000000001', name: 'Ranting Uji A', code: 'UJI-A' };
  const id = '10000000-0000-4000-8000-000000000001';
  async function fetch(url, options = {}) {
    calls.push({ url, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/me') return ok({ username: 'admin.demo', role: 'admin', mustChange: false, csrf: 'dummy' });
    if (url === '/api/branches') return ok({ branches: [branch] });
    if (url === '/api/accounts') return ok({ accounts: [] });
    if (url === '/api/branches/' + branch.id + '/jobs') return ok({ jobs: [], revision: 0, primary: null, backup: null });
    if (url === '/api/branches/' + branch.id + '/pair' && options.method === 'POST') return ok({ session_id: id, method: 'qrcode' });
    if (url === '/api/branches/' + branch.id + '/pair') return ok({ pairings: [] });
    if (url === '/api/branches/' + branch.id) return ok({ revision: 0, primary: null, backup: null, owned: [] });
    return ok({ ok: true });
  }
  runInNewContext(dashboardJs, { document, FormData: FakeFormData, Option, fetch, confirm: () => true, console, setTimeout: (fn, delay) => { timers.push({ fn, delay: delay ?? 0 }); return timers.length; }, clearTimeout: () => {} });
  await new Promise((resolve) => setImmediate(resolve));
  await document.getElementById('branches').children[0].children[1].listeners.click();
  const area = document.getElementById('branch-details');
  const form = area.children.find((item) => item.listeners.submit);
  const methodSelect = form.children.find((item) => item.children?.some((child) => child.children?.some((option) => option.value === 'qrcode'))).children[0];
  methodSelect.value = 'qrcode';
  const slotSelect = form.children.find((item) => item.children?.some((child) => child.children?.some((option) => option.value === 'backup'))).children[0];
  slotSelect.value = 'backup';
  await form.listeners.submit({ preventDefault() {} });
  const post = calls.find((call) => call.method === 'POST' && call.url.endsWith('/pair'));
  assert.deepEqual(post.body, { method: 'qrcode', slot: 'backup', revision: 0 });
  assert.ok(form.children.some((item) => typeof item.src === 'string' && item.src.includes('/qrcode')));
  assert.ok(form.children.some((item) => item.textContent.includes('Pindai QR')));
  assert.equal(document.getElementById('notice').textContent, 'Kode QR penautan siap.');
});
