/**
 * POST /v1/mobile/assignments/:id/reopen — buka kembali tugas UNCOLLECTED
 * pada periode operasional berjalan (keputusan produk 2026-10-25):
 *   - happy path: UNCOLLECTED → ACTIVE, completedAt kosong, notes bertanda
 *     reopen, skipReasonCode dipertahankan sebagai riwayat;
 *   - tolak tugas milik petugas lain (403);
 *   - tolak status selain UNCOLLECTED (409);
 *   - tolak periode yang sudah lewat (409 PERIOD_CLOSED);
 *   - reopen kedua pada tugas yang sama ditolak (409).
 */
import { randomUUID } from 'crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, inArray, or, sql } from 'drizzle-orm';
import { getApp, closeApp } from './helpers/app-helper';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { currentOperationalPeriod } from '../../utils/operationalTimeZone';
import { lockPpkSubmissionIdentity } from '../../services/ppkSubmissionLock';

jest.mock('../../services/r2', () => ({
  uploadToR2: jest.fn(async ({ key }: { key: string }) => ({ success: true, key })),
  deleteFromR2: jest.fn(async () => true),
}));
jest.mock('../../services/notifications', () => ({
  ...jest.requireActual('../../services/notifications'),
  notifyPpkFinal: jest.fn(async () => undefined),
}));

const { syntheticSignature }: { syntheticSignature: () => Buffer } = require('../../../../pwa/test/signature-fixture.cjs');

const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();

const OP = currentOperationalPeriod();
// Periode lampau yang pasti sudah lewat — untuk uji guard periode.
const PAST = { year: 2020, month: 1 };

const IDS = {
  district: randomUUID(),
  branch: randomUUID(),
  dukuh: randomUUID(),
  officerUser: randomUUID(),
  otherUser: randomUUID(),
  financeUser: randomUUID(),
  officer: randomUUID(),
  officerOther: randomUUID(),
  canCurrent: randomUUID(),
  canOtherOfficer: randomUUID(),
  canActive: randomUUID(),
  canPast: randomUUID(),
};

let token = '';
let otherToken = '';
let financeToken = '';
const auditUserIds = [IDS.officerUser, IDS.otherUser, IDS.financeUser];

async function waitForPpkLockQueue(holderPid: number, expected: number) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const [row] = await db.execute<{ count: number }>(sql`
      select count(*)::int as count
      from pg_locks holder join pg_locks waiter
        on (waiter.database, waiter.classid, waiter.objid, waiter.objsubid)
         = (holder.database, holder.classid, holder.objid, holder.objsubid)
      where holder.pid = ${holderPid} and holder.locktype = 'advisory' and holder.granted
        and waiter.locktype = 'advisory' and not waiter.granted
    `);
    if (row.count >= expected) return;
    await delay(20);
  }
  throw new Error(`Expected ${expected} real HTTP requests queued on the PPK identity lock`);
}

async function insertUncollectedAssignment(canId: string, officerId: string, period: { year: number; month: number }) {
  await db.insert(schema.assignments).values({
    canId,
    officerId,
    periodYear: period.year,
    periodMonth: period.month,
    status: 'UNCOLLECTED',
    skipReasonCode: 'OWNER_ABSENT',
    notes: null,
    completedAt: new Date(),
  });
}

describe('POST /mobile/assignments/:id/reopen', () => {
  beforeAll(async () => {
    const app = await getApp();

    await db.insert(schema.districts).values({
      id: IDS.district,
      code: `ROR${TAG}`,
      name: 'Kecamatan Reopen',
      regionCode: '37',
    });
    await db.insert(schema.branches).values({
      id: IDS.branch,
      districtId: IDS.district,
      code: `ROB${TAG}`,
      name: 'Ranting Reopen',
    });
    await db.insert(schema.dukuhs).values({
      id: IDS.dukuh,
      branchId: IDS.branch,
      name: 'Dukuh Reopen',
    });
    await db.insert(schema.users).values([
      {
        id: IDS.officerUser,
        email: `ro.officer.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Petugas Reopen',
        phone: `6288801${TAG}`,
        role: 'PETUGAS',
        districtId: IDS.district,
        branchId: IDS.branch,
      },
      {
        id: IDS.otherUser,
        email: `ro.other.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Petugas Lain',
        phone: `6288802${TAG}`,
        role: 'PETUGAS',
        districtId: IDS.district,
        branchId: IDS.branch,
      },
      {
        id: IDS.financeUser, email: `ro.finance.${TAG}@example.test`, passwordHash: 'x',
        fullName: 'Bendahara Reopen', phone: `6288803${TAG}`, role: 'STAF_KEUANGAN',
        districtId: IDS.district, branchId: IDS.branch,
      },
    ]);
    await db.insert(schema.officers).values([
      {
        id: IDS.officer,
        userId: IDS.officerUser,
        employeeCode: `RO${TAG}`,
        fullName: 'Petugas Reopen',
        phone: `6288801${TAG}`,
        districtId: IDS.district,
        branchId: IDS.branch,
        dukuhId: IDS.dukuh,
        isActive: true,
      },
      {
        id: IDS.officerOther,
        userId: IDS.otherUser,
        employeeCode: `RP${TAG}`,
        fullName: 'Petugas Lain',
        phone: `6288802${TAG}`,
        districtId: IDS.district,
        branchId: IDS.branch,
        dukuhId: IDS.dukuh,
        isActive: true,
      },
    ]);
    await db.insert(schema.cans).values([
      {
        id: IDS.canCurrent,
        branchId: IDS.branch,
        dukuhId: IDS.dukuh,
        ownerName: 'Warga Reopen 1',
        ownerWhatsapp: `6289901${TAG}`,
        rt: '001',
        rw: '001',
        condition: 'AKTIF',
        isActive: true,
      },
      {
        id: IDS.canOtherOfficer,
        branchId: IDS.branch,
        dukuhId: IDS.dukuh,
        ownerName: 'Warga Reopen 2',
        ownerWhatsapp: `6289902${TAG}`,
        rt: '001',
        rw: '001',
        condition: 'AKTIF',
        isActive: true,
      },
      {
        id: IDS.canActive,
        branchId: IDS.branch,
        dukuhId: IDS.dukuh,
        ownerName: 'Warga Reopen 3',
        ownerWhatsapp: `6289903${TAG}`,
        rt: '001',
        rw: '001',
        condition: 'AKTIF',
        isActive: true,
      },
      {
        id: IDS.canPast,
        branchId: IDS.branch,
        dukuhId: IDS.dukuh,
        ownerName: 'Warga Reopen 4',
        ownerWhatsapp: `6289904${TAG}`,
        rt: '001',
        rw: '001',
        condition: 'AKTIF',
        isActive: true,
      },
    ]);

    // Tugas UNCOLLECTED milik petugas utama pada periode berjalan.
    await insertUncollectedAssignment(IDS.canCurrent, IDS.officer, OP);
    // Tugas UNCOLLECTED milik petugas lain (uji kepemilikan).
    await insertUncollectedAssignment(IDS.canOtherOfficer, IDS.officerOther, OP);
    // Tugas masih ACTIVE (uji penolakan status).
    await db.insert(schema.assignments).values({
      canId: IDS.canActive,
      officerId: IDS.officer,
      periodYear: OP.year,
      periodMonth: OP.month,
      status: 'ACTIVE',
    });
    // Tugas UNCOLLECTED periode lampau (uji guard periode).
    await insertUncollectedAssignment(IDS.canPast, IDS.officer, PAST);

    const jwtPayload = {
      userId: IDS.officerUser,
      role: 'PETUGAS',
      branchId: IDS.branch,
      districtId: IDS.district,
      officerId: IDS.officer,
    };
    token = app.jwt.sign(jwtPayload);
    otherToken = app.jwt.sign({ ...jwtPayload, userId: IDS.otherUser, officerId: IDS.officerOther });
    financeToken = app.jwt.sign({ userId: IDS.financeUser, role: 'STAF_KEUANGAN', branchId: IDS.branch, districtId: IDS.district });
  });

  afterAll(async () => {
    await db.delete(schema.activityLogs).where(
      or(
        inArray(schema.activityLogs.userId, auditUserIds),
        inArray(schema.activityLogs.officerId, [IDS.officer, IDS.officerOther]),
      ),
    );
    await db.delete(schema.assignments).where(
      inArray(schema.assignments.canId, [
        IDS.canCurrent,
        IDS.canOtherOfficer,
        IDS.canActive,
        IDS.canPast,
      ]),
    );
    await db.delete(schema.cans).where(
      inArray(schema.cans.id, [IDS.canCurrent, IDS.canOtherOfficer, IDS.canActive, IDS.canPast]),
    );
    // Hapus ulang log audit tepat sebelum officers: hook onResponse bisa
    // mendarat sesudah pembersihan pertama dan mengunci delete officers
    // (FK activity_logs_officer_id — Flake CI 2026-10-27).
    await db.delete(schema.activityLogs).where(
      or(
        inArray(schema.activityLogs.userId, auditUserIds),
        inArray(schema.activityLogs.officerId, [IDS.officer, IDS.officerOther]),
      ),
    );
    await db.delete(schema.officers).where(inArray(schema.officers.id, [IDS.officer, IDS.officerOther]));
    await db.delete(schema.users).where(inArray(schema.users.id, auditUserIds));
    await db.delete(schema.baCounters).where(eq(schema.baCounters.scopeId, IDS.branch));
    await db.delete(schema.dukuhs).where(eq(schema.dukuhs.id, IDS.dukuh));
    await db.delete(schema.branches).where(eq(schema.branches.id, IDS.branch));
    await db.delete(schema.districts).where(eq(schema.districts.id, IDS.district));
    await closeApp();
  });

  it('happy path: UNCOLLECTED periode berjalan → ACTIVE, completedAt kosong, notes bertanda, alasan dipertahankan', async () => {
    const app = await getApp();
    let assignmentId: string | undefined;
    const row = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canCurrent) });
    assignmentId = row?.id;
    expect(assignmentId).toBeDefined();

    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/assignments/${assignmentId}/reopen`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.status).toBe('ACTIVE');

    const after = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, assignmentId!) });
    expect(after?.status).toBe('ACTIVE');
    expect(after?.completedAt).toBeNull();
    expect(after?.skipReasonCode).toBe('OWNER_ABSENT');
    expect(after?.notes).toContain('Diaktifkan kembali oleh petugas');
  });

  it('tolak tugas milik petugas lain (403)', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({
      where: eq(schema.assignments.canId, IDS.canOtherOfficer),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/assignments/${row?.id}/reopen`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('ASSIGNMENT_INVALID');
  });

  it('status rekonsiliasi hanya untuk pemilik, dan reopen menolak revisi lama', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canOtherOfficer) });
    if (!row) throw new Error('Fixture tugas tidak tersedia');
    const assignment = `/v1/mobile/assignments/${row.id}`;
    const headers = { authorization: `Bearer ${otherToken}` };
    const denied = await app.inject({ method: 'GET', url: `${assignment}/field-state`, headers: { authorization: `Bearer ${token}` } });
    expect(denied.statusCode).toBe(403);
    const state = await app.inject({ method: 'GET', url: `${assignment}/field-state`, headers });
    expect(state.statusCode).toBe(200);
    expect(state.headers['cache-control']).toBe('no-store');
    expect(state.json().data).toEqual({ id: row.id, status: 'UNCOLLECTED', updated_at: row.updatedAt.toISOString(), skip_operation_id: null });
    const stale = await app.inject({ method: 'POST', url: `${assignment}/reopen`, headers,
      payload: { assignment_updated_at: '2020-01-01T00:00:00.000Z' } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('ASSIGNMENT_CHANGED');
  });

  it('detail dan status usulan dibatasi ke petugas dan wilayah, tanpa cache, dengan versi penjemputan terbaru', async () => {
    const app = await getApp();
    const active = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canActive) });
    const inactive = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canPast) });
    if (!active || !inactive) throw new Error('Fixture tugas tidak tersedia');
    const [earlier] = await db.insert(schema.assignments).values({ canId: IDS.canActive, officerId: IDS.officer,
      periodYear: PAST.year, periodMonth: PAST.month, status: 'COMPLETED' }).returning();
    const collectedAt = new Date('2020-01-21T05:00:00Z');
    try {
      await db.insert(schema.collections).values([
        { nominal: 1000n, submitSequence: 1, collectedAt },
        { nominal: 2000n, submitSequence: 2, collectedAt },
      ].map(row => ({ ...row, canId: active.canId, assignmentId: earlier.id, officerId: IDS.officer, syncStatus: 'COMPLETED' as const })));
      await db.insert(schema.canConditionProposals).values({ canId: active.canId, fromCondition: 'AKTIF', toCondition: 'NON_AKTIF',
        triggerSource: 'MANUAL', reasonCode: 'TEST', status: 'PENDING' });
      const read = (id: string, route: string, auth = token) => app.inject({
        method: 'GET', url: `/v1/mobile/assignments/${id}/${route}`, headers: { authorization: `Bearer ${auth}` },
      });
      const wrongBranch = app.jwt.sign({ userId: IDS.officerUser, officerId: IDS.officer,
        role: 'PETUGAS', districtId: IDS.district, branchId: randomUUID() });
      expect((await read(active.id, 'can-details', otherToken)).statusCode).toBe(404);
      expect((await read(active.id, 'can-details', wrongBranch)).statusCode).toBe(403);
      expect((await read(inactive.id, 'can-details')).statusCode).toBe(404);
      const detail = await read(active.id, 'can-details');
      expect(detail.statusCode).toBe(200);
      expect(detail.headers['cache-control']).toBe('no-store');
      expect(detail.json().data).toMatchObject({ assignment_id: active.id, can_id: active.canId,
        last_collection: { nominal: 2000, date: collectedAt.toISOString() } });
      expect((await read(active.id, 'proposal-status', otherToken)).statusCode).toBe(403);
      expect((await read(active.id, 'proposal-status', wrongBranch)).statusCode).toBe(403);
      const proposal = await read(active.id, 'proposal-status');
      expect(proposal.statusCode).toBe(200);
      expect(proposal.headers['cache-control']).toBe('no-store');
      expect(proposal.json().data).toMatchObject({ assignment_id: active.id, can_id: active.canId,
        proposal: { status: 'PENDING', from_condition: 'AKTIF', to_condition: 'NON_AKTIF' } });
    } finally {
      await db.transaction(async tx => {
        await tx.execute(sql`ALTER TABLE collections DISABLE RULE disable_delete_koleksi`);
        await tx.delete(schema.collections).where(eq(schema.collections.assignmentId, earlier.id));
        await tx.execute(sql`ALTER TABLE collections ENABLE RULE disable_delete_koleksi`);
      });
      await db.delete(schema.assignments).where(eq(schema.assignments.id, earlier.id));
      await db.delete(schema.canConditionProposals).where(eq(schema.canConditionProposals.canId, active.canId));
    }
  });

  it('tolak tugas yang masih ACTIVE (409)', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({
      where: eq(schema.assignments.canId, IDS.canActive),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/assignments/${row?.id}/reopen`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ASSIGNMENT_NOT_REOPENABLE');
  });

  it('menolak reopen di luar periode aksi (409 PERIOD_CLOSED)', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({
      where: eq(schema.assignments.canId, IDS.canPast),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/assignments/${row?.id}/reopen`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('PERIOD_CLOSED');
    expect((await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canPast) }))?.status).toBe('UNCOLLECTED');
  });

  it('reopen kedua pada tugas yang sama ditolak (409)', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({
      where: eq(schema.assignments.canId, IDS.canCurrent),
    });
    expect(row?.status).toBe('ACTIVE');

    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/assignments/${row?.id}/reopen`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ASSIGNMENT_NOT_REOPENABLE');
  });

  it('skip offline: scope, revisi, replay identik dan penolakan setelah reopen; APK lama tetap bisa skip', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canActive) });
    if (!row) throw new Error('Fixture tugas aktif tidak tersedia');
    const assignment = `/v1/mobile/assignments/${row.id}`;
    const headers = { authorization: `Bearer ${token}` };
    const payload = {
      operation_id: randomUUID(), assignment_updated_at: row.updatedAt.toISOString(),
      reason_code: 'OWNER_ABSENT', notes: 'Dicatat tanpa koneksi',
    };
    const submit = (input = payload, auth = headers) => app.inject({
      method: 'POST', url: `${assignment}/skip`, headers: auth, payload: input,
    });
    expect((await submit(payload, { authorization: `Bearer ${otherToken}` })).statusCode).toBe(403);
    expect((await submit({ ...payload, assignment_updated_at: '2025-01-01T00:00:00.000Z' })).statusCode).toBe(409);
    const results = await Promise.all([submit(), submit()]);
    for (const response of results) {
      expect(response.statusCode).toBe(200);
      expect(response.json().data).toMatchObject({
        id: row.id, status: 'UNCOLLECTED', operation_id: payload.operation_id, reason_code: payload.reason_code,
      });
    }
    const committed = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, row.id) });
    expect(committed).toMatchObject({ status: 'UNCOLLECTED', skipOperationId: payload.operation_id,
      skipBaseRevision: payload.assignment_updated_at, notes: payload.notes });
    expect((await submit()).statusCode).toBe(200);
    expect((await submit({ ...payload, notes: 'Payload berbeda' })).statusCode).toBe(409);
    const afterReplay = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, row.id) });
    expect(afterReplay?.updatedAt).toEqual(committed?.updatedAt);
    expect(afterReplay?.completedAt).toEqual(committed?.completedAt);

    expect((await app.inject({ method: 'POST', url: `${assignment}/reopen`, headers })).statusCode).toBe(200);
    expect((await submit()).statusCode).toBe(409);
    expect((await db.query.assignments.findFirst({ where: eq(schema.assignments.id, row.id) }))?.status).toBe('ACTIVE');
    const legacy = await app.inject({ method: 'POST', url: `${assignment}/skip`, headers, payload: {} });
    expect(legacy.statusCode).toBe(200);
    expect(legacy.json().data).toMatchObject({ id: row.id, status: 'UNCOLLECTED', reason_code: 'OTHER' });
    expect(legacy.json().data).not.toHaveProperty('operation_id');
  });

  it('skip offline tidak menutup tugas dari periode yang tidak lagi ditampilkan', async () => {
    const app = await getApp();
    const [old] = await db.update(schema.assignments).set({ status: 'ACTIVE', updatedAt: new Date() })
      .where(eq(schema.assignments.canId, IDS.canPast)).returning();
    if (!old) throw new Error('Fixture periode lama tidak tersedia');
    const response = await app.inject({
      method: 'POST', url: `/v1/mobile/assignments/${old.id}/skip`,
      headers: { authorization: `Bearer ${token}` },
      payload: { operation_id: randomUUID(), assignment_updated_at: old.updatedAt.toISOString(), reason_code: 'OWNER_ABSENT' },
    });
    expect(response.statusCode).toBe(409);
    expect((await db.query.assignments.findFirst({ where: eq(schema.assignments.id, old.id) }))?.status).toBe('ACTIVE');
  });

  it.each(['?year=2020', '?year=2020&month=1x', '?year=2020&month=0', '?year=2020&year=2021&month=1'])('menolak parameter penutupan cacat: %s', async (query) => {
    const app = await getApp();
    const res = await app.inject({ method: 'POST', url: `/v1/mobile/periods/complete${query}`, headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('menolak penutupan eksplisit di luar periode aksi', async () => {
    const app = await getApp();
    const res = await app.inject({ method: 'POST', url: `/v1/mobile/periods/complete?year=${PAST.year}&month=${PAST.month}`, headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('PERIOD_CLOSED');
  });

  it('setoran FINAL mengunci reopen dan mengembalikan 409 saat penutupan menyentuhnya', async () => {
    const app = await getApp();
    const headers = { authorization: `Bearer ${token}` };
    const row = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canActive) });
    const older = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canPast) });
    if (!row || !older) throw new Error('Fixture tugas tidak tersedia');
    const submissions = await db.insert(schema.ppkSubmissions).values([OP, PAST].map(period => ({
      officerId: IDS.officer, branchId: IDS.branch,
      periodYear: period.year, periodMonth: period.month, status: 'FINAL' as const,
    }))).returning({ id: schema.ppkSubmissions.id });
    try {
      const reopen = await app.inject({ method: 'POST', url: `/v1/mobile/assignments/${row.id}/reopen`, headers });
      expect(reopen.statusCode).toBe(409);
      expect(reopen.json().error.code).toBe('QR_ALREADY_SUBMITTED');
      const close = await app.inject({ method: 'POST', url: `/v1/mobile/periods/complete?year=${OP.year}&month=${OP.month}`, headers });
      expect(close.statusCode).toBe(409);
      expect(close.json().error.code).toBe('QR_ALREADY_SUBMITTED');
      expect((await db.query.assignments.findFirst({ where: eq(schema.assignments.id, older.id) }))?.status).toBe('ACTIVE');
    } finally {
      await db.delete(schema.ppkSubmissions).where(inArray(schema.ppkSubmissions.id, submissions.map(sub => sub.id)));
    }
  });

  it('skip dan tutup periode bersaing tanpa mencatat penutupan ganda', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canCurrent) });
    if (!row) throw new Error('Fixture tugas tidak tersedia');
    const headers = { authorization: `Bearer ${token}` };
    const [skip, close] = await Promise.all([
      app.inject({ method: 'POST', url: `/v1/mobile/assignments/${row.id}/skip`, headers, payload: { reason_code: 'OWNER_ABSENT' } }),
      app.inject({ method: 'POST', url: `/v1/mobile/periods/complete?year=${OP.year}&month=${OP.month}`, headers }),
    ]);
    expect(close.statusCode).toBe(200);
    expect([200, 403, 409]).toContain(skip.statusCode);
    expect(close.json().data).toMatchObject({ skipped_count: skip.statusCode === 200 ? 0 : 1, expired_closed_count: 1 });
    expect((await db.query.assignments.findFirst({ where: eq(schema.assignments.id, row.id) }))?.status).toBe('UNCOLLECTED');
  });

  it('skip → reopen → tutup periode: riwayat resmi tidak mewarisi identitas skip lama', async () => {
    const app = await getApp();
    const headers = { authorization: `Bearer ${token}` };
    const row = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canCurrent) });
    if (!row) throw new Error('Fixture tugas tidak tersedia');
    const assignment = `/v1/mobile/assignments/${row.id}`;
    const post = (url: string, payload?: object) => app.inject({ method: 'POST', url, headers, payload });
    const state = async () => (await app.inject({ method: 'GET', url: `${assignment}/field-state`, headers })).json().data;
    expect((await post(`${assignment}/reopen`, { assignment_updated_at: row.updatedAt.toISOString() })).statusCode).toBe(200);
    const old = { assignment_updated_at: (await state()).updated_at, operation_id: randomUUID(),
      reason_code: 'OWNER_ABSENT', notes: 'Catatan skip sebelumnya' };
    expect((await post(`${assignment}/skip`, old)).statusCode).toBe(200);
    expect(await state()).toMatchObject({ status: 'UNCOLLECTED', skip_operation_id: old.operation_id });
    expect((await post(`${assignment}/reopen`, { assignment_updated_at: (await state()).updated_at })).statusCode).toBe(200);
    expect((await post(`/v1/mobile/periods/complete?year=${OP.year}&month=${OP.month}`)).statusCode).toBe(200);

    expect(await state()).toMatchObject({ status: 'UNCOLLECTED', skip_operation_id: null });
    const history = await app.inject({ method: 'GET', url: '/v1/mobile/tasks?status=UNCOLLECTED', headers });
    expect(history.statusCode).toBe(200);
    expect(history.json().data.items).toContainEqual(expect.objectContaining({
      id: row.id, status: 'UNCOLLECTED', skip_reason_code: null, skip_operation_id: null,
    }));
    const replay = await post(`${assignment}/skip`, old);
    expect(replay.statusCode).toBe(409);
    const saved = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, row.id) });
    expect(saved).toMatchObject({ status: 'UNCOLLECTED', skipReasonCode: null, skipOperationId: null, skipBaseRevision: null });
    expect(saved?.notes).toContain(old.notes);
  });

  it.each(['countersign', 'reopen'] as const)('serializes actual countersign and reopen endpoints: %s queues first', async first => {
    const app = await getApp();
    const [assignment] = await db.update(schema.assignments).set({ status: 'UNCOLLECTED', updatedAt: new Date() })
      .where(eq(schema.assignments.canId, IDS.canOtherOfficer)).returning();
    const [submission] = await db.insert(schema.ppkSubmissions).values({
      officerId: IDS.officerOther, branchId: IDS.branch, periodYear: OP.year, periodMonth: OP.month,
      status: 'PPK_SIGNED', ppkSignerId: IDS.otherUser, ppkSignedAt: new Date(),
    }).returning();
    const signature = syntheticSignature().toString('base64');
    const reopen = async () => app.inject({ method: 'POST', url: `/v1/mobile/assignments/${assignment.id}/reopen`,
      headers: { authorization: `Bearer ${otherToken}` }, payload: { assignment_updated_at: assignment.updatedAt.toISOString() } });
    const countersign = async () => app.inject({ method: 'POST', url: `/v1/mobile/submissions/${submission.id}/countersign`,
      headers: { authorization: `Bearer ${financeToken}` }, payload: { signature_png: signature, consent: true, expected_version: submission.version } });
    const requests = { reopen, countersign };
    const inflight: Promise<Awaited<ReturnType<typeof reopen>>>[] = [];
    const second = first === 'reopen' ? 'countersign' : 'reopen';
    try {
      // Queue both real requests behind a third connection; inspect PostgreSQL
      // waiters before releasing the lock instead of relying on timing sleeps.
      await db.transaction(async tx => {
        const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        await lockPpkSubmissionIdentity(tx, IDS.officerOther, OP.year, OP.month);
        inflight.push(requests[first]());
        await waitForPpkLockQueue(pid, 1);
        inflight.push(requests[second]());
        await waitForPpkLockQueue(pid, 2);
      });
      const [earlier, later] = await Promise.all(inflight);
      const result = { [first]: earlier, [second]: later };
      expect(result.countersign.statusCode).toBe(200);
      const [stored] = await db.select().from(schema.ppkSubmissions).where(eq(schema.ppkSubmissions.id, submission.id));
      const [task] = await db.select().from(schema.assignments).where(eq(schema.assignments.id, assignment.id));
      if (first === 'countersign') {
        expect(result.countersign.json().data).toMatchObject({ status: 'FINAL', needs_force: false, active_left: 0 });
        expect(result.reopen.statusCode).toBe(409);
        expect(result.reopen.json().error.code).toBe('QR_ALREADY_SUBMITTED');
        expect([stored.status, task.status]).toEqual(['FINAL', 'UNCOLLECTED']);
      } else {
        expect(result.reopen.statusCode).toBe(200);
        expect(result.countersign.json().data).toMatchObject({ status: 'PPK_SIGNED', needs_force: true, active_left: 1 });
        expect([stored.status, task.status]).toEqual(['PPK_SIGNED', 'ACTIVE']);
      }
    } finally {
      await Promise.allSettled(inflight);
      await db.delete(schema.ppkSubmissions).where(eq(schema.ppkSubmissions.id, submission.id));
    }
  });

  it('rejects a stale offline visit from device A, replays device B ACKs, and accepts a new visit after reopen', async () => {
    const app = await getApp();
    const headers = { authorization: `Bearer ${otherToken}` };
    const canId = IDS.canOtherOfficer;
    await db.update(schema.cans).set({ condition: 'NON_AKTIF', lifecycleStatus: 'NON_AKTIF' }).where(eq(schema.cans.id, canId));
    const [task] = await db.update(schema.assignments).set({ status: 'ACTIVE', kind: 'VISIT' })
      .where(eq(schema.assignments.canId, canId)).returning();
    const first = randomUUID();
    const second = randomUUID();
    const staleId = randomUUID();
    const pendingA = { assignment_id: task.id, offline_id: staleId, visited_at: new Date().toISOString(),
      outcome: 'TIDAK_DIKUNJUNGI', assignment_updated_at: task.updatedAt.toISOString() };
    const submittedB = { ...pendingA, offline_id: first };
    const record = (payload: object) => app.inject({ method: 'POST', url: `/v1/mobile/cans/${canId}/visits`, headers, payload });
    try {
      const firstCommit = await record(submittedB);
      expect(firstCommit.statusCode).toBe(201);
      const getTask = async () => (await app.inject({ method: 'GET', url: `/v1/mobile/assignments/${task.id}/field-state`, headers })).json().data;
      const before = await getTask();
      expect(before.status).toBe('UNCOLLECTED');
      const reopen = await app.inject({ method: 'POST', url: `/v1/mobile/assignments/${task.id}/reopen`, headers,
        payload: { assignment_updated_at: before.updated_at } });
      expect(reopen.statusCode).toBe(200);
      const active = await getTask();
      const stale = await record(pendingA);
      expect(stale.statusCode).toBe(409);
      expect(stale.json().error.code).toBe('VISIT_ASSIGNMENT_CHANGED');
      const staleIsi = await app.inject({ method: 'POST', url: '/v1/mobile/collections', headers, payload: {
        assignment_id: task.id, can_id: canId, offline_id: staleId, collected_at: pendingA.visited_at,
        assignment_updated_at: pendingA.assignment_updated_at, nominal: 1000,
        physical_condition: 'BAIK', visit_outcome: 'ISI', result_outcome: 'BERISI',
      } });
      expect(staleIsi.statusCode).toBe(409);
      expect(staleIsi.json().error.code).toBe('VISIT_ASSIGNMENT_CHANGED');
      const legacyIsi = await app.inject({ method: 'POST', url: '/v1/mobile/collections', headers, payload: {
        assignment_id: task.id, can_id: canId, offline_id: staleId, collected_at: pendingA.visited_at,
        nominal: 1000, physical_condition: 'BAIK', visit_outcome: 'ISI', result_outcome: 'BERISI',
      } });
      expect(legacyIsi.statusCode).toBe(409);
      expect(legacyIsi.json().error.code).toBe('VISIT_REVISION_REQUIRED');
      const legacy = await record({ ...pendingA, assignment_updated_at: undefined });
      expect(legacy.statusCode).toBe(409);
      expect(legacy.json().error.code).toBe('VISIT_REVISION_REQUIRED');
      expect((await record({ ...pendingA, assignment_updated_at: undefined, replay_only: true })).json().error.code).toBe('VISIT_REVISION_REQUIRED');
      for (const retry of [submittedB, { ...submittedB, assignment_updated_at: undefined }, { ...submittedB, assignment_updated_at: undefined, replay_only: true }]) {
        const replay = await record(retry);
        expect(replay.statusCode).toBe(200);
        expect(replay.json().data.id).toBe(firstCommit.json().data.id);
      }
      expect(await getTask()).toEqual(active);
      const list = await app.inject({ method: 'GET', url: `/v1/mobile/tasks?status=ACTIVE&year=${OP.year}&month=${OP.month}`, headers });
      expect(list.json().data.items).toContainEqual(expect.objectContaining({ id: task.id, kind: 'VISIT', is_active: true, status: 'ACTIVE' }));
      const fresh = { ...submittedB, offline_id: second, visited_at: new Date().toISOString(), outcome: 'KOSONG', assignment_updated_at: active.updated_at };
      if (process.env.PWA_BASE_SOURCE_DIR) {
        const appUrl = await app.listen({ host: '127.0.0.1', port: 0 });
        const asVisit = ({ outcome, offline_id, visited_at, assignment_updated_at }: typeof pendingA, account: string) => ({
          account, can_id: canId, assignment_id: task.id, period: `${OP.year}-${String(OP.month).padStart(2, '0')}`,
          owner_name: 'Synthetic', offline_id, visited_at, assignment_updated_at, outcome, protocol_version: 1, state: 'queued',
        });
        const { stdout } = await promisify(execFile)(process.execPath, ['../pwa/test/visit-bundle-compat.mjs'], {
          timeout: 15000,
          env: { ...process.env, PWA_VISIT_COMPAT: JSON.stringify({
            appUrl, token: otherToken, oldSource: process.env.PWA_BASE_SOURCE_DIR,
            stale: asVisit(pendingA, 'device-a'), acknowledged: asVisit(submittedB, 'device-b'), fresh: asVisit(fresh, 'current'),
          }) },
        });
        expect(stdout).toContain('1922b49/new sync bundles, IndexedDB v5 and PostgreSQL compatibility verified');
        console.info(stdout.trim());
      } else {
        expect((await record(fresh)).statusCode).toBe(201);
        expect((await record(fresh)).statusCode).toBe(200);
      }
      expect(await db.$count(schema.canVisits, eq(schema.canVisits.offlineId, staleId))).toBe(0);
      const history = await app.inject({ method: 'GET', url: '/v1/mobile/visits?exclude_collected=true', headers });
      expect(history.json().data.items).toEqual(expect.arrayContaining([
        expect.objectContaining({ offline_id: first, assignment_id: task.id, outcome: 'TIDAK_DIKUNJUNGI' }),
        expect.objectContaining({ offline_id: second, assignment_id: task.id, outcome: 'KOSONG' }),
      ]));
    } finally {
      await db.delete(schema.canVisits).where(inArray(schema.canVisits.offlineId, [first, second, staleId]));
    }
  });

  it('ISI, DIKEMBALIKAN and period completion do not form a three-request lock cycle', async () => {
    const app = await getApp();
    const headers = { authorization: `Bearer ${otherToken}` };
    const canId = IDS.canOtherOfficer;
    await db.update(schema.cans).set({ condition: 'NON_AKTIF', lifecycleStatus: 'NON_AKTIF' }).where(eq(schema.cans.id, canId));
    const [current] = await db.update(schema.assignments).set({ status: 'ACTIVE', kind: 'VISIT' })
      .where(eq(schema.assignments.canId, canId)).returning();
    const [older] = await db.insert(schema.assignments).values({ canId, officerId: IDS.officerOther,
      periodYear: PAST.year, periodMonth: PAST.month, status: 'ACTIVE' }).returning();
    const isiId = randomUUID();
    const returnId = randomUUID();
    const isi = async () => app.inject({ method: 'POST', url: '/v1/mobile/collections', headers,
      payload: { assignment_id: current.id, can_id: canId, offline_id: isiId, collected_at: new Date().toISOString(),
        assignment_updated_at: current.updatedAt.toISOString(), nominal: 1000, physical_condition: 'BAIK',
        visit_outcome: 'ISI', result_outcome: 'BERISI' } });
    const returned = async () => app.inject({ method: 'POST', url: `/v1/mobile/cans/${canId}/visits`, headers,
      payload: { assignment_id: current.id, offline_id: returnId, visited_at: new Date().toISOString(),
        assignment_updated_at: current.updatedAt.toISOString(), outcome: 'DIKEMBALIKAN' } });
    const close = async () => app.inject({ method: 'POST', url: `/v1/mobile/periods/complete?year=${OP.year}&month=${OP.month}`, headers });
    const requests: Promise<Awaited<ReturnType<typeof isi>>>[] = [];
    async function waitOnCan(holderPid: number, previousPid = holderPid) {
      for (let attempt = 0; attempt < 150; ++attempt) {
        const [row] = await db.execute<{ pid: number }>(sql`
          select pid from pg_stat_activity
          where pid <> ${previousPid} and wait_event_type = 'Lock' and query like '%"cans"%'
            and (${holderPid} = any(pg_blocking_pids(pid)) or ${previousPid} = any(pg_blocking_pids(pid)))
        `);
        if (row) return row.pid;
        await delay(20);
      }
      throw new Error('Expected a real HTTP worker waiting for the can row');
    }
    try {
      await db.transaction(async tx => {
        const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        await tx.select().from(schema.cans).where(eq(schema.cans.id, canId)).for('update');
        requests.push(isi());
        const isiPid = await waitOnCan(pid);
        requests.push(returned());
        await waitOnCan(pid, isiPid);
        // Both writes are in flight and unable to get the can. If ISI had
        // already locked its assignment, period close could not finish here.
        const finishing = close();
        requests.push(finishing);
        const timeout = new AbortController();
        try {
          const completion = await Promise.race([finishing, delay(3000, null, { signal: timeout.signal })]);
          expect(completion?.statusCode).toBe(200);
          expect(completion?.json().data).toMatchObject({ skipped_count: 1, expired_closed_count: 1 });
        } finally { timeout.abort(); }
      });
      const [filled, returnedLate] = await Promise.all(requests);
      expect(filled.statusCode).toBe(403);
      expect(filled.json().error.code).toBe('ASSIGNMENT_INVALID');
      expect(returnedLate.statusCode).toBe(409);
      expect(returnedLate.json().error.code).toBe('ASSIGNMENT_INVALID');
      const tasks = await db.select().from(schema.assignments).where(inArray(schema.assignments.id, [older.id, current.id]));
      expect(tasks.map(task => task.status)).toEqual(['UNCOLLECTED', 'UNCOLLECTED']);
      expect(await db.$count(schema.canVisits, inArray(schema.canVisits.offlineId, [isiId, returnId]))).toBe(0);
      expect(await db.$count(schema.collections, eq(schema.collections.offlineId, isiId))).toBe(0);
    } finally {
      await Promise.allSettled(requests);
      await db.delete(schema.canVisits).where(inArray(schema.canVisits.offlineId, [isiId, returnId]));
      await db.delete(schema.assignments).where(eq(schema.assignments.id, older.id));
    }
  });

  it('does not redirect stale batch ISI from a reopened then reclosed task to the new action period', async () => {
    const app = await getApp();
    const headers = { authorization: `Bearer ${otherToken}` };
    const prior = OP.month === 1 ? { year: OP.year - 1, month: 12 } : { year: OP.year, month: OP.month - 1 };
    const canId = IDS.canOtherOfficer;
    await db.update(schema.cans).set({ condition: 'NON_AKTIF', lifecycleStatus: 'NON_AKTIF' }).where(eq(schema.cans.id, canId));
    const [replacement] = await db.update(schema.assignments).set({ status: 'ACTIVE', kind: 'VISIT', requiresVisitRevision: false })
      .where(eq(schema.assignments.canId, canId)).returning();
    const [original] = await db.insert(schema.assignments).values({ canId, officerId: IDS.officerOther,
      periodYear: prior.year, periodMonth: prior.month, kind: 'VISIT', status: 'ACTIVE' }).returning();
    const finalizedId = randomUUID();
    const staleIds = [randomUUID(), randomUUID()];
    const close = () => app.inject({ method: 'POST', url: `/v1/mobile/periods/complete?year=${prior.year}&month=${prior.month}`, headers });
    try {
      expect((await close()).statusCode).toBe(200);
      const reopen = await app.inject({ method: 'POST', url: `/v1/mobile/assignments/${original.id}/reopen`, headers });
      expect(reopen.statusCode).toBe(200);
      expect((await close()).statusCode).toBe(200);
      await db.insert(schema.ppkSubmissions).values({ id: finalizedId, officerId: IDS.officerOther, branchId: IDS.branch,
        periodYear: prior.year, periodMonth: prior.month, status: 'FINAL' });
      const context = await app.inject({ method: 'GET', url: '/v1/mobile/period-context', headers });
      expect(context.json().data.display_period).toEqual(OP);
      const response = await app.inject({ method: 'POST', url: '/v1/mobile/collections/batch', headers,
        payload: { collections: staleIds.map((offline_id, index) => ({
          assignment_id: original.id, can_id: canId, offline_id, collected_at: original.updatedAt.toISOString(),
          ...(index ? { assignment_updated_at: original.updatedAt.toISOString() } : {}), nominal: 1000,
          physical_condition: 'BAIK', visit_outcome: 'ISI', result_outcome: 'BERISI',
        })) } });
      expect(response.statusCode).toBe(200);
      expect(response.json().data.results).toEqual(staleIds.map((offline_id, index) => expect.objectContaining({
        offline_id, status: 'FAILED', can_retry: false,
        error_code: index ? 'VISIT_ASSIGNMENT_CHANGED' : 'VISIT_REVISION_REQUIRED',
      })));
      expect(await db.$count(schema.collections, inArray(schema.collections.offlineId, staleIds))).toBe(0);
      expect(await db.$count(schema.canVisits, inArray(schema.canVisits.offlineId, staleIds))).toBe(0);
      const read = (id: string) => db.query.assignments.findFirst({ where: eq(schema.assignments.id, id) });
      expect(await read(original.id)).toMatchObject({ status: 'UNCOLLECTED', requiresVisitRevision: true });
      expect(await read(replacement.id)).toMatchObject({ status: 'ACTIVE', requiresVisitRevision: false });
    } finally {
      await db.delete(schema.ppkSubmissions).where(eq(schema.ppkSubmissions.id, finalizedId));
      await db.delete(schema.assignments).where(eq(schema.assignments.id, original.id));
    }
  });

  it('visit DIKEMBALIKAN and period completion finish without a cross-period row deadlock', async () => {
    const app = await getApp();
    const headers = { authorization: `Bearer ${otherToken}` };
    const canId = IDS.canOtherOfficer;
    await db.update(schema.cans).set({ condition: 'NON_AKTIF', lifecycleStatus: 'NON_AKTIF' }).where(eq(schema.cans.id, canId));
    const [current] = await db.update(schema.assignments).set({ status: 'ACTIVE', kind: 'VISIT' })
      .where(eq(schema.assignments.canId, canId)).returning();
    const [older] = await db.insert(schema.assignments).values({ canId, officerId: IDS.officerOther,
      periodYear: PAST.year, periodMonth: PAST.month, status: 'ACTIVE' }).returning();
    const visitId = randomUUID();
    const visit = async () => app.inject({ method: 'POST', url: `/v1/mobile/cans/${canId}/visits`, headers,
      payload: { assignment_id: current.id, offline_id: visitId, visited_at: new Date().toISOString(),
        assignment_updated_at: current.updatedAt.toISOString(), outcome: 'DIKEMBALIKAN' } });
    const close = async () => app.inject({ method: 'POST', url: `/v1/mobile/periods/complete?year=${OP.year}&month=${OP.month}`, headers });
    const inflight: Promise<Awaited<ReturnType<typeof visit>>>[] = [];
    async function waitForAssignmentWaiter(blockingPid: number) {
      for (let attempt = 0; attempt < 150; attempt++) {
        const [row] = await db.execute<{ pid: number }>(sql`
          select pid from pg_stat_activity
          where wait_event_type = 'Lock' and query like '%"assignments"%'
            and ${blockingPid} = any(pg_blocking_pids(pid))
        `);
        if (row) return row.pid;
        await delay(20);
      }
      throw new Error(`Expected assignment waiter for PostgreSQL connection ${blockingPid}`);
    }
    try {
      // The visit queues behind the target row before starting period close.
      // Without common ordering, close would take the older row and the visit
      // would later hold the target while trying to take that older row.
      await db.transaction(async tx => {
        const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        await tx.select().from(schema.assignments).where(eq(schema.assignments.id, current.id)).for('update');
        inflight.push(visit());
        const visitPid = await waitForAssignmentWaiter(pid);
        inflight.push(close());
        await waitForAssignmentWaiter(visitPid);
      });
      const [returned, completed] = await Promise.all(inflight);
      expect(returned.statusCode).toBe(201);
      expect(completed.statusCode).toBe(200);
      expect(completed.json().data).toMatchObject({ skipped_count: 0, expired_closed_count: 0 });
      const tasks = await db.select().from(schema.assignments).where(inArray(schema.assignments.id, [current.id, older.id]));
      expect(tasks.map(row => row.status)).toEqual(['COMPLETED', 'COMPLETED']);
      expect((await db.query.canVisits.findFirst({ where: eq(schema.canVisits.offlineId, visitId) }))?.outcome).toBe('DIKEMBALIKAN');
    } finally {
      await Promise.allSettled(inflight);
      await db.delete(schema.canVisits).where(eq(schema.canVisits.offlineId, visitId));
      await db.delete(schema.assignments).where(eq(schema.assignments.id, older.id));
    }
  });
});
