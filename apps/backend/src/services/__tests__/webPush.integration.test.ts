/**
 * Batch 12 — langganan Web Push + dispatcher (DB nyata; web-push & FCM mock).
 */
import { randomBytes } from 'node:crypto';
import { db, closeDbConnection } from '../../config/database';
import * as schema from '../../database/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { sendFCMToDevice } from '../fcm';
import { sendWebPushToSubscription } from '../webPush';
import { dispatchNotif } from '../notifications';
import {
  deleteWebPushSubscriptionByEndpoint,
  listWebPushSubscriptionsByUsers,
  removeWebPushSubscription,
  saveWebPushSubscription,
} from '../webPushSubscriptions';

jest.mock('../fcm', () => ({
  sendFCMToDevice: jest.fn(async () => ({ success: true, messageId: 'mock-fcm' })),
}));
jest.mock('../webPush', () => {
  const actual = jest.requireActual('../webPush');
  return {
    ...actual,
    getWebPushConfig: jest.fn(() => ({ enabled: true, public_key: 'fixture-public-key' })),
    sendWebPushToSubscription: jest.fn(async () => ({ success: true })),
  };
});

const mockedFcm = sendFCMToDevice as jest.Mock;
const mockedWebPush = sendWebPushToSubscription as jest.Mock;

const T12_EMAILS = ['sp-t12@test.com', 'keu-t12@test.com'];
const T12_PHONES = ['084000001201', '084000001202'];
const T12_BRANCH_CODES = ['BT12-R1'];
const T12_DISTRICTS = ['DT12'];

const keys = () => ({
  p256dh: randomBytes(65).toString('base64url'),
  auth: randomBytes(16).toString('base64url'),
});
const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;

async function cleanupFixtures() {
  const users = await db.select({ id: schema.users.id }).from(schema.users)
    .where(inArray(schema.users.email, T12_EMAILS));
  const userIds = users.map((u) => u.id);
  if (userIds.length > 0) {
    await db.delete(schema.activityLogs).where(inArray(schema.activityLogs.userId, userIds));
    await db.delete(schema.notifications).where(inArray(schema.notifications.recipientPhone, T12_PHONES));
  }
  const branches = await db.select({ id: schema.branches.id }).from(schema.branches)
    .where(inArray(schema.branches.code, T12_BRANCH_CODES));
  const branchIds = branches.map((b) => b.id);
  await db.delete(schema.users).where(inArray(schema.users.email, T12_EMAILS));
  if (branchIds.length > 0) await db.delete(schema.branches).where(inArray(schema.branches.id, branchIds));
  await db.delete(schema.districts).where(inArray(schema.districts.code, T12_DISTRICTS));
}

describe('Batch 12 Web Push (DB, web-push mock)', () => {
  let userA: string;
  let userB: string;
  let districtId: string;
  let branchId: string;

  beforeAll(async () => {
    await cleanupFixtures();
    const [district] = await db.insert(schema.districts)
      .values({ name: 'District T12', code: 'DT12', regionCode: 'D12' }).returning();
    districtId = district.id;
    const [branch] = await db.insert(schema.branches)
      .values({ districtId, name: 'Ranting T12', code: 'BT12-R1' }).returning();
    branchId = branch.id;
    const [a] = await db.insert(schema.users).values({
      email: T12_EMAILS[0]!, passwordHash: 'hash', fullName: 'Staf T12', phone: T12_PHONES[0]!,
      role: 'STAF_PENGUMPULAN', branchId, districtId, fcmToken: 'fcm-t12-a',
    }).returning();
    const [b] = await db.insert(schema.users).values({
      email: T12_EMAILS[1]!, passwordHash: 'hash', fullName: 'Keuangan T12', phone: T12_PHONES[1]!,
      role: 'STAF_KEUANGAN', branchId, districtId,
    }).returning();
    userA = a.id;
    userB = b.id;
  });

  afterAll(async () => {
    await cleanupFixtures();
    await closeDbConnection();
  });

  test('validasi endpoint/kunci dan pengguna aktif sebelum menyimpan', async () => {
    const valid = { endpoint: endpoint('invalid-check'), keys: keys() };
    await expect(saveWebPushSubscription(userA, { ...valid, endpoint: 'http://fcm.googleapis.com/x' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(saveWebPushSubscription(userA, { ...valid, endpoint: 'https://127.0.0.1/x' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(saveWebPushSubscription(userA, { ...valid, keys: { ...valid.keys, auth: 'pendek' } }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(saveWebPushSubscription('00000000-0000-4000-8000-000000000000', valid))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(removeWebPushSubscription(userA, 'https://localhost/x'))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  test('simpan, perbarui, handoff antar-akun atomik, audit, dan hapus hanya milik sendiri', async () => {
    const shared = endpoint('shared-browser');
    const firstKeys = keys();
    await expect(saveWebPushSubscription(userA, { endpoint: shared, keys: firstKeys }, '  Safari iPhone  '))
      .resolves.toEqual({ saved: true });
    const saved = await db.query.webPushSubscriptions.findFirst({
      where: eq(schema.webPushSubscriptions.endpoint, shared),
    });
    expect(saved).toMatchObject({ userId: userA, p256dh: firstKeys.p256dh, auth: firstKeys.auth, userAgent: 'Safari iPhone' });
    const audit = await db.query.activityLogs.findFirst({
      where: and(eq(schema.activityLogs.actionType, 'WEB_PUSH_SUBSCRIBED'), eq(schema.activityLogs.userId, userA)),
    });
    expect(audit).toBeDefined();

    // Simpan ulang endpoint yang sama oleh akun lain = pindah kepemilikan, tetap satu baris.
    const nextKeys = keys();
    await saveWebPushSubscription(userB, { endpoint: shared, keys: nextKeys });
    const rows = await db.select().from(schema.webPushSubscriptions)
      .where(eq(schema.webPushSubscriptions.endpoint, shared));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: userB, p256dh: nextKeys.p256dh, auth: nextKeys.auth });

    // Akun lama tidak bisa menghapus langganan yang sudah pindah; akun pemilik bisa.
    await expect(removeWebPushSubscription(userA, shared)).resolves.toEqual({ removed: false });
    await expect(removeWebPushSubscription(userB, shared)).resolves.toEqual({ removed: true });
    await expect(deleteWebPushSubscriptionByEndpoint(shared)).resolves.toBe(false);
  });

  test('dispatcher mengirim ke FCM dan semua browser aktif milik penerima, tanpa bocor antar-akun', async () => {
    const a1 = endpoint('user-a-1');
    const a2 = endpoint('user-a-2');
    const b1 = endpoint('user-b-1');
    await saveWebPushSubscription(userA, { endpoint: a1, keys: keys() });
    await saveWebPushSubscription(userA, { endpoint: a2, keys: keys() });
    await saveWebPushSubscription(userB, { endpoint: b1, keys: keys() });

    const grouped = await listWebPushSubscriptionsByUsers([userA, userB]);
    expect(grouped.get(userA)?.map((s) => s.endpoint).sort()).toEqual([a1, a2]);
    expect(grouped.get(userB)?.map((s) => s.endpoint)).toEqual([b1]);

    mockedFcm.mockClear();
    mockedWebPush.mockClear();
    mockedWebPush.mockResolvedValue({ success: true });
    const result = await dispatchNotif({
      template: 'APPROVE_DIMINTA',
      text: { title: 'Minta persetujuan draft', body: 'Draft siap disetujui' },
      recipients: [
        { userId: userA, phone: T12_PHONES[0]!, fcmToken: 'fcm-t12-a', fullName: 'Staf T12' },
        { userId: userB, phone: T12_PHONES[1]!, fcmToken: null, fullName: 'Keuangan T12' },
      ],
      entityId: 'draft-t12',
    });
    expect(result).toEqual({ push_ok: 4, push_fail: 0, wa_queued: 0, skipped: 0 });
    expect(mockedFcm).toHaveBeenCalledTimes(1);
    const sent = mockedWebPush.mock.calls.map(([subscription]) => subscription.endpoint).sort();
    expect(sent).toEqual([a1, a2, b1]);
    const payloadForB = mockedWebPush.mock.calls
      .find(([subscription]) => subscription.endpoint === b1)?.[1];
    expect(payloadForB).toEqual({
      title: 'Pemberitahuan Lazisnu',
      body: 'Buka aplikasi untuk melihat pemberitahuan.',
      data: { template: 'APPROVE_DIMINTA', entity: 'draft-t12', recipient_user_id: userB },
    });
  });

  test('langganan mati (410) dipangkas otomatis; kegagalan tidak melempar', async () => {
    // Isolasi dari langganan yang dibuat tes sebelumnya agar hitungan tepat.
    await db.delete(schema.webPushSubscriptions)
      .where(inArray(schema.webPushSubscriptions.userId, [userA, userB]));
    const dead = endpoint('dead-browser');
    const alive = endpoint('alive-browser');
    await saveWebPushSubscription(userB, { endpoint: dead, keys: keys() });
    await saveWebPushSubscription(userB, { endpoint: alive, keys: keys() });
    mockedWebPush.mockImplementation(async (subscription: { endpoint: string }) => (
      subscription.endpoint === dead
        ? { success: false, gone: true, statusCode: 410 }
        : { success: true }
    ));
    const result = await dispatchNotif({
      template: 'BA_SIAP',
      text: { title: 'BA siap', body: 'BA siap diunduh' },
      recipients: [{ userId: userB, phone: T12_PHONES[1]!, fcmToken: null, fullName: 'Keuangan T12' }],
      entityId: 'ba-t12',
    });
    expect(result).toEqual({ push_ok: 1, push_fail: 1, wa_queued: 0, skipped: 0 });
    const remaining = await db.select({ endpoint: schema.webPushSubscriptions.endpoint })
      .from(schema.webPushSubscriptions)
      .where(eq(schema.webPushSubscriptions.userId, userB));
    expect(remaining.map((row) => row.endpoint)).not.toContain(dead);
    expect(remaining.map((row) => row.endpoint)).toContain(alive);
  });
});
