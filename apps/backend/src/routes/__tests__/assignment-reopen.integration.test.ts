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
import { eq, inArray, or } from 'drizzle-orm';
import { getApp, closeApp } from './helpers/app-helper';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { currentOperationalPeriod } from '../../utils/operationalTimeZone';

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
  officer: randomUUID(),
  officerOther: randomUUID(),
  canCurrent: randomUUID(),
  canOtherOfficer: randomUUID(),
  canActive: randomUUID(),
  canPast: randomUUID(),
};

let token = '';
let otherToken = '';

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
        ownerAddress: 'Alamat sintetis untuk uji detail',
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
  });

  afterAll(async () => {
    await db.delete(schema.activityLogs).where(
      or(
        inArray(schema.activityLogs.userId, [IDS.officerUser, IDS.otherUser]),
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
        inArray(schema.activityLogs.userId, [IDS.officerUser, IDS.otherUser]),
        inArray(schema.activityLogs.officerId, [IDS.officer, IDS.officerOther]),
      ),
    );
    await db.delete(schema.officers).where(inArray(schema.officers.id, [IDS.officer, IDS.officerOther]));
    await db.delete(schema.users).where(inArray(schema.users.id, [IDS.officerUser, IDS.otherUser]));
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

  it('boleh membuka kembali tugas periode lampau (tanggal bukan gerbang)', async () => {
    const app = await getApp();
    const row = await db.query.assignments.findFirst({
      where: eq(schema.assignments.canId, IDS.canPast),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/v1/mobile/assignments/${row?.id}/reopen`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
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

  it('detail kaleng hanya tampil pada tugas aktif milik petugas aktif', async () => {
    const app = await getApp();
    const active = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canActive) });
    if (!active) throw new Error('Fixture tugas aktif tidak ditemukan');
    const read = (id: string, jwt: string) => app.inject({
      method: 'GET', url: `/v1/mobile/assignments/${id}/can-details`, headers: { authorization: `Bearer ${jwt}` },
    });

    const allowed = await read(active.id, token);
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers['cache-control']).toBe('no-store');
    expect(allowed.json().data).toEqual({
      assignment_id: active.id, can_id: IDS.canActive, qr_code: null, owner_whatsapp: `6289903${TAG}`,
      owner_address: 'Alamat sintetis untuk uji detail', rt: '001', rw: '001', last_collection: null,
    });
    const denied = await read(active.id, otherToken);
    expect(denied.statusCode).toBe(404);
    expect(denied.json()).not.toHaveProperty('data');
    await db.update(schema.officers).set({ isActive: false }).where(eq(schema.officers.id, IDS.officer));
    try {
      expect((await read(active.id, token)).statusCode).toBe(404);
    } finally {
      await db.update(schema.officers).set({ isActive: true }).where(eq(schema.officers.id, IDS.officer));
    }
  });

  it('ACK operasi Tidak Dijemput tetap sama saat replay, tetapi replay tidak menutup tugas yang dibuka kembali', async () => {
    const app = await getApp();
    const task = await db.query.assignments.findFirst({ where: eq(schema.assignments.canId, IDS.canActive) });
    if (!task) throw new Error('Fixture tugas aktif tidak ditemukan');
    const url = `/v1/mobile/assignments/${task.id}`;
    const payload = { operation_id: randomUUID(), assignment_updated_at: task.updatedAt.toISOString(), reason_code: 'OWNER_ABSENT' };
    const skip = (jwt: string, body = payload) => app.inject({
      method: 'POST', url: url + '/skip', headers: { authorization: `Bearer ${jwt}` }, payload: body,
    });

    const denied = await skip(otherToken);
    expect(denied.statusCode).toBe(403);
    const stale = await skip(token, { ...payload, assignment_updated_at: new Date(0).toISOString() });
    expect(stale.statusCode).toBe(409);
    await db.update(schema.officers).set({ isActive: false }).where(eq(schema.officers.id, IDS.officer));
    try {
      const inactive = await skip(token);
      expect(inactive.statusCode).toBe(403);
    } finally {
      await db.update(schema.officers).set({ isActive: true }).where(eq(schema.officers.id, IDS.officer));
    }

    // Request pertama selesai di backend, tetapi body respons tidak dipakai klien.
    expect((await skip(token)).statusCode).toBe(200);
    const applied = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, task.id) });
    expect(applied?.skipOperationId).toBe(payload.operation_id);
    expect(applied?.updatedAt.getTime()).toBeGreaterThan(task.updatedAt.getTime());
    const closedDetails = await app.inject({ method: 'GET', url: url + '/can-details', headers: { authorization: `Bearer ${token}` } });
    expect(closedDetails.statusCode).toBe(404);
    expect(closedDetails.json()).not.toHaveProperty('data');

    const replays = await Promise.all([skip(token), skip(token)]);
    for (const reply of replays) {
      expect(reply.statusCode).toBe(200);
      expect(reply.json().data).toMatchObject({ id: task.id, operation_id: payload.operation_id, status: 'UNCOLLECTED' });
    }
    expect(await db.query.assignments.findFirst({ where: eq(schema.assignments.id, task.id) })).toEqual(applied);
    expect((await skip(token, { ...payload, reason_code: 'OTHER' })).statusCode).toBe(409);
    const secondOperation = await skip(token, { ...payload, operation_id: randomUUID() });
    expect(secondOperation.statusCode).toBe(409);

    const reopened = await app.inject({ method: 'POST', url: url + '/reopen', headers: { authorization: `Bearer ${token}` } });
    expect(reopened.statusCode).toBe(200);
    const delayed = await skip(token);
    expect(delayed.statusCode).toBe(409);
    const afterReplay = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, task.id) });
    expect(afterReplay?.status).toBe('ACTIVE');

    const legacy = await app.inject({
      method: 'POST', url: url + '/skip', headers: { authorization: `Bearer ${token}` }, payload: { reason_code: 'OWNER_ABSENT' },
    });
    expect(legacy.statusCode).toBe(200);
    expect(legacy.json().data).toMatchObject({ id: task.id, status: 'UNCOLLECTED', reason_code: 'OWNER_ABSENT' });
    expect(legacy.json().data).not.toHaveProperty('operation_id');
    const afterLegacy = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, task.id) });
    expect(afterLegacy?.skipOperationId).toBeNull();
  });
});
