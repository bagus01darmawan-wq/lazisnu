/**
 * Rekap perubahan (overviewCanChangeSummary) — predicate NULL-safe reason_code
 * (temuan 08):
 * - perubahan fisik nyata dari koleksi dengan reason_code NULL tetap terhitung;
 * - observasi Kosong (Baik→Baik, RESULT_KOSONG) tetap TIDAK dihitung;
 * - event tanpa periode dengan reason_code NULL tetap masuk unattributed.
 */
import { randomUUID } from 'crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { getCanChangeSummary } from '../overviewCanChangeSummary';

const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const IDS = {
  district: randomUUID(),
  branch: randomUUID(),
  user: randomUUID(),
  officer: randomUUID(),
  canPhysical: randomUUID(),
  canObservation: randomUUID(),
  canUnattributed: randomUUID(),
};

const at = (iso: string) => new Date(iso);
const NOW = at('2026-11-15T03:00:00Z');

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

async function cleanup() {
  const canIds = [IDS.canPhysical, IDS.canObservation, IDS.canUnattributed];
  await withImmutableRulesDisabled(async () => {
    await db.delete(schema.collections).where(inArray(schema.collections.canId, canIds));
  });
  await db.delete(schema.canStateHistory).where(inArray(schema.canStateHistory.canId, canIds));
  await db.delete(schema.cans).where(inArray(schema.cans.id, canIds));
  await db.delete(schema.officers).where(eq(schema.officers.id, IDS.officer));
  await db.delete(schema.users).where(eq(schema.users.id, IDS.user));
  await db.delete(schema.branches).where(eq(schema.branches.id, IDS.branch));
  await db.delete(schema.districts).where(eq(schema.districts.id, IDS.district));
}

describe('getCanChangeSummary — predicate NULL-safe (temuan 08)', () => {
  beforeAll(async () => {
    await cleanup();

    await db.insert(schema.districts).values({
      id: IDS.district,
      code: `NRD${TAG}`,
      name: 'Kecamatan Null Reason',
      regionCode: '33',
    });
    await db.insert(schema.branches).values({
      id: IDS.branch,
      districtId: IDS.district,
      code: `NRB${TAG}`,
      name: 'Ranting Null Reason',
    });
    await db.insert(schema.users).values({
      id: IDS.user,
      email: `nr.${TAG}@example.test`,
      passwordHash: 'x',
      fullName: 'Petugas Null Reason',
      phone: `6287707${TAG}`,
      role: 'PETUGAS',
      districtId: IDS.district,
      branchId: IDS.branch,
    });
    await db.insert(schema.officers).values({
      id: IDS.officer,
      userId: IDS.user,
      employeeCode: `NR${TAG}`,
      fullName: 'Petugas Null Reason',
      phone: `6287707${TAG}`,
      districtId: IDS.district,
      branchId: IDS.branch,
      isActive: true,
    });
    await db.insert(schema.cans).values(
      [IDS.canPhysical, IDS.canObservation, IDS.canUnattributed].map((id, i) => ({
        id,
        branchId: IDS.branch,
        ownerName: `Warga Null Reason ${i}`,
        ownerWhatsapp: `628900${TAG}${i}`,
        condition: 'AKTIF' as const,
        lifecycleStatus: 'AKTIF' as const,
        physicalCondition: 'BAIK' as const,
        physicalConditionSource: 'OBSERVED' as const,
        isActive: true,
      })),
    );
    const baseline = ([IDS.canPhysical, IDS.canObservation, IDS.canUnattributed] as const).map((canId) => ({
      canId,
      lifecycleStatus: 'AKTIF' as const,
      physicalCondition: 'BAIK' as const,
      physicalConditionSource: 'CUTOVER_BASELINE' as const,
      branchId: IDS.branch,
      effectiveAt: at('2026-09-15T00:00:00Z'),
      canVersion: 0,
      sourceType: 'CUTOVER_BASELINE',
      sourceId: canId,
    }));
    await db.insert(schema.canStateHistory).values(baseline);

    // 1) Perubahan fisik nyata dari koleksi: reason_code NULL (bukan observasi).
    await db.insert(schema.canStateHistory).values({
      canId: IDS.canPhysical,
      physicalCondition: 'RUSAK',
      physicalConditionSource: 'OBSERVED',
      effectiveAt: at('2026-10-05T00:00:00Z'),
      canVersion: 1,
      sourceType: 'COLLECTION',
      sourceId: `null-reason-${TAG}`,
      reasonCode: null,
      periodYear: 2026,
      periodMonth: 10,
    });

    // 2) Observasi Kosong tanpa perubahan (Baik→Baik): tetap tidak dihitung.
    await db.insert(schema.canStateHistory).values({
      canId: IDS.canObservation,
      physicalCondition: 'BAIK',
      physicalConditionSource: 'OBSERVED',
      effectiveAt: at('2026-10-06T00:00:00Z'),
      canVersion: 1,
      sourceType: 'COLLECTION',
      sourceId: `kosong-obs-${TAG}`,
      reasonCode: 'RESULT_KOSONG',
      periodYear: 2026,
      periodMonth: 10,
    });

    // 3) Event tanpa periode: reason_code NULL tetapi tetap terlihat unattributed.
    await db.insert(schema.canStateHistory).values({
      canId: IDS.canUnattributed,
      lifecycleStatus: 'NON_AKTIF',
      effectiveAt: at('2026-10-07T00:00:00Z'),
      canVersion: 1,
      sourceType: 'ADMIN_UPDATE',
      sourceId: `no-period-null-${TAG}`,
      reasonCode: null,
      periodYear: null,
      periodMonth: null,
    });
  });

  afterAll(cleanup);

  it('reason_code NULL tidak menyembunyikan perubahan fisik nyata', async () => {
    const result = await getCanChangeSummary(
      { districtId: IDS.district },
      { year: 2026, month: 10, months: [10] },
      NOW,
    );

    expect(result.physical_condition.total).toBe(1);
    // Kategori nilai terakhir dimensi yang berubah (BAIK → RUSAK).
    expect(result.physical_condition.by_category).toEqual({ BAIK: 0, RUSAK: 1, HILANG: 0 });
    expect(result.unattributed_events).toBe(1);
  });

  it('observasi Kosong ber-reason RESULT_KOSONG tetap dikeluarkan dari rekap', async () => {
    const result = await getCanChangeSummary(
      { districtId: IDS.district },
      { year: 2026, month: 10, months: [10] },
      NOW,
    );

    // Hanya perubahan fisik nyata; observasi tidak menambah apapun.
    expect(result.physical_condition.total).toBe(1);

    const observationOnly = await getCanChangeSummary(
      { districtId: IDS.district, branchId: IDS.branch },
      { year: 2026, month: 10, months: [10] },
      NOW,
    );
    // canPhysical (RUSAK) + canUnattributed (unattributed; tidak menambah periode)
    expect(observationOnly.physical_condition.total).toBe(1);
  });
});
