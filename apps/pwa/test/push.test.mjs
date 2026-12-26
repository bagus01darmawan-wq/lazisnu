import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import {
  disablePush,
  enablePush,
  notificationDestination,
  notificationLaunchFromUrl,
  notificationPayloadFrom,
  pushSupport,
  readPushDeviceState,
  releasePushSubscription,
  subscriptionPayload,
  syncPushSubscription,
  urlBase64ToUint8Array,
} from '../src/push.ts';

const VAPID_PUBLIC_KEY = 'BA2sE12dFYcwKKEbYV09FLw_t6Dc92o1i-Lsw7PeHQLd9Eov0yEz8b-4JadKW_T6EsMs9PHclH0Y4hw5mWXzdME';
const readyEnvironment = {
  userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36',
  maxTouchPoints: 5,
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
};
const subscriptionJson = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/fixture-browser',
  keys: { p256dh: 'p256dh-fixture', auth: 'auth-fixture' },
};

function fakeSubscription(overrides = {}) {
  const state = { unsubscribed: 0 };
  return {
    state,
    subscription: {
      endpoint: subscriptionJson.endpoint,
      toJSON: () => subscriptionJson,
      unsubscribe: async () => { state.unsubscribed += 1; return true; },
      ...overrides,
    },
  };
}

function fakeDeps({ current = null, subscribe = null, ...overrides } = {}) {
  const calls = [];
  const deps = {
    environment: readyEnvironment,
    getRegistration: async () => ({
      pushManager: {
        getSubscription: async () => current,
        subscribe: async options => {
          calls.push(['subscribe', options]);
          return subscribe ?? current;
        },
      },
    }),
    getPermission: () => 'default',
    requestPermission: async () => 'granted',
    saveSubscription: async (account, payload) => { calls.push(['save', account, payload]); },
    deleteSubscription: async (account, endpoint) => { calls.push(['delete', account, endpoint]); },
    ...overrides,
  };
  return { calls, deps };
}

test('deteksi dukungan browser dan kewajiban Layar Utama iPhone', () => {
  const iphone = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    maxTouchPoints: 5,
    hasServiceWorker: true,
    hasPushManager: true,
    hasNotification: true,
  };
  assert.equal(pushSupport(iphone), 'ios-install-required');
  assert.equal(pushSupport({ ...iphone, standalone: true }), 'ready');
  assert.equal(pushSupport({ ...iphone, displayModeStandalone: true }), 'ready');
  assert.equal(pushSupport({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
    maxTouchPoints: 5,
    hasServiceWorker: true, hasPushManager: true, hasNotification: true,
  }), 'ios-install-required');
  assert.equal(pushSupport(readyEnvironment), 'ready');
  assert.equal(pushSupport({ ...readyEnvironment, hasPushManager: false }), 'unsupported');
  assert.equal(pushSupport({ ...readyEnvironment, hasNotification: false }), 'unsupported');
  assert.equal(pushSupport({ ...readyEnvironment, hasServiceWorker: false }), 'unsupported');
});

test('kunci publik VAPID diubah menjadi 65 byte untuk applicationServerKey', () => {
  const bytes = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4);
});

test('payload langganan hanya diterima bila endpoint HTTPS dan kunci lengkap', () => {
  const { subscription } = fakeSubscription();
  assert.deepEqual(subscriptionPayload(subscription), subscriptionJson);
  assert.equal(subscriptionPayload({ ...subscription, toJSON: () => ({ ...subscriptionJson, endpoint: 'http://tidak-aman.test/x' }) }), null);
  assert.equal(subscriptionPayload({ ...subscription, toJSON: () => ({ endpoint: subscriptionJson.endpoint, keys: {} }) }), null);
  assert.equal(subscriptionPayload({ ...subscription, toJSON: () => { throw new Error('rusak'); } }), null);
});

test('tujuan klik notifikasi mengikuti jenis, peran, dan akun aktif', () => {
  const payload = (template, recipient = 'u1') => ({ template, recipient_user_id: recipient });
  assert.equal(notificationDestination(payload('BA_SIAP'), 'PETUGAS', 'u1'), 'setoran');
  assert.equal(notificationDestination(payload('PPK_FINAL'), 'ADMIN_RANTING', 'u1'), 'rekap');
  assert.equal(notificationDestination(payload('BA_SIAP'), 'STAF_KEUANGAN', 'u1'), 'laporan');
  assert.equal(notificationDestination(payload('APPROVE_DIMINTA'), 'STAF_PENGUMPULAN', 'u1'), 'persetujuan');
  assert.equal(notificationDestination(payload('APPROVE_ESKALASI'), 'STAF_KEUANGAN', 'u1'), 'persetujuan');
  assert.equal(notificationDestination(payload('TUGAS_DIGENERATE'), 'STAF_PENGUMPULAN', 'u1'), 'persetujuan');
  assert.equal(notificationDestination(payload('PENGINGAT_H3'), 'PETUGAS', 'u1'), 'setoran');
  assert.equal(notificationDestination(payload('MENDEKATI_KUNCI'), 'PETUGAS', 'u1'), 'setoran');
  assert.equal(notificationDestination(payload('REOPEN'), 'PETUGAS', 'u1'), 'setoran');
  assert.equal(notificationDestination(payload('REOPEN'), 'ADMIN_RANTING', 'u1'), 'rekap');
  assert.equal(notificationDestination(payload('SELISIH_BESAR'), 'ADMIN_KECAMATAN', 'u1'), 'rekap');
  // Akun aktif berbeda atau recipient tidak ada: jangan arahkan ke halaman notifikasi.
  assert.equal(notificationDestination(payload('BA_SIAP'), 'PETUGAS', 'u2'), null);
  assert.equal(notificationDestination({ template: 'BA_SIAP' }, 'PETUGAS', 'u1'), null);
  assert.equal(notificationDestination(null, 'PETUGAS', 'u1'), null);
});

test('payload notifikasi dari pesan service worker atau URL peluncuran dibersihkan', () => {
  assert.deepEqual(notificationPayloadFrom({
    type: 'NOTIFICATION_OPEN', template: 'APPROVE_DIMINTA', entity: 'd1', recipient_user_id: 's1',
  }), { template: 'APPROVE_DIMINTA', entity: 'd1', recipient_user_id: 's1' });
  assert.deepEqual(notificationPayloadFrom({
    data: { template: 'BA_SIAP', recipient_user_id: 'f1' },
  }), { template: 'BA_SIAP', recipient_user_id: 'f1' });
  assert.equal(notificationPayloadFrom({ template: 'TIDAK_ADA' }), null);
  assert.equal(notificationPayloadFrom(null), null);

  const launch = notificationLaunchFromUrl(
    'https://pwa.test/?notif_template=BA_SIAP&notif_recipient=f1&notif_entity=e1#setoran',
  );
  assert.deepEqual(launch, {
    payload: { template: 'BA_SIAP', entity: 'e1', recipient_user_id: 'f1' },
    cleanUrl: '/#setoran',
  });
  const invalid = notificationLaunchFromUrl('https://pwa.test/?notif_template=ASAL#profil');
  assert.deepEqual(invalid, { payload: null, cleanUrl: '/#profil' });
  assert.deepEqual(notificationLaunchFromUrl('https://pwa.test/#profil'), { payload: null, cleanUrl: null });
});

test('aktifkan notifikasi meminta izin, berlangganan, lalu menyimpan ke server', async () => {
  const { subscription, state } = fakeSubscription();
  const { calls, deps } = fakeDeps({ subscribe: subscription });
  const result = await enablePush('u1', { enabled: true, public_key: VAPID_PUBLIC_KEY }, deps);
  assert.deepEqual(result, { status: 'subscribed' });
  const subscribed = calls.find(([name]) => name === 'subscribe');
  assert.equal(subscribed[1].userVisibleOnly, true);
  assert.equal(subscribed[1].applicationServerKey.length, 65);
  assert.deepEqual(calls.find(([name]) => name === 'save'), ['save', 'u1', subscriptionJson]);
  assert.equal(state.unsubscribed, 0);
});

test('aktifkan notifikasi menolak server nonaktif, izin ditolak, dan iOS tab biasa', async () => {
  const { subscription } = fakeSubscription();
  const disabled = fakeDeps({ subscribe: subscription });
  assert.deepEqual(await enablePush('u1', { enabled: false, public_key: null }, disabled.deps), { status: 'server-disabled' });
  assert.equal(disabled.calls.length, 0);

  const denied = fakeDeps({ subscribe: subscription, getPermission: () => 'denied' });
  assert.deepEqual(await enablePush('u1', { enabled: true, public_key: VAPID_PUBLIC_KEY }, denied.deps), { status: 'denied' });

  const refused = fakeDeps({ subscribe: subscription, requestPermission: async () => 'denied' });
  assert.deepEqual(await enablePush('u1', { enabled: true, public_key: VAPID_PUBLIC_KEY }, refused.deps), { status: 'denied' });
  assert.equal(refused.calls.length, 0);

  const ios = fakeDeps({
    subscribe: subscription,
    environment: { ...readyEnvironment, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)', maxTouchPoints: 5 },
  });
  assert.deepEqual(await enablePush('u1', { enabled: true, public_key: VAPID_PUBLIC_KEY }, ios.deps), { status: 'ios-install-required' });
  assert.equal(ios.calls.length, 0);
});

test('gagal menyimpan ke server membatalkan langganan browser', async () => {
  const { subscription, state } = fakeSubscription();
  const { deps } = fakeDeps({
    subscribe: subscription,
    saveSubscription: async () => { throw new Error('server menolak'); },
  });
  await assert.rejects(enablePush('u1', { enabled: true, public_key: VAPID_PUBLIC_KEY }, deps), /server menolak/);
  assert.equal(state.unsubscribed, 1);
});

test('matikan notifikasi menghapus langganan server lalu unsubscribe browser', async () => {
  const { subscription, state } = fakeSubscription();
  const { calls, deps } = fakeDeps({ current: subscription });
  const result = await disablePush('u1', deps);
  assert.deepEqual(result, { removed: true, serverSynced: true });
  assert.deepEqual(calls, [['delete', 'u1', subscriptionJson.endpoint]]);
  assert.equal(state.unsubscribed, 1);

  const failed = fakeSubscription();
  const offline = fakeDeps({
    current: failed.subscription,
    deleteSubscription: async () => { throw new Error('offline'); },
  });
  assert.deepEqual(await disablePush('u1', offline.deps), { removed: true, serverSynced: false });
  assert.equal(failed.state.unsubscribed, 1);

  const none = fakeDeps();
  assert.deepEqual(await disablePush('u1', none.deps), { removed: false, serverSynced: true });
});

test('pelepasan saat logout menghapus dari server sebelum unsubscribe dan tidak pernah melempar', async () => {
  const order = [];
  const { subscription } = fakeSubscription({
    unsubscribe: async () => { order.push('unsubscribe'); return true; },
  });
  const { deps } = fakeDeps({
    current: subscription,
    deleteSubscription: async (account, endpoint) => { order.push(['delete', account, endpoint]); },
  });
  await releasePushSubscription('u1', deps);
  assert.deepEqual(order, [['delete', 'u1', subscriptionJson.endpoint], 'unsubscribe']);

  const orderFailed = [];
  const broken = fakeSubscription({
    unsubscribe: async () => { orderFailed.push('unsubscribe'); return true; },
  });
  const offline = fakeDeps({
    current: broken.subscription,
    deleteSubscription: async () => { throw new Error('offline'); },
  });
  await releasePushSubscription('u1', offline.deps);
  assert.deepEqual(orderFailed, ['unsubscribe']);
});

test('sinkronisasi akun berganti hanya mengikat ulang bila izin dan langganan sudah ada', async () => {
  const { subscription } = fakeSubscription();
  const granted = fakeDeps({ current: subscription, getPermission: () => 'granted' });
  await syncPushSubscription('u2', granted.deps);
  assert.deepEqual(granted.calls, [['save', 'u2', subscriptionJson]]);

  const noPermission = fakeDeps({ current: subscription, getPermission: () => 'default' });
  await syncPushSubscription('u2', noPermission.deps);
  assert.equal(noPermission.calls.length, 0);

  const noSubscription = fakeDeps({ getPermission: () => 'granted' });
  await syncPushSubscription('u2', noSubscription.deps);
  assert.equal(noSubscription.calls.length, 0);
});

test('status perangkat membedakan unsupported, belum berlangganan, dan aktif', async () => {
  const { subscription } = fakeSubscription();
  const active = fakeDeps({ current: subscription, getPermission: () => 'granted' });
  assert.deepEqual(await readPushDeviceState(active.deps), {
    support: 'ready', permission: 'granted', subscribed: true,
  });
  const prompt = fakeDeps({ getPermission: () => 'default' });
  assert.deepEqual(await readPushDeviceState(prompt.deps), {
    support: 'ready', permission: 'default', subscribed: false,
  });
  const unsupported = fakeDeps({ environment: { ...readyEnvironment, hasPushManager: false } });
  assert.deepEqual(await readPushDeviceState(unsupported.deps), {
    support: 'unsupported', permission: 'default', subscribed: false,
  });
});
