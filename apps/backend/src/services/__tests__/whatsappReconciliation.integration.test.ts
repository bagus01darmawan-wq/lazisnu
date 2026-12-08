import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db, closeDbConnection } from '../../config/database';
import * as schema from '../../database/schema';
import { reconcileMissingWhatsappNotifications } from '../whatsappReconciliation';

/**
 * RULE immutable koleksi (migration 0004) memblokir DELETE/UPDATE pada
 * collections — sama seperti collectionSubmission.integration.test.
 */
async function withImmutableRulesDisabled(fn: () => Promise<void>) {
  await db.execute(sql`DROP RULE IF EXISTS disable_delete_koleksi ON collections`);
  await db.execute(sql`DROP RULE IF EXISTS disable_update_nominal_koleksi ON collections`);
  try {
    await fn();
  } finally {
    await db.execute(sql`CREATE OR REPLACE RULE disable_delete_koleksi AS ON DELETE TO collections DO INSTEAD NOTHING`);
    await db.execute(sql`CREATE OR REPLACE RULE disable_update_nominal_koleksi AS ON UPDATE TO collections WHERE NEW.nominal <> OLD.nominal DO INSTEAD NOTHING`);
  }
}

describe('whatsappReconciliation integration (GW-04/GW-05/GW-06)', () => {
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  let districtId: string;
  let branchId: string;
  let canId: string;
  let userId: string;
  let officerId: string;
  let assignmentId: string;
  let collectionId: string;

  beforeAll(async () => {
    [districtId] = await db.insert(schema.districts).values({
      name: 'District Rekonsiliasi Test',
      code: `RW${tag}`,
      regionCode: 'DT',
    }).returning({ id: schema.districts.id }).then(r => r.map(x => x.id));

    [branchId] = await db.insert(schema.branches).values({
      districtId,
      name: 'Branch Rekonsiliasi Test',
      code: `RB${tag}`,
    }).returning({ id: schema.branches.id }).then(r => r.map(x => x.id));

    [canId] = await db.insert(schema.cans).values({
      branchId,
      ownerName: 'Nama Terkini',
      ownerWhatsapp: '089999999999',
      qrCode: `RW-${tag}`,
    }).returning({ id: schema.cans.id }).then(r => r.map(x => x.id));

    [userId] = await db.insert(schema.users).values({
      email: `rw${tag}@example.invalid`,
      passwordHash: 'hash',
      fullName: 'Officer Rekonsiliasi Test',
      role: 'PETUGAS',
      branchId,
      phone: `08${tag}`,
    }).returning({ id: schema.users.id }).then(r => r.map(x => x.id));

    [officerId] = await db.insert(schema.officers).values({
      userId,
      districtId,
      branchId,
      employeeCode: `RW${tag}`,
      fullName: 'Officer Rekonsiliasi Test',
      phone: `08${tag}`,
    }).returning({ id: schema.officers.id }).then(r => r.map(x => x.id));

    const now = new Date();
    [assignmentId] = await db.insert(schema.assignments).values({
      officerId,
      canId,
      periodYear: now.getFullYear(),
      periodMonth: now.getMonth() + 1,
      status: 'ACTIVE',
    }).returning({ id: schema.assignments.id }).then(r => r.map(x => x.id));

    [collectionId] = await db.insert(schema.collections).values({
      assignmentId,
      canId,
      officerId,
      nominal: 50000n,
      collectedAt: new Date(now.getTime() - 60 * 60 * 1000),
      submittedAt: now,
      syncedAt: now,
      syncStatus: 'COMPLETED',
      serverTimestamp: now,
      submitSequence: 1,
      recipientPhoneSnapshot: '081111111111',
      recipientNameSnapshot: 'Nama Beku',
    }).returning({ id: schema.collections.id }).then(r => r.map(x => x.id));
  });

  afterAll(async () => {
    await withImmutableRulesDisabled(async () => {
      await db.delete(schema.collections).where(eq(schema.collections.id, collectionId));
      await db.delete(schema.assignments).where(eq(schema.assignments.id, assignmentId));
      await db.delete(schema.officers).where(eq(schema.officers.id, officerId));
      await db.delete(schema.users).where(eq(schema.users.id, userId));
      await db.delete(schema.canStateHistory).where(eq(schema.canStateHistory.canId, canId));
      await db.delete(schema.cans).where(eq(schema.cans.id, canId));
      await db.delete(schema.branches).where(eq(schema.branches.id, branchId));
      await db.delete(schema.districts).where(eq(schema.districts.id, districtId));
    });
    await closeDbConnection();
  });

  it('query pemindai berjalan di database sungguhan dan memakai snapshot penerima', async () => {
    const sender = jest.fn(async () => ({ id: 'job-uji' })) as any;

    const result = await reconcileMissingWhatsappNotifications({
      now: new Date(),
      sendNotification: sender,
    });

    expect(result.enqueued).toBeGreaterThanOrEqual(1);
    expect(sender.mock.calls.some((call: unknown[]) => {
      const options = call[4] as { collectionId?: string } | undefined;
      return call[0] === '081111111111' && call[1] === 'Nama Beku' && options?.collectionId === collectionId;
    })).toBe(true);
  });
});
