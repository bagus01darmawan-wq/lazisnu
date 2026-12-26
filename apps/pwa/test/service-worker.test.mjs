import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../src/service-worker.js', import.meta.url), 'utf8');

test('service worker hanya menerima aktivasi dari halaman satu origin', async () => {
  const origin = 'https://pwa.example.test';
  const listeners = new Map();
  let activations = 0;
  runInNewContext(source, {
    self: {
      location: { origin },
      addEventListener: (type, listener) => listeners.set(type, listener),
      skipWaiting: async () => { activations++; },
    },
  });
  const observed = [];
  const deliver = (senderOrigin, clientType, type = 'ACTIVATE_PWA_UPDATE') => listeners.get('message')({
    origin: senderOrigin,
    source: clientType ? { type: clientType } : null,
    data: { type },
    waitUntil: work => observed.push(work),
  });

  deliver('https://other.example.test', 'window');
  deliver(origin, 'worker');
  deliver(origin, null);
  deliver(origin, 'window', 'UNRECOGNIZED');
  assert.equal(activations, 0);
  assert.equal(observed.length, 0);

  deliver(origin, 'window');
  await Promise.all(observed);
  assert.equal(activations, 1);
  assert.equal(observed.length, 1);
});

test('service worker tidak mencegat atau menyimpan API detail, usulan, riwayat dan pengingat', () => {
  const origin = 'https://pwa.example.test';
  const listeners = new Map();
  runInNewContext(source, { URL, FILES: ['/', '/assets/app.js'], self: {
    location: { origin }, addEventListener: (type, listener) => listeners.set(type, listener),
  } });
  for (const route of ['assignments/id/can-details', 'assignments/id/proposal-status', 'history', 'period-info', 'period-context']) {
    listeners.get('fetch')({ request: { method: 'GET', url: origin + '/api/' + route },
      respondWith: () => assert.fail('API tidak boleh dilayani dari cache worker') });
  }
});

function pushWorker({ clients = [], openWindow = async () => null } = {}) {
  const origin = 'https://pwa.example.test';
  const listeners = new Map();
  const shown = [];
  runInNewContext(source, {
    URL,
    FILES: ['/'],
    self: {
      location: { origin },
      addEventListener: (type, listener) => listeners.set(type, listener),
      registration: { showNotification: async (title, options) => { shown.push({ title, options }); } },
      clients: { matchAll: async () => clients, openWindow },
    },
  });
  return { origin, listeners, shown };
}

test('push menampilkan payload dan membuang kolom data yang tidak dikenal', async () => {
  const { listeners, shown } = pushWorker();
  let work;
  listeners.get('push')({
    data: {
      json: () => ({
        title: 'Pemberitahuan Lazisnu',
        body: 'Buka aplikasi untuk melihat pemberitahuan.',
        data: { template: 'BA_SIAP', entity: 'e1', recipient_user_id: 'u1', url: 'https://evil.invalid/' },
      }),
    },
    waitUntil: promise => { work = promise; },
  });
  await work;
  assert.deepEqual(JSON.parse(JSON.stringify(shown)), [{
    title: 'Pemberitahuan Lazisnu',
    options: {
      body: 'Buka aplikasi untuk melihat pemberitahuan.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { template: 'BA_SIAP', entity: 'e1', recipient_user_id: 'u1' },
    },
  }]);
});

test('push dengan data rusak atau kosong jatuh ke teks generik', async () => {
  const { listeners, shown } = pushWorker();
  const deliver = async data => {
    let work;
    listeners.get('push')({ data, waitUntil: promise => { work = promise; } });
    await work;
  };
  await deliver({ json: () => { throw new Error('rusak'); } });
  await deliver(null);
  assert.equal(shown.length, 2);
  for (const item of shown) {
    assert.equal(item.title, 'Pemberitahuan Lazisnu');
    assert.equal(item.options.body, 'Buka aplikasi untuk melihat pemberitahuan.');
    assert.deepEqual(JSON.parse(JSON.stringify(item.options.data)), {});
  }
});

test('notificationclick memfokuskan tab seorigin dan mengirim pesan pembuka halaman', async () => {
  const focused = [];
  const messages = [];
  const opened = [];
  const client = {
    url: 'https://pwa.example.test/#profil',
    focus: async () => { focused.push(true); },
    postMessage: message => { messages.push(message); },
  };
  const { listeners } = pushWorker({
    clients: [client, { url: 'https://evil.invalid/', focus: async () => assert.fail('origin asing tidak difokuskan') }],
    openWindow: async url => { opened.push(url); },
  });
  let closed = false;
  let work;
  listeners.get('notificationclick')({
    notification: {
      close: () => { closed = true; },
      data: { template: 'APPROVE_DIMINTA', entity: 'd1', recipient_user_id: 's1' },
    },
    waitUntil: promise => { work = promise; },
  });
  await work;
  assert.equal(closed, true);
  assert.deepEqual(focused, [true]);
  assert.deepEqual(JSON.parse(JSON.stringify(messages)), [{
    type: 'NOTIFICATION_OPEN', template: 'APPROVE_DIMINTA', entity: 'd1', recipient_user_id: 's1',
  }]);
  assert.equal(opened.length, 0);
});

test('notificationclick tanpa tab membuka halaman target same-origin, bukan URL dari payload', async () => {
  const opened = [];
  const { origin, listeners } = pushWorker({ openWindow: async url => { opened.push(url); } });
  let work;
  listeners.get('notificationclick')({
    notification: {
      close: () => {},
      data: { template: 'BA_SIAP', recipient_user_id: 'f1', url: 'https://evil.invalid/stolen' },
    },
    waitUntil: promise => { work = promise; },
  });
  await work;
  assert.equal(opened.length, 1);
  const target = new URL(opened[0]);
  assert.equal(target.origin, origin);
  assert.equal(target.pathname, '/');
  assert.equal(target.hash, '#setoran');
  assert.equal(target.searchParams.get('notif_template'), 'BA_SIAP');
  assert.equal(target.searchParams.get('notif_recipient'), 'f1');

  opened.length = 0;
  listeners.get('notificationclick')({
    notification: { close: () => {}, data: { template: 'TIDAK_DIKENAL' } },
    waitUntil: promise => { work = promise; },
  });
  await work;
  const fallback = new URL(opened[0]);
  assert.equal(fallback.origin, origin);
  assert.equal(fallback.hash, '#beranda');
  assert.equal(fallback.searchParams.has('notif_template'), false);
});
