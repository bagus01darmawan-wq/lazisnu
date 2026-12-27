/**
 * Kontrak hasil penjemputan terpadu:
 * - Kosong pada Masa jeda disimpan sebagai koleksi (nominal internal 0),
 *   tidak memulihkan status dan tidak dihitung sebagai streak enam kosong.
 * - Koreksi Kosong → Berisi pada Masa jeda menulis hasil Berisi dan event
 *   aktivasi baru, bukan menulis ulang sejarah.
 */
import { randomUUID } from 'crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { getApp, closeApp } from '../../__tests__/helpers/app-helper';
import { db } from '../../../config/database';
import * as schema from '../../../database/schema';
import { currentOperationalPeriod } from '../../../utils/operationalTimeZone';
import { resubmitCollection } from '../../../services/collectionSubmission';
import { evaluateEmptyStreakForCan } from '../../../services/conditionProposalService';
import { appendCanStateEvent } from '../../../services/canStateHistory';
import { findCansWithoutAssignment } from '../../../services/assignmentGenerator';
import { getCanChangeSummary } from '../../../services/overviewCanChangeSummary';
import { getOfficerProductivity, getCollectionOutcome } from '../../../services/productivityService';
import { getReportStats } from '../../../services/collectionReportService';
import { recordManualCollection } from '../../../services/manualCollections';

// Fastify inject() tidak menunggu hook onResponse async. Pertahankan tulisan
// audit asli dan tunggu semuanya selesai sebelum menghapus identitas tes.
const mockPendingAudits = new Set<Promise<void>>();
jest.mock('../../../middleware/audit-logger', () => {
  const actual = jest.requireActual<typeof import('../../../middleware/audit-logger')>('../../../middleware/audit-logger');
  return {
    ...actual,
    auditLogger(...args: Parameters<typeof actual.auditLogger>) {
      const pending = actual.auditLogger(...args).finally(() => { mockPendingAudits.delete(pending); });
      mockPendingAudits.add(pending);
      return pending;
    },
  };
});

async function tungguAuditSelesai(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  while (mockPendingAudits.size > 0) {
    await Promise.all([...mockPendingAudits]);
  }
}

const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const OP = currentOperationalPeriod();

const IDS = {
  district: randomUUID(),
  branch: randomUUID(),
  user: randomUUID(),
  officer: randomUUID(),
  can: randomUUID(),
  canOlder: randomUUID(),
  canReturned: randomUUID(),
  canBerisi: randomUUID(),
  canNoTask: randomUUID(),
  canLegacy: randomUUID(),
  canFinal: randomUUID(),
  assignment: randomUUID(),
  assignmentOlder: randomUUID(),
  assignmentNewer: randomUUID(),
  assignmentBerisi: randomUUID(),
  assignmentLegacy: randomUUID(),
  assignmentFinal: randomUUID(),
  newerCollection: randomUUID(),
  visitLegacy: randomUUID(),
  proposal: randomUUID(),
  canRace: randomUUID(),
  assignmentRace: randomUUID(),
  canStale: randomUUID(),
  assignmentStale: randomUUID(),
  canStaleEmpty: randomUUID(),
  assignmentStaleEmpty: randomUUID(),
  canNoHistory: randomUUID(),
  assignmentNoHistory: randomUUID(),
  canNoHistoryFilled: randomUUID(),
  assignmentNoHistoryFilled: randomUUID(),
};

let token = '';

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

describe('hasil penjemputan terpadu — Kosong dan koreksi', () => {
  beforeAll(async () => {
    const app = await getApp();

    await db.insert(schema.districts).values({
      id: IDS.district,
      code: `URD${TAG}`,
      name: 'Kecamatan Hasil Terpadu',
      regionCode: '39',
    });
    await db.insert(schema.branches).values({
      id: IDS.branch,
      districtId: IDS.district,
      code: `URB${TAG}`,
      name: 'Ranting Hasil Terpadu',
    });
    await db.insert(schema.users).values({
      id: IDS.user,
      email: `ur.${TAG}@example.test`,
      passwordHash: 'x',
      fullName: 'Petugas Hasil Terpadu',
      phone: `6287701${TAG}`,
      role: 'PETUGAS',
      districtId: IDS.district,
      branchId: IDS.branch,
    });
    await db.insert(schema.officers).values({
      id: IDS.officer,
      userId: IDS.user,
      employeeCode: `UR${TAG}`,
      fullName: 'Petugas Hasil Terpadu',
      phone: `6287701${TAG}`,
      districtId: IDS.district,
      branchId: IDS.branch,
      isActive: true,
    });
    await db.insert(schema.cans).values([
      {
        id: IDS.can,
        branchId: IDS.branch,
        ownerName: 'Warga Masa Jeda',
        ownerWhatsapp: `6288801${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canOlder,
        branchId: IDS.branch,
        ownerName: 'Warga Koreksi Lama',
        ownerWhatsapp: `6288802${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canReturned,
        branchId: IDS.branch,
        ownerName: 'Warga Nonaktif',
        ownerWhatsapp: `6288803${TAG}`,
        condition: 'DIKEMBALIKAN',
        lifecycleStatus: 'DIKEMBALIKAN',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: false,
      },
      {
        id: IDS.canBerisi,
        branchId: IDS.branch,
        ownerName: 'Warga Berisi',
        ownerWhatsapp: `6288804${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canNoTask,
        branchId: IDS.branch,
        ownerName: 'Warga Tanpa Tugas',
        ownerWhatsapp: `6288805${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canLegacy,
        branchId: IDS.branch,
        ownerName: 'Warga Kosong Lama',
        ownerWhatsapp: `6288806${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canFinal,
        branchId: IDS.branch,
        ownerName: 'Warga Final',
        ownerWhatsapp: `6288807${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
    ]);
    await db.transaction((tx) => appendCanStateEvent(tx, {
      canId: IDS.can,
      lifecycleStatus: 'NON_AKTIF',
      physicalCondition: 'BAIK',
      physicalConditionSource: 'OBSERVED',
      branchId: IDS.branch,
      effectiveAt: new Date(Date.now() - 60_000),
      sourceType: 'CAN_CREATED',
      sourceId: IDS.can,
    }));
    await db.insert(schema.assignments).values({
      id: IDS.assignment,
      canId: IDS.can,
      officerId: IDS.officer,
      periodYear: OP.year,
      periodMonth: OP.month,
      kind: 'PICKUP',
      status: 'ACTIVE',
    });
    await db.insert(schema.assignments).values([
      {
        id: IDS.assignmentBerisi,
        canId: IDS.canBerisi,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'ACTIVE',
      },
      {
        id: IDS.assignmentLegacy,
        canId: IDS.canLegacy,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'COMPLETED',
      },
      {
        id: IDS.assignmentFinal,
        canId: IDS.canFinal,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'ACTIVE',
      },
    ]);
    await db.insert(schema.collections).values({
      assignmentId: IDS.assignmentBerisi,
      canId: IDS.canBerisi,
      officerId: IDS.officer,
      nominal: BigInt(50000),
      resultOutcome: 'BERISI',
      physicalCondition: 'BAIK',
      lifecycleStatusAtCollection: 'AKTIF',
      collectedAt: new Date(Date.now() - 120_000),
      syncStatus: 'COMPLETED',
      submitSequence: 1,
    });
    await db.insert(schema.canVisits).values({
      id: IDS.visitLegacy,
      canId: IDS.canLegacy,
      officerId: IDS.officer,
      assignmentId: IDS.assignmentLegacy,
      periodYear: OP.year,
      periodMonth: OP.month,
      purpose: 'VERIFIKASI',
      outcome: 'KOSONG',
      visitedAt: new Date(Date.now() - 60_000),
    });
    await db.insert(schema.canConditionProposals).values({
      id: IDS.proposal,
      canId: IDS.canBerisi,
      fromCondition: 'NON_AKTIF',
      toCondition: 'DIKEMBALIKAN',
      triggerSource: 'MANUAL',
      reasonCode: 'OWNER_REQUEST',
      status: 'PENDING',
    });

    await db.insert(schema.cans).values([
      {
        id: IDS.canStale,
        branchId: IDS.branch,
        ownerName: 'Warga Stale Sync',
        ownerWhatsapp: `6288810${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canStaleEmpty,
        branchId: IDS.branch,
        ownerName: 'Warga Stale Sync Kosong',
        ownerWhatsapp: `6288811${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canNoHistory,
        branchId: IDS.branch,
        ownerName: 'Warga Tanpa Ledger',
        ownerWhatsapp: `6288812${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: IDS.canNoHistoryFilled,
        branchId: IDS.branch,
        ownerName: 'Warga Berisi Tanpa Ledger',
        ownerWhatsapp: `6288813${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
    ]);
    await db.insert(schema.assignments).values([
      {
        id: IDS.assignmentStale,
        canId: IDS.canStale,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'ACTIVE',
      },
      {
        id: IDS.assignmentStaleEmpty,
        canId: IDS.canStaleEmpty,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'ACTIVE',
      },
      {
        id: IDS.assignmentNoHistory,
        canId: IDS.canNoHistory,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'ACTIVE',
      },
      {
        id: IDS.assignmentNoHistoryFilled,
        canId: IDS.canNoHistoryFilled,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'ACTIVE',
      },
    ]);
    // Ledger historis: anchor CAN_CREATED Aktif (60 menit lalu), lalu keputusan
    // admin Masa jeda (30 menit lalu). Akan dipakai untuk membuktikan bahwa
    // hasil yang terjadi SEBELUM Masa jeda tetap berstatus Aktif walaupun
    // baru tersinkron setelah Masa jeda diputuskan (temuan 05).
    await db.insert(schema.canStateHistory).values([
      {
        canId: IDS.canStale,
        lifecycleStatus: 'AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        branchId: IDS.branch,
        effectiveAt: new Date(Date.now() - 60 * 60 * 1000),
        canVersion: 1,
        sourceType: 'CAN_CREATED',
        sourceId: `stale-created-${TAG}`,
      },
      {
        canId: IDS.canStale,
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        branchId: IDS.branch,
        effectiveAt: new Date(Date.now() - 30 * 60 * 1000),
        canVersion: 2,
        sourceType: 'ADMIN_UPDATE',
        sourceId: `stale-admin-${TAG}`,
      },
      {
        canId: IDS.canStaleEmpty,
        lifecycleStatus: 'AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        branchId: IDS.branch,
        effectiveAt: new Date(Date.now() - 60 * 60 * 1000),
        canVersion: 1,
        sourceType: 'CAN_CREATED',
        sourceId: `stale-empty-created-${TAG}`,
      },
      {
        canId: IDS.canStaleEmpty,
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        branchId: IDS.branch,
        effectiveAt: new Date(Date.now() - 30 * 60 * 1000),
        canVersion: 2,
        sourceType: 'ADMIN_UPDATE',
        sourceId: `stale-empty-admin-${TAG}`,
      },
    ]);

    await db.insert(schema.cans).values({
      id: IDS.canRace,
      branchId: IDS.branch,
      ownerName: 'Warga Replay Race',
      ownerWhatsapp: `6288809${TAG}`,
      condition: 'NON_AKTIF',
      lifecycleStatus: 'NON_AKTIF',
      physicalCondition: 'BAIK',
      physicalConditionSource: 'OBSERVED',
      isActive: true,
    });
    await db.insert(schema.assignments).values({
      id: IDS.assignmentRace,
      canId: IDS.canRace,
      officerId: IDS.officer,
      periodYear: OP.year,
      periodMonth: OP.month,
      kind: 'PICKUP',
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
    await tungguAuditSelesai();
    await withImmutableRulesDisabled(async () => {
      await db.delete(schema.activityLogs).where(eq(schema.activityLogs.officerId, IDS.officer));
      await db.delete(schema.collections).where(
        eq(schema.collections.canId, IDS.can),
      );
      await db.delete(schema.collections).where(
        eq(schema.collections.canId, IDS.canOlder),
      );
      await db.delete(schema.activityLogs).where(eq(schema.activityLogs.officerId, IDS.officer));
      await db.delete(schema.activityLogs).where(eq(schema.activityLogs.userId, IDS.user));
      await db.delete(schema.collections).where(
        inArray(schema.collections.canId, [IDS.canBerisi, IDS.canLegacy, IDS.canRace, IDS.canStale, IDS.canStaleEmpty, IDS.canNoHistory, IDS.canNoHistoryFilled]),
      );
      await db.delete(schema.canConditionProposals).where(eq(schema.canConditionProposals.id, IDS.proposal));
      await db.delete(schema.canVisits).where(eq(schema.canVisits.id, IDS.visitLegacy));
      await db.delete(schema.assignments).where(
        inArray(schema.assignments.id, [
          IDS.assignment,
          IDS.assignmentOlder,
          IDS.assignmentNewer,
          IDS.assignmentBerisi,
          IDS.assignmentLegacy,
          IDS.assignmentFinal,
          IDS.assignmentRace,
          IDS.assignmentStale,
          IDS.assignmentStaleEmpty,
          IDS.assignmentNoHistory,
          IDS.assignmentNoHistoryFilled,
        ]),
      );
      await db.delete(schema.cans).where(
        inArray(schema.cans.id, [
          IDS.can,
          IDS.canOlder,
          IDS.canReturned,
          IDS.canBerisi,
          IDS.canRace,
          IDS.canStale,
          IDS.canStaleEmpty,
          IDS.canNoHistory,
          IDS.canNoHistoryFilled,
          IDS.canNoTask,
          IDS.canLegacy,
          IDS.canFinal,
        ]),
      );
      await db.delete(schema.officers).where(eq(schema.officers.id, IDS.officer));
      await db.delete(schema.users).where(eq(schema.users.id, IDS.user));
      await db.delete(schema.branches).where(eq(schema.branches.id, IDS.branch));
      await db.delete(schema.districts).where(eq(schema.districts.id, IDS.district));
    });
    await closeApp();
  });

  it('kandidat tugas menyatukan Aktif dan Masa jeda, mengecualikan Nonaktif', async () => {
    const { cansToAssign } = await findCansWithoutAssignment(2030, 1);
    const ids = new Set(cansToAssign.map((can) => can.id));

    expect(ids.has(IDS.can)).toBe(true);
    expect(ids.has(IDS.canOlder)).toBe(true);
    expect(ids.has(IDS.canReturned)).toBe(false);
  });

  it('Kosong Masa jeda disimpan sebagai koleksi tanpa mengaktifkan kaleng', async () => {
    const app = await getApp();
    const collectedAt = new Date().toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/mobile/collections',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        assignment_id: IDS.assignment,
        can_id: IDS.can,
        nominal: 0,
        collected_at: collectedAt,
        physical_condition: 'BAIK',
        result_outcome: 'KOSONG',
      },
    });

    expect(res.statusCode).toBe(201);

    const collection = await db.query.collections.findFirst({
      where: and(eq(schema.collections.canId, IDS.can), eq(schema.collections.syncStatus, 'COMPLETED')),
    });
    expect(collection).toBeDefined();
    expect(collection?.resultOutcome).toBe('KOSONG');
    expect(collection?.emptyStreakEligible).toBe(false);
    expect(collection?.lifecycleStatusAtCollection).toBe('NON_AKTIF');
    expect(collection?.physicalCondition).toBe('BAIK');

    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.can) });
    expect(can?.condition).toBe('NON_AKTIF');
    expect(can?.lifecycleStatus).toBe('NON_AKTIF');
    expect(can?.isActive).toBe(true);

    const visit = await db.query.canVisits.findFirst({
      where: eq(schema.canVisits.canId, IDS.can),
    });
    expect(visit).toBeUndefined();

    const ledger = await db.query.canStateHistory.findFirst({
      where: and(
        eq(schema.canStateHistory.canId, IDS.can),
        eq(schema.canStateHistory.sourceType, 'COLLECTION'),
      ),
    });
    expect(ledger?.physicalCondition).toBe('BAIK');
    expect(ledger?.triggerCollectionId).toBe(collection?.id);
  });

  it('observasi Kosong yang nilainya sama tidak dihitung sebagai perubahan kondisi', async () => {
    const summary = await getCanChangeSummary(
      {districtId: IDS.district},
      {year: OP.year, month: OP.month},
    );
    expect(summary.physical_condition.total).toBe(0);
  });

  it('koreksi Berisi → Berisi tidak mengaktifkan Masa jeda', async () => {
    const base = await db.query.collections.findFirst({
      where: eq(schema.collections.canId, IDS.canBerisi),
    });
    expect(base).toBeDefined();

    await db.transaction((tx) => resubmitCollection(tx as any, {
      collectionId: base!.id,
      nominal: 60000,
      alasanResubmit: 'Koreksi nominal positif',
      requiredOfficerId: IDS.officer,
      operationId: `ur-berisi-${TAG}`,
    }));

    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.canBerisi) });
    expect(can?.lifecycleStatus).toBe('NON_AKTIF');
  });

  it('koreksi Kosong terbaru menjadi Berisi mengaktifkan kaleng lewat event baru', async () => {
    const app = await getApp();
    const collection = await db.query.collections.findFirst({
      where: eq(schema.collections.canId, IDS.can),
    });
    expect(collection).toBeDefined();

    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/collections/${collection!.id}/resubmit`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        nominal: 50000,
        alasan_resubmit: 'Ternyata kaleng berisi saat diperiksa ulang',
        operation_id: `ur-correction-${TAG}`,
      },
    });

    expect(res.statusCode).toBe(200);

    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.can) });
    expect(can?.condition).toBe('AKTIF');
    expect(can?.lifecycleStatus).toBe('AKTIF');
    expect(can?.isActive).toBe(true);

    const result = await db.query.collections.findFirst({
      where: and(
        eq(schema.collections.canId, IDS.can),
        eq(schema.collections.submitSequence, 2),
      ),
    });
    expect(result?.resultOutcome).toBe('BERISI');
    expect(Number(result?.nominal)).toBe(50000);

    const event = await db.query.canStateHistory.findFirst({
      where: and(
        eq(schema.canStateHistory.canId, IDS.can),
        eq(schema.canStateHistory.sourceType, 'AUTO_RESTORE_ACTIVE'),
      ),
    });
    expect(event).toBeDefined();
    expect(event?.reasonCode).toBe('KOREKSI_NOMINAL');
    expect(event?.triggerCollectionId).toBe(result?.id);
  });

  it('persetujuan proposal Nonaktif wajib konfirmasi fisik dan mencatat penutupan admin', async () => {
    const app = await getApp();
    const adminToken = app.jwt.sign({
      userId: IDS.user,
      role: 'ADMIN_RANTING',
      branchId: IDS.branch,
      districtId: IDS.district,
    });
    const url = `/v1/admin/can-proposals/${IDS.proposal}/approve`;

    const rejected = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {},
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.code).toBe('PHYSICAL_RETURN_REQUIRED');

    const approved = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {physical_returned: true, reason_note: 'Fisik sudah dibawa kembali'},
    });
    expect(approved.statusCode).toBe(200);

    const assignment = await db.query.assignments.findFirst({
      where: eq(schema.assignments.id, IDS.assignmentBerisi),
    });
    expect(assignment?.closureOutcome).toBe('DIKEMBALIKAN_ADMIN');
    expect(assignment?.closedBy).toBe(IDS.user);
    expect(assignment?.closureSourceId).toBe(IDS.proposal);

    const productivity = await getOfficerProductivity(
      {districtId: IDS.district},
      OP.year,
      [OP.month],
    );
    const officer = productivity.find((row) => row.officer_id === IDS.officer);
    expect(officer?.dikembalikan ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('admin wajib mengonfirmasi fisik sudah kembali sebelum menandai Nonaktif', async () => {
    const app = await getApp();
    const adminToken = app.jwt.sign({
      userId: IDS.user,
      role: 'ADMIN_RANTING',
      branchId: IDS.branch,
      districtId: IDS.district,
    });
    const res = await app.inject({
      method: 'DELETE',
      url: `/v1/admin/cans/${IDS.can}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('PHYSICAL_RETURN_REQUIRED');

    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.can) });
    expect(can?.lifecycleStatus).not.toBe('DIKEMBALIKAN');
  });

  it('Kosong lama di can_visits dapat dikoreksi ke Berisi lewat rantai koleksi tertaut', async () => {
    const app = await getApp();
    const payload = {
      nominal: 30000,
      alasan_resubmit: 'Catatan lama ternyata berisi',
      operation_id: `ur-visit-${TAG}`,
    };
    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/visits/${IDS.visitLegacy}/correct`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
    expect(res.statusCode).toBe(200);

    const base = await db.query.collections.findFirst({
      where: eq(schema.collections.sourceVisitId, IDS.visitLegacy),
    });
    expect(base).toBeDefined();
    const versions = await db.query.collections.findMany({
      where: eq(schema.collections.canId, IDS.canLegacy),
      orderBy: [schema.collections.submitSequence],
    });
    expect(versions).toHaveLength(2);
    expect(versions[0]?.submitSequence).toBe(1);
    expect(Number(versions[0]?.nominal)).toBe(0);
    expect(versions[1]?.submitSequence).toBe(2);
    expect(Number(versions[1]?.nominal)).toBe(30000);
    expect(versions[1]?.sourceVisitId).toBe(IDS.visitLegacy);

    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.canLegacy) });
    expect(can?.lifecycleStatus).toBe('AKTIF');

    const replay = await app.inject({
      method: 'POST',
      url: `/v1/mobile/visits/${IDS.visitLegacy}/correct`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });
    expect(replay.statusCode).toBe(200);
    expect(await db.query.collections.findMany({
      where: eq(schema.collections.canId, IDS.canLegacy),
    })).toHaveLength(2);
  });

  it('tindakan Masa jeda tanpa tugas aktif ditolak dengan alasan yang jelas', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/cans/${IDS.canNoTask}/visits`,
      headers: { authorization: `Bearer ${token}` },
      payload: { outcome: 'KOSONG' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ASSIGNMENT_REQUIRED');
  });

  it('tindakan Masa jeda ditolak saat setoran periode sudah FINAL', async () => {
    const app = await getApp();
    const ppkId = randomUUID();
    await db.insert(schema.ppkSubmissions).values({
      id: ppkId,
      officerId: IDS.officer,
      branchId: IDS.branch,
      periodYear: OP.year,
      periodMonth: OP.month,
      status: 'FINAL',
      finalizedAt: new Date(),
      finalizedBy: IDS.user,
    });
    try {
      const res = await app.inject({
        method: 'POST',
        url: `/v1/mobile/cans/${IDS.canFinal}/visits`,
        headers: { authorization: `Bearer ${token}` },
        payload: { outcome: 'KOSONG', assignment_id: IDS.assignmentFinal },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('QR_ALREADY_SUBMITTED');
    } finally {
      await db.delete(schema.ppkSubmissions).where(eq(schema.ppkSubmissions.id, ppkId));
    }
  });

  it('salin manual mendukung Berisi/Kosong tanpa mengarang observasi fisik', async () => {
    const canBerisiId = randomUUID();
    const asgBerisiId = randomUUID();
    const canKosongId = randomUUID();
    const asgKosongId = randomUUID();
    const canObservedId = randomUUID();
    const asgObservedId = randomUUID();
    const now = new Date();

    await db.insert(schema.cans).values([
      {
        id: canBerisiId,
        branchId: IDS.branch,
        ownerName: 'Manual Berisi',
        ownerWhatsapp: `6288871${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'LEGACY_ASSUMPTION_BAIK',
        isActive: true,
      },
      {
        id: canKosongId,
        branchId: IDS.branch,
        ownerName: 'Manual Kosong',
        ownerWhatsapp: `6288872${TAG}`,
        condition: 'AKTIF',
        lifecycleStatus: 'AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: canObservedId,
        branchId: IDS.branch,
        ownerName: 'Manual Observasi',
        ownerWhatsapp: `6288873${TAG}`,
        condition: 'AKTIF',
        lifecycleStatus: 'AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
    ]);
    await db.insert(schema.assignments).values([
      {
        id: asgBerisiId,
        canId: canBerisiId,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        status: 'ACTIVE',
      },
      {
        id: asgKosongId,
        canId: canKosongId,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        status: 'ACTIVE',
      },
      {
        id: asgObservedId,
        canId: canObservedId,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        status: 'ACTIVE',
      },
    ]);

    const actor = {
      userId: IDS.user,
      role: 'ADMIN_RANTING' as const,
      branchId: IDS.branch,
      districtId: IDS.district,
    };
    try {
      for (const [canId, lifecycleStatus, physicalConditionSource] of [
        [canBerisiId, 'NON_AKTIF', 'LEGACY_ASSUMPTION_BAIK'],
        [canKosongId, 'AKTIF', 'OBSERVED'],
        [canObservedId, 'AKTIF', 'OBSERVED'],
      ] as const) {
        await db.transaction((tx) => appendCanStateEvent(tx, {
          canId,
          lifecycleStatus,
          physicalCondition: 'BAIK',
          physicalConditionSource,
          branchId: IDS.branch,
          effectiveAt: new Date(now.getTime() - 60_000),
          sourceType: 'CAN_CREATED',
          sourceId: canId,
        }));
      }
      await recordManualCollection(actor, {
        assignmentId: asgBerisiId,
        canId: canBerisiId,
        officerId: IDS.officer,
        nominal: 20000,
        collectedAt: now,
        reason: 'Salin catatan kertas berisi tanpa kondisi',
      });
      const berisi = await db.query.collections.findFirst({
        where: eq(schema.collections.canId, canBerisiId),
      });
      expect(berisi?.resultOutcome).toBe('BERISI');
      expect(berisi?.physicalCondition).toBeNull();
      const canBerisi = await db.query.cans.findFirst({ where: eq(schema.cans.id, canBerisiId) });
      expect(canBerisi?.lifecycleStatus).toBe('AKTIF');
      expect(canBerisi?.physicalConditionSource).toBe('LEGACY_ASSUMPTION_BAIK');

      await recordManualCollection(actor, {
        assignmentId: asgKosongId,
        canId: canKosongId,
        officerId: IDS.officer,
        nominal: 0,
        collectedAt: now,
        reason: 'Salin catatan kertas kosong tanpa kondisi',
        resultOutcome: 'KOSONG',
      });
      const kosong = await db.query.collections.findFirst({
        where: eq(schema.collections.canId, canKosongId),
      });
      expect(kosong?.resultOutcome).toBe('KOSONG');
      expect(kosong?.physicalCondition).toBeNull();
      expect(kosong?.emptyStreakEligible).toBe(true);

      await recordManualCollection(actor, {
        assignmentId: asgObservedId,
        canId: canObservedId,
        officerId: IDS.officer,
        nominal: 0,
        collectedAt: now,
        reason: 'Salin catatan kertas kosong dengan kondisi rusak',
        resultOutcome: 'KOSONG',
        physicalCondition: 'RUSAK',
      });
      const observed = await db.query.collections.findFirst({
        where: eq(schema.collections.canId, canObservedId),
      });
      expect(observed?.physicalCondition).toBe('RUSAK');
      const canObserved = await db.query.cans.findFirst({ where: eq(schema.cans.id, canObservedId) });
      expect(canObserved?.physicalCondition).toBe('RUSAK');
      expect(canObserved?.physicalConditionSource).toBe('OBSERVED');
    } finally {
      await withImmutableRulesDisabled(async () => {
        await db.delete(schema.collections).where(inArray(schema.collections.canId, [
          canBerisiId,
          canKosongId,
          canObservedId,
        ]));
        await db.delete(schema.assignments).where(inArray(schema.assignments.id, [
          asgBerisiId,
          asgKosongId,
          asgObservedId,
        ]));
        await db.delete(schema.cans).where(inArray(schema.cans.id, [
          canBerisiId,
          canKosongId,
          canObservedId,
        ]));
      });
    }
  });

  it('Kosong lama tanpa koleksi ikut dihitung pada laporan gabungan', async () => {
    const canId = randomUUID();
    const visitId = randomUUID();
    await db.insert(schema.cans).values({
      id: canId,
      branchId: IDS.branch,
      ownerName: 'Warga Kosong Laporan',
      ownerWhatsapp: `6288899${TAG}`,
      condition: 'NON_AKTIF',
      lifecycleStatus: 'NON_AKTIF',
      physicalCondition: 'BAIK',
      physicalConditionSource: 'OBSERVED',
      isActive: true,
    });
    await db.insert(schema.canVisits).values({
      id: visitId,
      canId,
      officerId: IDS.officer,
      periodYear: OP.year,
      periodMonth: OP.month,
      purpose: 'VERIFIKASI',
      outcome: 'KOSONG',
      visitedAt: new Date(),
    });
    try {
      const stats = await getReportStats({
        year: OP.year,
        months: [OP.month],
        branchId: IDS.branch,
        districtId: IDS.district,
      });
      expect(stats.zero_nominal_count).toBeGreaterThanOrEqual(1);

      const outcome = await getCollectionOutcome(
        {districtId: IDS.district},
        OP.year,
        [OP.month],
      );
      expect(outcome.empty).toBeGreaterThanOrEqual(1);
      expect(outcome.collected).toBeGreaterThanOrEqual(1);
    } finally {
      await db.delete(schema.canVisits).where(eq(schema.canVisits.id, visitId));
      await db.delete(schema.cans).where(eq(schema.cans.id, canId));
    }
  });

  it('koreksi hasil lama tidak mengaktifkan bila ada hasil yang lebih baru', async () => {
    const olderAt = new Date();
    const newerAt = new Date(olderAt.getTime() + 60_000);

    await db.insert(schema.assignments).values([
      {
        id: IDS.assignmentOlder,
        canId: IDS.canOlder,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        kind: 'PICKUP',
        status: 'COMPLETED',
      },
      {
        id: IDS.assignmentNewer,
        canId: IDS.canOlder,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month === 12 ? 1 : OP.month + 1,
        kind: 'PICKUP',
        status: 'COMPLETED',
      },
    ]);
    const [older] = await db.insert(schema.collections).values({
      assignmentId: IDS.assignmentOlder,
      canId: IDS.canOlder,
      officerId: IDS.officer,
      nominal: BigInt(0),
      resultOutcome: 'KOSONG',
      physicalCondition: 'BAIK',
      lifecycleStatusAtCollection: 'NON_AKTIF',
      emptyStreakEligible: false,
      collectedAt: olderAt,
      syncStatus: 'COMPLETED',
      submitSequence: 1,
    }).returning();
    await db.insert(schema.collections).values({
      id: IDS.newerCollection,
      assignmentId: IDS.assignmentNewer,
      canId: IDS.canOlder,
      officerId: IDS.officer,
      nominal: BigInt(10000),
      resultOutcome: 'BERISI',
      physicalCondition: 'BAIK',
      lifecycleStatusAtCollection: 'NON_AKTIF',
      emptyStreakEligible: true,
      collectedAt: newerAt,
      syncStatus: 'COMPLETED',
      submitSequence: 1,
    });

    await db.transaction((tx) => resubmitCollection(tx as any, {
      collectionId: older.id,
      nominal: 20000,
      alasanResubmit: 'Koreksi data lama',
      requiredOfficerId: IDS.officer,
      operationId: `ur-older-${TAG}`,
    }));

    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.canOlder) });
    expect(can?.lifecycleStatus).toBe('NON_AKTIF');
  });

  it('replay serentak offline_id sama: satu koleksi; payload identik ALREADY_SYNCED, berbeda ditolak 409', async () => {
    const app = await getApp();
    const collectedAt = new Date().toISOString();
    const offlineId = `race-${TAG}-identical`;
    const post = (nominal: number) =>
      app.inject({
        method: 'POST',
        url: '/v1/mobile/collections',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          assignment_id: IDS.assignmentRace,
          can_id: IDS.canRace,
          nominal,
          collected_at: collectedAt,
          physical_condition: 'BAIK',
          result_outcome: 'BERISI',
          offline_id: offlineId,
        },
      });

    const responses = await Promise.all([post(30000), post(30000)]);
    const codes = responses.map((response) => response.statusCode).sort();
    expect(codes).toEqual([200, 201]);
    const syncStatuses = responses
      .map((response) => response.json().data?.sync_status)
      .sort();
    expect(syncStatuses).toContain('COMPLETED');
    expect(syncStatuses).toContain('ALREADY_SYNCED');

    // Replay teridentik setelahnya: satu transaksi, hasil idempoten.
    const identicalReplay = await post(30000);
    expect(identicalReplay.statusCode).toBe(200);
    expect(identicalReplay.json().data?.sync_status).toBe('ALREADY_SYNCED');

    // Payload berbeda dengan id sama bukan sukses yang direkayasa.
    const differentReplay = await post(99999);
    expect(differentReplay.statusCode).toBe(409);
    expect(differentReplay.json().error?.code).toBe('OPERATION_ID_CONFLICT');

    const rows = await db.query.collections.findMany({
      where: eq(schema.collections.canId, IDS.canRace),
    });
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.nominal)).toBe(30000);
  });

  it('hasil Petugas yang terjadi sebelum Masa jeda tidak menimpa keputusan admin saat tersinkron kemudian', async () => {
    const app = await getApp();
    // Waktu tindakan (45 menit lalu) mendahului keputusan admin Masa jeda
    // (30 menit lalu) tetapi disinkronkan sekarang.
    const collectedAt = new Date(Date.now() - 45 * 60 * 1000).toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/mobile/collections',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        assignment_id: IDS.assignmentStale,
        can_id: IDS.canStale,
        nominal: 40000,
        collected_at: collectedAt,
        physical_condition: 'BAIK',
        result_outcome: 'BERISI',
        offline_id: `stale-${TAG}-berisi`,
      },
    });

    expect(res.statusCode).toBe(201);
    const collection = await db.query.collections.findFirst({
      where: eq(schema.collections.offlineId, `stale-${TAG}-berisi`),
    });
    expect(collection?.lifecycleStatusAtCollection).toBe('AKTIF');
    expect(collection?.emptyStreakEligible).toBe(true);
    expect(collection?.needsReview).toBe(false);

    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.canStale) });
    // Keputusan admin (Masa jeda) tidak ditimpa oleh kedatangan hasil lama.
    expect(can?.lifecycleStatus).toBe('NON_AKTIF');
    expect(can?.condition).toBe('NON_AKTIF');

    // Tidak ada peristiwa restorasi otomatis yang dipicu pada waktu sync.
    const restore = await db.query.canStateHistory.findFirst({
      where: and(
        eq(schema.canStateHistory.canId, IDS.canStale),
        eq(schema.canStateHistory.sourceType, 'AUTO_RESTORE_ACTIVE'),
      ),
    });
    expect(restore).toBeUndefined();
  });

  it('koreksi Kosong → Berisi: visit Kosong tertaut tidak menambah hitungan Kosong laporan', async () => {
    const canWithColl = randomUUID();
    const assignmentWithColl = randomUUID();
    const canControl = randomUUID();
    const visitCorr = randomUUID();
    const visitControl = randomUUID();

    await db.insert(schema.cans).values([
      {
        id: canWithColl,
        branchId: IDS.branch,
        ownerName: 'Warga Koreksi Tertaut Laporan',
        ownerWhatsapp: `6288912${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
      {
        id: canControl,
        branchId: IDS.branch,
        ownerName: 'Warga Kosong Polos Laporan',
        ownerWhatsapp: `6288913${TAG}`,
        condition: 'NON_AKTIF',
        lifecycleStatus: 'NON_AKTIF',
        physicalCondition: 'BAIK',
        physicalConditionSource: 'OBSERVED',
        isActive: true,
      },
    ]);
    await db.insert(schema.assignments).values({
      id: assignmentWithColl,
      canId: canWithColl,
      officerId: IDS.officer,
      periodYear: OP.year,
      periodMonth: OP.month,
      kind: 'PICKUP',
      status: 'COMPLETED',
    });

    const before = (await getReportStats({
      year: OP.year,
      months: [OP.month],
      branchId: IDS.branch,
    })).zero_nominal_count;

    await db.insert(schema.collections).values({
      assignmentId: assignmentWithColl,
      canId: canWithColl,
      officerId: IDS.officer,
      nominal: BigInt(30000),
      resultOutcome: 'BERISI',
      physicalCondition: 'BAIK',
      lifecycleStatusAtCollection: 'NON_AKTIF',
      collectedAt: new Date(),
      syncStatus: 'COMPLETED',
      submitSequence: 1,
    });
    await db.insert(schema.canVisits).values([
      {
        id: visitCorr,
        canId: canWithColl,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        purpose: 'VERIFIKASI',
        outcome: 'KOSONG',
        visitedAt: new Date(),
      },
      {
        id: visitControl,
        canId: canControl,
        officerId: IDS.officer,
        periodYear: OP.year,
        periodMonth: OP.month,
        purpose: 'VERIFIKASI',
        outcome: 'KOSONG',
        visitedAt: new Date(),
      },
    ]);

    try {
      const after = await getReportStats({
        year: OP.year,
        months: [OP.month],
        branchId: IDS.branch,
      });
      // Hanya visit kontrol yang menambah hitungan; visit terkoreksi (ada
      // koleksi efektif Berisi untuk kaleng/periode yang sama) tertekan.
      expect(after.zero_nominal_count - before).toBe(1);
    } finally {
      await withImmutableRulesDisabled(async () => {
        await db.delete(schema.collections).where(eq(schema.collections.canId, canWithColl));
      });
      await db.delete(schema.canVisits).where(inArray(schema.canVisits.id, [visitCorr, visitControl]));
      await db.delete(schema.assignments).where(eq(schema.assignments.id, assignmentWithColl));
      await db.delete(schema.cans).where(inArray(schema.cans.id, [canWithColl, canControl]));
    }
  });

  it('Kosong yang terjadi sebelum Masa jeda tersinkron setelah tetap memenuhi syarat streak', async () => {
    const app = await getApp();
    const collectedAt = new Date(Date.now() - 45 * 60 * 1000).toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/mobile/collections',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        assignment_id: IDS.assignmentStaleEmpty,
        can_id: IDS.canStaleEmpty,
        nominal: 0,
        collected_at: collectedAt,
        physical_condition: 'BAIK',
        result_outcome: 'KOSONG',
        offline_id: `stale-${TAG}-kosong`,
      },
    });

    expect(res.statusCode).toBe(201);
    const collection = await db.query.collections.findFirst({
      where: eq(schema.collections.offlineId, `stale-${TAG}-kosong`),
    });
    expect(collection?.resultOutcome).toBe('KOSONG');
    expect(collection?.lifecycleStatusAtCollection).toBe('AKTIF');
    expect(collection?.emptyStreakEligible).toBe(true);
    expect(collection?.needsReview).toBe(false);
  });

  it('tanpa bukti ledger payload tetap tersimpan dan ditandai perlu diperiksa', async () => {
    const app = await getApp();
    const collectedAt = new Date(Date.now() - 45 * 60 * 1000).toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/mobile/collections',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        assignment_id: IDS.assignmentNoHistory,
        can_id: IDS.canNoHistory,
        nominal: 0,
        collected_at: collectedAt,
        physical_condition: 'BAIK',
        result_outcome: 'KOSONG',
        offline_id: `stale-${TAG}-nohistory`,
      },
    });

    expect(res.statusCode).toBe(201);
    const collection = await db.query.collections.findFirst({
      where: eq(schema.collections.offlineId, `stale-${TAG}-nohistory`),
    });
    expect(collection?.needsReview).toBe(true);
    expect(collection?.lifecycleStatusAtCollection).toBe('NON_AKTIF');
    const { newCollection } = await db.transaction((tx) => resubmitCollection(tx, {
      collectionId: collection!.id,
      nominal: 25000,
      alasanResubmit: 'Nominal diketahui setelah penjemputan',
      actorUserId: IDS.user,
    }));
    expect(newCollection).toMatchObject({ nominal: 25000n, needsReview: true });
    expect(await evaluateEmptyStreakForCan(IDS.canNoHistory)).toMatchObject({
      action: 'NONE', blocked_by_review: true,
    });
    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.canNoHistory) });
    expect(can?.lifecycleStatus).toBe('NON_AKTIF');
  });

  it('Berisi tanpa ledger tersimpan tanpa restorasi pada submit maupun evaluator', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/mobile/collections',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        assignment_id: IDS.assignmentNoHistoryFilled,
        can_id: IDS.canNoHistoryFilled,
        nominal: 25000,
        collected_at: new Date().toISOString(),
        physical_condition: 'BAIK',
        result_outcome: 'BERISI',
        offline_id: `stale-${TAG}-nohistory-filled`,
      },
    });
    expect(res.statusCode).toBe(201);
    const rows = await db.query.collections.findMany({
      where: eq(schema.collections.canId, IDS.canNoHistoryFilled),
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ nominal: 25000n, needsReview: true });
    expect(await evaluateEmptyStreakForCan(IDS.canNoHistoryFilled)).toMatchObject({
      action: 'NONE', blocked_by_review: true,
    });
    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, IDS.canNoHistoryFilled) });
    expect(can?.lifecycleStatus).toBe('NON_AKTIF');
  });
});
