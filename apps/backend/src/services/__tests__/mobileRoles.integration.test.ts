/**
 * C1-T9 — peran mobile server (DB nyata; R2 mock untuk co-sign/PDF).
 * period-info murni + device-token + ringkasan staf + inbox keuangan +
 * riwayat versi PDF (H3). Pola fixture T6–T8 (audit dulu, draft dulu).
 */
import { db, closeDbConnection } from '../../config/database';
import * as schema from '../../database/schema';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { ErrorCode } from '../../utils/errorCatalog';
import {
  getKeuanganHistory,
  getKeuanganInbox,
  getPeriodInfo,
  getRantingSetoranList,
  getStafSummary,
  saveDeviceToken,
  removeDeviceToken,
} from '../mobileRoles';
import { listBranchBaVersions, listPpkBaVersions } from '../baPdfService';
import { ensurePpkSubmission, ensureBranchSubmission, listSignedPpkSubmissions } from '../ppkSubmissions';
import { submitCollection } from '../collectionSubmission';
import {
  countersignPpkSubmission,
  getBaDownload,
  getPpkBeritaAcara,
  signPpkSubmission,
} from '../cosign';
import { reopenPpkSubmission } from '../reopen';
import { uploadToR2 } from '../r2';

jest.mock('../r2', () => {
  const objects = new Map<string, Buffer>();
  return {
    uploadToR2: jest.fn(async (p: { key: string; body: Buffer }) => {
      objects.set(p.key, p.body);
      return { success: true, key: p.key };
    }),
    getSignedDownloadUrl: jest.fn(async () => 'https://signed.test/ba.pdf'),
    deleteFromR2: jest.fn(async (key: string) => objects.delete(key)),
    downloadFromR2: jest.fn(async (key: string) => objects.get(key) ?? null),
  };
});

const { syntheticSignature }: { syntheticSignature: () => Buffer } = require('../../../../pwa/test/signature-fixture.cjs');

const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const CTX = { ipAddress: '127.0.0.1', userAgent: 'jest' } as const;
const T0 = new Date(2026, 8, 28, 10, 0, 0);

const T9_EMAILS = [
  'ppk-t9@test.com', 'ppk2-t9@test.com', 'keur-t9@test.com', 'keu2-t9@test.com',
  'adminr-t9@test.com', 'adminr2-t9@test.com', 'staf-t9@test.com',
  'keumwc-t9@test.com', 'adminkec-t9@test.com',
];
const T9_BRANCH_CODES = ['BT9-R1', 'BT9-R2'];
const T9_DISTRICTS = ['DT9'];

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

async function deleteMyAuditTrails() {
  const users = await db.select({ id: schema.users.id }).from(schema.users).where(inArray(schema.users.email, T9_EMAILS));
  if (users.length > 0) {
    await db.delete(schema.activityLogs).where(inArray(schema.activityLogs.userId, users.map((u) => u.id)));
  }
  const branches = await db.select({ id: schema.branches.id }).from(schema.branches).where(inArray(schema.branches.code, T9_BRANCH_CODES));
  if (branches.length > 0) {
    const bIds = branches.map((b) => b.id);
    const ppks = await db.select({ id: schema.ppkSubmissions.id }).from(schema.ppkSubmissions).where(inArray(schema.ppkSubmissions.branchId, bIds));
    const brs = await db.select({ id: schema.branchSubmissions.id }).from(schema.branchSubmissions).where(inArray(schema.branchSubmissions.branchId, bIds));
    const ids = [...ppks.map((p) => p.id), ...brs.map((b) => b.id)];
    if (ids.length > 0) {
      await db.delete(schema.activityLogs).where(inArray(schema.activityLogs.entityId, ids));
      await db.delete(schema.baPdfArchives).where(inArray(schema.baPdfArchives.submissionId, ids));
    }
  }
}

async function cleanupFixtures() {
  const branches = await db.select({ id: schema.branches.id }).from(schema.branches).where(inArray(schema.branches.code, T9_BRANCH_CODES));
  const bIds = branches.map((b) => b.id);
  if (bIds.length > 0) {
    const drafts = await db.select({ id: schema.periodDrafts.id }).from(schema.periodDrafts).where(inArray(schema.periodDrafts.branchId, bIds));
    const dIds = drafts.map((d) => d.id);
    if (dIds.length > 0) {
      await db.delete(schema.periodDraftItems).where(inArray(schema.periodDraftItems.draftId, dIds));
      await db.delete(schema.periodDrafts).where(inArray(schema.periodDrafts.id, dIds));
    }
    const cans = await db.select({ id: schema.cans.id }).from(schema.cans).where(inArray(schema.cans.branchId, bIds));
    const cIds = cans.map((c) => c.id);
    if (cIds.length > 0) {
      await db.delete(schema.collections).where(inArray(schema.collections.canId, cIds));
      await db.delete(schema.assignments).where(inArray(schema.assignments.canId, cIds));
    }
    const ppks = await db.select({ id: schema.ppkSubmissions.id }).from(schema.ppkSubmissions).where(inArray(schema.ppkSubmissions.branchId, bIds));
    const brs = await db.select({ id: schema.branchSubmissions.id }).from(schema.branchSubmissions).where(inArray(schema.branchSubmissions.branchId, bIds));
    const subIds = [...ppks.map((p) => p.id), ...brs.map((b) => b.id)];
    if (subIds.length > 0) {
      await db.delete(schema.baPdfArchives).where(inArray(schema.baPdfArchives.submissionId, subIds));
    }
    for (const p of ppks) await db.delete(schema.ppkSubmissions).where(eq(schema.ppkSubmissions.id, p.id));
    for (const b of brs) await db.delete(schema.branchSubmissions).where(eq(schema.branchSubmissions.id, b.id));
    await db.delete(schema.ppkEmergencyAggregates).where(inArray(schema.ppkEmergencyAggregates.branchId, bIds));
    const officers = await db.select({ id: schema.officers.id }).from(schema.officers).where(inArray(schema.officers.branchId, bIds));
    for (const o of officers) {
      await db.delete(schema.assignments).where(eq(schema.assignments.officerId, o.id));
      await db.delete(schema.ppkEmergencyAggregates).where(eq(schema.ppkEmergencyAggregates.officerId, o.id));
      await db.delete(schema.officers).where(eq(schema.officers.id, o.id));
    }
    if (cIds.length > 0) await db.delete(schema.cans).where(inArray(schema.cans.id, cIds));
  }
  await db.delete(schema.periodCalendar).where(and(eq(schema.periodCalendar.periodYear, 2026), eq(schema.periodCalendar.periodMonth, 9)));
  await db.delete(schema.users).where(inArray(schema.users.email, T9_EMAILS));
  if (bIds.length > 0) {
    await db.delete(schema.branches).where(inArray(schema.branches.id, bIds));
  }
  await db.delete(schema.districts).where(inArray(schema.districts.code, T9_DISTRICTS));
}

describe('C1-T9 peran mobile server (DB, R2 mock)', () => {
  let dt9: string;
  let bR1: string;
  let bR2: string;
  let adminKec: { userId: string; role: string; branchId: null; districtId: string };
  let stafActor: { userId: string; role: string; branchId: string; districtId: string };
  let keuActor: { userId: string; role: string; branchId: string; districtId: string };
  let keuMwcActor: { userId: string; role: string; branchId: null; districtId: string };
  let ppkSubId: string;
  let branchSubId: string;
  let uAdmR1: string;
  let uAdmR2: string;

  async function mkUser(email: string, phone: string, role: 'PETUGAS' | 'STAF_KEUANGAN' | 'STAF_PENGUMPULAN' | 'ADMIN_RANTING' | 'ADMIN_KECAMATAN', branchId: string | null, districtId: string | null) {
    const [u] = await db.insert(schema.users).values({ email, passwordHash: 'hash', fullName: email, phone, role, branchId, districtId }).returning();
    return u.id;
  }

  beforeAll(async () => {
    await deleteMyAuditTrails();
    await withImmutableRulesDisabled(cleanupFixtures);

    const [d1] = await db.insert(schema.districts).values({ name: 'District T9', code: 'DT9', regionCode: 'D9' }).returning();
    dt9 = d1.id;
    const [r1] = await db.insert(schema.branches).values({ districtId: dt9, name: 'Ranting T9-1', code: 'BT9-R1' }).returning();
    const [r2] = await db.insert(schema.branches).values({ districtId: dt9, name: 'Ranting T9-2', code: 'BT9-R2' }).returning();
    bR1 = r1.id;
    bR2 = r2.id;

    const uPpk = await mkUser('ppk-t9@test.com', '084000000901', 'PETUGAS', bR1, null);
    const [off] = await db.insert(schema.officers).values({
      userId: uPpk, districtId: dt9, branchId: bR1, employeeCode: 'EMP-T9-1', fullName: 'Petugas T9', phone: '084000000901',
    }).returning();
    const uPpk2 = await mkUser('ppk2-t9@test.com', '084000000902', 'PETUGAS', bR2, null);
    const [off2] = await db.insert(schema.officers).values({
      userId: uPpk2, districtId: dt9, branchId: bR2, employeeCode: 'EMP-T9-2', fullName: 'Petugas T9-2', phone: '084000000902',
    }).returning();
    const uKeu = await mkUser('keur-t9@test.com', '084000000903', 'STAF_KEUANGAN', bR1, null);
    uAdmR1 = await mkUser('adminr-t9@test.com', '084000000904', 'ADMIN_RANTING', bR1, null);
    uAdmR2 = await mkUser('adminr2-t9@test.com', '084000000909', 'ADMIN_RANTING', bR2, null);
    const uStaf = await mkUser('staf-t9@test.com', '084000000905', 'STAF_PENGUMPULAN', bR1, null);
    const uKeuMwc = await mkUser('keumwc-t9@test.com', '084000000906', 'STAF_KEUANGAN', null, dt9);
    const uKec = await mkUser('adminkec-t9@test.com', '084000000907', 'ADMIN_KECAMATAN', null, dt9);

    stafActor = { userId: uStaf, role: 'STAF_PENGUMPULAN', branchId: bR1, districtId: dt9 };
    keuActor = { userId: uKeu, role: 'STAF_KEUANGAN', branchId: bR1, districtId: dt9 };
    keuMwcActor = { userId: uKeuMwc, role: 'STAF_KEUANGAN', branchId: null, districtId: dt9 };
    adminKec = { userId: uKec, role: 'ADMIN_KECAMATAN', branchId: null, districtId: dt9 };
    void adminKec;

    // PPK R1: submit 50000 → sign saja (PPK_SIGNED, masuk inbox keuangan).
    const [can1] = await db.insert(schema.cans).values({ branchId: bR1, ownerName: 'Owner T9', ownerWhatsapp: '084000000900', qrCode: 'TEST-QR-T9-C1' }).returning();
    const [asg1] = await db.insert(schema.assignments).values({ officerId: off.id, canId: can1.id, periodYear: 2026, periodMonth: 9, status: 'ACTIVE' }).returning();
    await db.transaction(async (tx) => submitCollection(tx as never, {
      assignmentId: asg1.id, canId: can1.id, officerId: off.id, nominal: 50000, collectedAt: new Date(2026, 8, 25, 10, 0, 0),
      recordObservation: false,
    }, T0));
    const sPpk = await ensurePpkSubmission(off.id, bR1, 2026, 9);
    ppkSubId = sPpk.id;
    const ppkActor = { userId: uPpk, role: 'PETUGAS', branchId: bR1, districtId: dt9, officerId: off.id };
    await signPpkSubmission(ppkActor, { submissionId: ppkSubId, signaturePng: syntheticSignature().toString('base64'), consent: true, expectedVersion: 1 }, CTX, T0);

    // Legacy branch report remains only for its read-only PDF history test.
    const sBr = await ensureBranchSubmission(bR1, 2026, 9);
    branchSubId = sBr.id;

    // Draft eskalasi untuk ringkasan staf (prepared 25 jam lalu).
    await db.insert(schema.periodDrafts).values({
      periodYear: 2026, periodMonth: 9, branchId: bR1, districtId: dt9, status: 'DRAFT',
      preparedAt: new Date(T0.getTime() - 25 * 3_600_000),
    });

    // R2: PPK FINAL; no follow-up BA ranting-to-MWC step.
    const [can2] = await db.insert(schema.cans).values({ branchId: bR2, ownerName: 'Owner T9-2', ownerWhatsapp: '084000000900', qrCode: 'TEST-QR-T9-C2' }).returning();
    const [asg2] = await db.insert(schema.assignments).values({ officerId: off2.id, canId: can2.id, periodYear: 2026, periodMonth: 9, status: 'ACTIVE' }).returning();
    await db.transaction(async (tx) => submitCollection(tx as never, {
      assignmentId: asg2.id, canId: can2.id, officerId: off2.id, nominal: 40000, collectedAt: new Date(2026, 8, 25, 10, 0, 0),
      recordObservation: false,
    }, T0));
    const sPpk2 = await ensurePpkSubmission(off2.id, bR2, 2026, 9);
    const uKeu2 = await mkUser('keu2-t9@test.com', '084000000908', 'STAF_KEUANGAN', bR2, null);
    const ppkActor2 = { userId: uPpk2, role: 'PETUGAS', branchId: bR2, districtId: dt9, officerId: off2.id };
    const keuActor2 = { userId: uKeu2, role: 'STAF_KEUANGAN', branchId: bR2, districtId: dt9 };
    await signPpkSubmission(ppkActor2, { submissionId: sPpk2.id, signaturePng: TINY_PNG_B64, consent: true }, CTX, T0);
    await countersignPpkSubmission(keuActor2, { submissionId: sPpk2.id, signaturePng: TINY_PNG_B64, consent: true }, CTX, T0);
  });

  afterAll(async () => {
    await deleteMyAuditTrails();
    await withImmutableRulesDisabled(cleanupFixtures);
    await closeDbConnection();
  });

  test('riwayat BA PPK hanya FINAL milik petugas dan urut periode terbaru', async () => {
    const ppk2 = await db.query.officers.findFirst({ where: eq(schema.officers.employeeCode, 'EMP-T9-2') });
    const ppk1 = await db.query.officers.findFirst({ where: eq(schema.officers.employeeCode, 'EMP-T9-1') });
    expect(ppk2).toBeDefined();
    expect(ppk1).toBeDefined();

    const october = await ensurePpkSubmission(ppk2!.id, bR2, 2026, 10);
    const ppk2User = await db.query.users.findFirst({ where: eq(schema.users.email, 'ppk2-t9@test.com') });
    const keu2User = await db.query.users.findFirst({ where: eq(schema.users.email, 'keu2-t9@test.com') });
    expect(ppk2User).toBeDefined();
    expect(keu2User).toBeDefined();
    const ppk2Actor = { userId: ppk2User!.id, role: 'PETUGAS', branchId: bR2, districtId: dt9, officerId: ppk2!.id };
    const keu2Actor = { userId: keu2User!.id, role: 'STAF_KEUANGAN', branchId: bR2, districtId: dt9 };
    await signPpkSubmission(ppk2Actor, {
      submissionId: october.id, signaturePng: TINY_PNG_B64, consent: true,
    }, CTX, T0);
    await countersignPpkSubmission(keu2Actor, {
      submissionId: october.id, signaturePng: TINY_PNG_B64, consent: true,
    }, CTX, T0);

    const history = await listSignedPpkSubmissions(ppk2!.id);
    expect(history.map((item) => item.period)).toEqual(['2026-10', '2026-09']);
    expect(await listSignedPpkSubmissions(ppk1!.id)).toEqual([]);
  });

  test('period-info: batas + countdown deterministik; invalid ditolak', () => {
    const info = getPeriodInfo(2026, 9, new Date(2026, 8, 27, 12, 0, 0));
    expect(info.period).toBe('2026-09');
    expect(info.period_status).toBe('OPEN');
    expect(info.days_to_due).toBe(1);
    expect(info.days_to_lock).toBe(13);
    expect(info.in_tolerance).toBe(false);
    const tol = getPeriodInfo(2026, 9, new Date(2026, 9, 5, 12, 0, 0));
    expect(tol.period_status).toBe('TOLERANCE');
    expect(tol.in_tolerance).toBe(true);
    expect(tol.days_to_due).toBe(0);
    const locked = getPeriodInfo(2026, 9, new Date(2026, 9, 10, 0, 0, 1));
    expect(locked.period_status).toBe('LOCKED');
    expect(locked.days_to_lock).toBe(0);
    expect(() => getPeriodInfo(2026, 13)).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  test('device-token: simpan milik sendiri; kosong/panjang ditolak', async () => {
    const users = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, 'staf-t9@test.com'));
    expect(await saveDeviceToken(users[0].id, 'fcm-token-abc')).toEqual({ saved: true });
    const row = await db.query.users.findFirst({ where: eq(schema.users.id, users[0].id), columns: { fcmToken: true } });
    expect(row?.fcmToken).toBe('fcm-token-abc');
    await expect(saveDeviceToken(users[0].id, '')).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
    await expect(saveDeviceToken('00000000-0000-4000-8000-000000000000', 'x')).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
    });
  });

  test('device-token migration clears ambiguous bindings and keeps unambiguous tokens', async () => {
    const statements = readFileSync(path.resolve(__dirname, '../../database/migrations/0031_gw18_unique_fcm_token.sql'), 'utf8')
      .split('--> statement-breakpoint');
    await db.transaction(async (tx) => {
      // Exercise the real migration on a connection-local fixture, never the users table.
      await tx.execute(sql`CREATE TEMP TABLE users (id integer PRIMARY KEY, fcm_token varchar(255)) ON COMMIT DROP`);
      await tx.execute(sql`SET LOCAL search_path TO pg_temp`);
      await tx.execute(sql`INSERT INTO users VALUES (1, 'shared'), (2, 'shared'), (3, 'unique'), (4, NULL)`);
      for (const statement of statements) await tx.execute(sql.raw(statement));
      const rows = await tx.execute<{ fcm_token: string | null }>(sql`SELECT fcm_token FROM users ORDER BY id`);
      expect(rows.map((row) => row.fcm_token)).toEqual([null, null, 'unique', null]);
      await expect(tx.transaction(async (savepoint) => {
        await savepoint.execute(sql`UPDATE users SET fcm_token = 'unique' WHERE id = 1`);
      })).rejects.toThrow();
    });
  });

  test('device-token: handoff and logout only detach the matching account and installation', async () => {
    const [a, b] = [stafActor.userId, keuActor.userId];
    const token = 'fcm-t9-shared-installation';
    await saveDeviceToken(a, token);
    await expect(removeDeviceToken(b, token)).resolves.toEqual({ removed: false });
    await saveDeviceToken(b, token);
    const owners = () => db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.fcmToken, token));
    expect(await owners()).toEqual([{ id: b }]);
    await expect(removeDeviceToken(a, token)).resolves.toEqual({ removed: false });
    await expect(saveDeviceToken('00000000-0000-4000-8000-000000000000', token)).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
    });
    await expect(removeDeviceToken(b, 'fcm-t9-older-token')).resolves.toEqual({ removed: false });
    expect(await owners()).toEqual([{ id: b }]);
    await expect(removeDeviceToken(b, token)).resolves.toEqual({ removed: true });
    expect(await owners()).toEqual([]);
  });

  test('device-token: concurrent claims for one installation leave one owner', async () => {
    const token = 'fcm-t9-concurrent-installation';
    const ids = [stafActor.userId, keuActor.userId];
    await Promise.all(ids.map((id) => saveDeviceToken(id, token)));
    const rows = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.fcmToken, token));
    expect(rows).toHaveLength(1);
    expect(ids).toContain(rows[0]?.id);
  });

  test('staf ringkasan: scope ranting + eskalasi + progres + countdown K1; peran salah 403', async () => {
    const res = await getStafSummary(stafActor, 2026, 9, T0);
    expect(res.period).toBe('2026-09');
    expect(res.scope).toMatchObject({ kind: 'RANTING', branch_id: bR1 });
    expect(res.drafts).toMatchObject({ pending: 0, escalated: 1, approved: 0 });
    expect(res.ppk.total_count).toBe(1);
    expect(res.ppk.final_count).toBe(0);
    // K1: countdown nyata (T0 = 28 Sep → toleransi, due lewat, kunci 12 hari).
    expect(res.period_status).toBe('TOLERANCE');
    expect(res.in_tolerance).toBe(true);
    expect(res.days_to_due).toBe(0);
    expect(res.days_to_lock).toBe(12);
    await expect(getStafSummary(keuActor, 2026, 9, T0)).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
    await expect(getStafSummary({ userId: 'x', role: 'STAF_PENGUMPULAN', branchId: null, districtId: null }, 2026, 9, T0)).rejects.toMatchObject({
      code: ErrorCode.FORBIDDEN_SCOPE,
    });
  });

  test('keuangan inbox hanya memuat BA PPK yang menunggu tanda tangan Bendahara', async () => {
    const ranting = await getKeuanganInbox(keuActor, 2026, 9);
    expect(ranting.items).toHaveLength(1);
    expect(ranting.items[0]).toMatchObject({
      kind: 'ppk', submission_id: ppkSubId, needs_force: false,
    });

    const mwc = await getKeuanganInbox(keuMwcActor, 2026, 9);
    expect(mwc.items).toEqual([]);
    await expect(getKeuanganInbox(stafActor, 2026, 9)).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
  });

  test('ranting setoran: AR hanya melihat setoran rantingnya (semua status); peran/scope lain 403', async () => {
    const adminR1 = { userId: uAdmR1, role: 'ADMIN_RANTING', branchId: bR1, districtId: dt9 };
    const adminR2 = { userId: uAdmR2, role: 'ADMIN_RANTING', branchId: bR2, districtId: dt9 };

    // R1: setoran PPK_SIGNED (ppkSubId) tampil — daftar AR tidak memfilter status.
    const r1 = await getRantingSetoranList(adminR1, 2026, 9);
    expect(r1.period).toBe('2026-09');
    expect(r1.items.length).toBeGreaterThan(0);
    expect(r1.items.map(i => i.submission_id)).toContain(ppkSubId);
    for (const it of r1.items) {
      expect(it.branch_id).toBe(bR1);
      expect(it.kind).toBe('ppk');
      expect(['DRAFT', 'PPK_SIGNED', 'FINAL']).toContain(it.status);
      expect(typeof it.needs_force).toBe('boolean');
    }

    // R2: setoran FINAL rantingnya juga tampil (inbox SK hanya PPK_SIGNED).
    const r2sub = await db.query.ppkSubmissions.findFirst({
      where: and(
        eq(schema.ppkSubmissions.branchId, bR2),
        eq(schema.ppkSubmissions.periodYear, 2026),
        eq(schema.ppkSubmissions.periodMonth, 9),
      ),
    });
    expect(r2sub).toBeDefined();
    const r2 = await getRantingSetoranList(adminR2, 2026, 9);
    expect(r2.items.length).toBeGreaterThan(0);
    expect(r2.items.map(i => i.submission_id)).toContain(r2sub!.id);
    for (const it of r2.items) {
      expect(it.branch_id).toBe(bR2);
    }

    // Tidak ada id lintas ranting yang bocor ke daftar AR lain.
    expect(r1.items.map(i => i.submission_id)).not.toContain(r2sub!.id);
    expect(r2.items.map(i => i.submission_id)).not.toContain(ppkSubId);

    // AR tanpa scope ranting ditolak; peran lain (SK/Staf/AK) bukan daftar AR.
    await expect(
      getRantingSetoranList({ userId: uAdmR1, role: 'ADMIN_RANTING', branchId: null, districtId: dt9 }, 2026, 9),
    ).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN_SCOPE });
    await expect(getRantingSetoranList(keuActor, 2026, 9)).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
    await expect(getRantingSetoranList(stafActor, 2026, 9)).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
    await expect(getRantingSetoranList(adminKec, 2026, 9)).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
  });

  test('riwayat versi (H3): live + arsip, tanpa pdf_key, urut menanjak', async () => {
    // FINAL-kan R2 dulu (countersign PPK + sign/countersign ranting sudah? belum).
    // R2 masih DRAFT PPK → riwayat cukup 1 entri live; arsip diuji via reopen R1.
    const liveOnly = await listPpkBaVersions(ppkSubId);
    expect(liveOnly.length).toBe(1);
    expect(liveOnly[0]).toMatchObject({ version: 1, status: 'PPK_SIGNED', is_current: true });
    expect(liveOnly[0].verify_url).toContain('/v1/verify/ba?type=ppk');
    expect('pdf_key' in liveOnly[0]).toBe(false);

    // Tanda tangan dekat batas di-render dari byte yang betul-betul tersimpan, bukan PNG mungil pengganti.
    const png = syntheticSignature();
    await countersignPpkSubmission(keuActor, { submissionId: ppkSubId, signaturePng: png.toString('base64'), consent: true, expectedVersion: 1 }, CTX, T0);
    const ba = await getPpkBeritaAcara(keuActor, ppkSubId);
    expect(ba).toMatchObject({ draft_warning: null, signatures: { ppk: { filled: true }, bendahara: { filled: true } } });
    expect(ba.ba_number).toBeTruthy();
    const download = await getBaDownload(keuActor, 'ppk', ppkSubId, CTX);
    expect(download.download_url).toBe('https://signed.test/ba.pdf');
    const stored = jest.mocked(uploadToR2).mock.calls.map(([input]) => input)
      .find(input => input.contentType === 'application/pdf' && input.metadata?.submissionId === ppkSubId);
    expect(stored?.body).toBeDefined();
    expect((await PDFDocument.load(stored!.body)).getPageCount()).toBeGreaterThan(0);
    await reopenPpkSubmission(
      { userId: uAdmR1, role: 'ADMIN_RANTING', branchId: bR1, districtId: dt9 },
      { submissionId: ppkSubId, reason: 'uji riwayat versi arsip T9' }, T0,
    );
    const versions = await listPpkBaVersions(ppkSubId);
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[0]).toMatchObject({ is_current: false, status: 'FINAL' });
    expect(versions[0].pdf_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(versions[1]).toMatchObject({ is_current: true, status: 'DRAFT' });

    const branchVersions = await listBranchBaVersions(branchSubId);
    expect(branchVersions.length).toBeGreaterThanOrEqual(1);
    expect(branchVersions[branchVersions.length - 1].is_current).toBe(true);
  });

  test('inbox keuangan tidak membuat atau menampilkan BA ranting-ke-MWC', async () => {
    await db.delete(schema.branchSubmissions).where(eq(schema.branchSubmissions.id, branchSubId));
    expect(
      await db.query.branchSubmissions.findFirst({ where: eq(schema.branchSubmissions.id, branchSubId) }),
    ).toBeUndefined();

    const inbox = await getKeuanganInbox(keuActor, 2026, 9);
    expect(inbox.items).toEqual([]);
    expect(
      await db.query.branchSubmissions.findFirst({
        where: and(
          eq(schema.branchSubmissions.branchId, bR1),
          eq(schema.branchSubmissions.periodYear, 2026),
          eq(schema.branchSubmissions.periodMonth, 9),
        ),
      }),
    ).toBeUndefined();
  });

  test('keuangan history: hanya FINAL ranting periode tsb; gerbang peran & scope', async () => {
    const keu2 = await db.query.users.findFirst({
      where: eq(schema.users.email, 'keu2-t9@test.com'),
    });
    expect(keu2).toBeDefined();
    const keu2Actor = {
      userId: keu2!.id,
      role: 'STAF_KEUANGAN',
      branchId: bR2,
      districtId: dt9,
    };

    const september = await getKeuanganHistory(keu2Actor, 2026, 9);
    expect(september.period).toBe('2026-09');
    expect(september.items.map(item => item.period)).toEqual(['2026-09']);
    expect(september.items).toHaveLength(1);
    expect(september.items[0]).toMatchObject({officer_name: 'Petugas T9-2'});

    const october = await getKeuanganHistory(keu2Actor, 2026, 10);
    expect(october.items).toHaveLength(1);

    // R1 saat ini DRAFT (di-reopen di test riwayat versi) → arsip R1 kosong.
    const rantingR1 = await getKeuanganHistory(keuActor, 2026, 9);
    expect(rantingR1.items).toEqual([]);

    // Peran salah / akun tanpa scope ranting.
    await expect(getKeuanganHistory(stafActor, 2026, 9)).rejects.toMatchObject({
      code: ErrorCode.FORBIDDEN,
    });
    await expect(getKeuanganHistory(keuMwcActor, 2026, 9)).rejects.toMatchObject({
      code: ErrorCode.FORBIDDEN_SCOPE,
    });
  });
});
