/**
 * Satu item batch yang tidak valid tidak boleh menggagalkan item valid lain.
 */
import { randomUUID } from 'crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { getApp, closeApp } from '../../__tests__/helpers/app-helper';
import { db } from '../../../config/database';
import * as schema from '../../../database/schema';
import { currentOperationalPeriod } from '../../../utils/operationalTimeZone';

const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const OP = currentOperationalPeriod();

const IDS = {
  district: randomUUID(),
  branch: randomUUID(),
  user: randomUUID(),
  officer: randomUUID(),
  can: randomUUID(),
  assignment: randomUUID(),
};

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

describe('POST /mobile/collections/batch — isolasi item', () => {
  let token = '';

  beforeAll(async () => {
    const app = await getApp();
    await db.insert(schema.districts).values({
      id: IDS.district,
      code: `BID${TAG}`,
      name: 'Kecamatan Batch Isolasi',
      regionCode: '40',
    });
    await db.insert(schema.branches).values({
      id: IDS.branch,
      districtId: IDS.district,
      code: `BIB${TAG}`,
      name: 'Ranting Batch Isolasi',
    });
    await db.insert(schema.users).values({
      id: IDS.user,
      email: `bi.${TAG}@example.test`,
      passwordHash: 'x',
      fullName: 'Petugas Batch Isolasi',
      phone: `6286601${TAG}`,
      role: 'PETUGAS',
      districtId: IDS.district,
      branchId: IDS.branch,
    });
    await db.insert(schema.officers).values({
      id: IDS.officer,
      userId: IDS.user,
      employeeCode: `BI${TAG}`,
      fullName: 'Petugas Batch Isolasi',
      phone: `6286601${TAG}`,
      districtId: IDS.district,
      branchId: IDS.branch,
      isActive: true,
    });
    await db.insert(schema.cans).values({
      id: IDS.can,
      branchId: IDS.branch,
      ownerName: 'Warga Batch Valid',
      ownerWhatsapp: `6286602${TAG}`,
      condition: 'AKTIF',
      isActive: true,
    });
    await db.insert(schema.assignments).values({
      id: IDS.assignment,
      canId: IDS.can,
      officerId: IDS.officer,
      periodYear: OP.year,
      periodMonth: OP.month,
      status: 'ACTIVE',
    });

    token = app.jwt.sign({
      userId: IDS.user,
      role: 'PETUGAS',
      branchId: IDS.branch,
      districtId: IDS.district,
      officerId: IDS.officer,
    });
  });

  afterAll(async () => {
    await withImmutableRulesDisabled(async () => {
      await db.delete(schema.activityLogs).where(eq(schema.activityLogs.officerId, IDS.officer));
      await db.delete(schema.activityLogs).where(eq(schema.activityLogs.userId, IDS.user));
      await db.delete(schema.collections).where(eq(schema.collections.canId, IDS.can));
      await db.delete(schema.assignments).where(eq(schema.assignments.id, IDS.assignment));
      await db.delete(schema.cans).where(eq(schema.cans.id, IDS.can));
      await db.delete(schema.officers).where(eq(schema.officers.id, IDS.officer));
      await db.delete(schema.users).where(eq(schema.users.id, IDS.user));
      await db.delete(schema.branches).where(eq(schema.branches.id, IDS.branch));
      await db.delete(schema.districts).where(eq(schema.districts.id, IDS.district));
    });
    await closeApp();
  });

  it('item valid tetap tersimpan saat item lain tidak valid', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/mobile/collections/batch',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        collections: [
          {
            offline_id: `batch-valid-${TAG}`,
            assignment_id: IDS.assignment,
            can_id: IDS.can,
            nominal: 10000,
            collected_at: new Date().toISOString(),
            physical_condition: 'BAIK',
            result_outcome: 'BERISI',
          },
          {
            offline_id: `batch-invalid-${TAG}`,
            can_id: 'bukan-uuid',
            nominal: 5000,
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({
      total: 2,
      succeeded: 1,
      failed: 1,
    });
    const results = res.json().data.results as Array<{
      offline_id: string;
      status: string;
      error_code?: string;
    }>;
    expect(results.find((item) => item.offline_id === `batch-valid-${TAG}`)?.status).toBe('COMPLETED');
    expect(results.find((item) => item.offline_id === `batch-invalid-${TAG}`)).toMatchObject({
      status: 'FAILED',
      error_code: 'VALIDATION_ERROR',
    });

    const stored = await db.query.collections.findFirst({
      where: eq(schema.collections.offlineId, `batch-valid-${TAG}`),
    });
    expect(stored).toBeDefined();
    expect(Number(stored?.nominal)).toBe(10000);
    expect(await db.query.collections.findMany({
      where: inArray(schema.collections.offlineId, [`batch-invalid-${TAG}`]),
    })).toHaveLength(0);
  });
});
