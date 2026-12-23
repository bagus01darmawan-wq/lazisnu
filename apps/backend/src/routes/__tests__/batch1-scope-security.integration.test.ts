/**
 * Batch 1 scope ranting + N-03:
 *  - generate-qr satuan cek wilayah (AR seranting, AK sedistrik)
 *  - return-receipt cek wilayah sebelum mutasi
 *  - bulk-generate-qr cek wilayah (termasuk AK sedistrik)
 *  - backup status/start/stop hanya ADMIN_KECAMATAN
 *  - DELETE /admin/signatures dibatasi distrik pemilik submission
 */
import { randomUUID } from 'crypto';
import { existsSync, rmSync } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../../config/database';
import * as schema from '../../database/schema';

const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const BACKUP_FLAG_PATH = path.join(os.tmpdir(), `lazisnu-test-backup-${TAG}`);
const PREVIOUS_BACKUP_FLAG_PATH = process.env.BACKUP_FLAG_PATH;
process.env.BACKUP_FLAG_PATH = BACKUP_FLAG_PATH;

jest.mock('../../services/r2', () => ({
  uploadToR2: jest.fn(async (p: { key: string }) => ({ success: true, key: p.key })),
  getSignedDownloadUrl: jest.fn(async () => 'https://signed.test/file'),
  deleteFromR2: jest.fn(async () => true),
  downloadFromR2: jest.fn(async () => Buffer.from('')),
}));

// Muat app-helper setelah env BACKUP_FLAG_PATH di-set agar konstanta backup.ts memakai path sementara.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getApp, closeApp } = require('./helpers/app-helper') as typeof import('./helpers/app-helper');

const IDS = {
  district1: randomUUID(),
  district2: randomUUID(),
  branch1: randomUUID(),
  branch2: randomUUID(),
  ar1: randomUUID(),
  ar2: randomUUID(),
  ak1: randomUUID(),
  ak2: randomUUID(),
  officerUser1: randomUUID(),
  officerUser2: randomUUID(),
  officer1: randomUUID(),
  officer2: randomUUID(),
  can1: randomUUID(),
  can2: randomUUID(),
  visit1: randomUUID(),
  visit2: randomUUID(),
  branchSub1: randomUUID(),
  branchSub2: randomUUID(),
  ppkSub1: randomUUID(),
  ppkSub2: randomUUID(),
};

const TOKENS = {
  ar1: '',
  ar2: '',
  ak1: '',
  ak2: '',
};

describe('Batch 1 scope wilayah & backup + N-03 scope tanda tangan', () => {
  beforeAll(async () => {
    const app = await getApp();
    rmSync(BACKUP_FLAG_PATH, { force: true });

    await db.insert(schema.districts).values([
      { id: IDS.district1, code: `ES1${TAG}`, name: 'Kecamatan Scope Satu', regionCode: '35' },
      { id: IDS.district2, code: `ES2${TAG}`, name: 'Kecamatan Scope Dua', regionCode: '36' },
    ]);

    await db.insert(schema.branches).values([
      { id: IDS.branch1, districtId: IDS.district1, code: `ER1${TAG}`, name: 'Ranting Scope Satu' },
      { id: IDS.branch2, districtId: IDS.district2, code: `ER2${TAG}`, name: 'Ranting Scope Dua' },
    ]);

    await db.insert(schema.users).values([
      {
        id: IDS.ar1,
        email: `b1.ar1.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Admin Ranting Satu',
        phone: `62801${TAG}1`,
        role: 'ADMIN_RANTING',
        districtId: IDS.district1,
        branchId: IDS.branch1,
      },
      {
        id: IDS.ar2,
        email: `b1.ar2.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Admin Ranting Dua',
        phone: `62801${TAG}2`,
        role: 'ADMIN_RANTING',
        districtId: IDS.district2,
        branchId: IDS.branch2,
      },
      {
        id: IDS.ak1,
        email: `b1.ak1.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Admin Kecamatan Satu',
        phone: `62801${TAG}3`,
        role: 'ADMIN_KECAMATAN',
        districtId: IDS.district1,
        branchId: null,
      },
      {
        id: IDS.ak2,
        email: `b1.ak2.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Admin Kecamatan Dua',
        phone: `62801${TAG}4`,
        role: 'ADMIN_KECAMATAN',
        districtId: IDS.district2,
        branchId: null,
      },
      {
        id: IDS.officerUser1,
        email: `b1.p1.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Petugas Satu',
        phone: `62801${TAG}5`,
        role: 'PETUGAS',
        districtId: IDS.district1,
        branchId: IDS.branch1,
      },
      {
        id: IDS.officerUser2,
        email: `b1.p2.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Petugas Dua',
        phone: `62801${TAG}6`,
        role: 'PETUGAS',
        districtId: IDS.district2,
        branchId: IDS.branch2,
      },
    ]);

    await db.insert(schema.officers).values([
      {
        id: IDS.officer1,
        userId: IDS.officerUser1,
        employeeCode: `EO1${TAG}`,
        fullName: 'Petugas Satu',
        phone: `62801${TAG}5`,
        districtId: IDS.district1,
        branchId: IDS.branch1,
        isActive: true,
      },
      {
        id: IDS.officer2,
        userId: IDS.officerUser2,
        employeeCode: `EO2${TAG}`,
        fullName: 'Petugas Dua',
        phone: `62801${TAG}6`,
        districtId: IDS.district2,
        branchId: IDS.branch2,
        isActive: true,
      },
    ]);

    await db.insert(schema.cans).values([
      {
        id: IDS.can1,
        branchId: IDS.branch1,
        ownerName: 'Warga Scope Satu',
        ownerWhatsapp: `62802${TAG}1`,
        rt: '001',
        rw: '001',
        qrCode: `LAZ-${TAG}-C1`,
        condition: 'AKTIF',
        isActive: true,
      },
      {
        id: IDS.can2,
        branchId: IDS.branch2,
        ownerName: 'Warga Scope Dua',
        ownerWhatsapp: `62802${TAG}2`,
        rt: '002',
        rw: '002',
        qrCode: `LAZ-${TAG}-C2`,
        condition: 'AKTIF',
        isActive: true,
      },
    ]);

    const visitedAt = new Date();
    await db.insert(schema.canVisits).values([
      {
        id: IDS.visit1,
        canId: IDS.can1,
        officerId: IDS.officer1,
        periodYear: 2027,
        periodMonth: 5,
        purpose: 'PENGGANTIAN',
        visitedAt,
        outcome: 'DIKEMBALIKAN',
        receivedAt: null,
      },
      {
        id: IDS.visit2,
        canId: IDS.can2,
        officerId: IDS.officer2,
        periodYear: 2027,
        periodMonth: 5,
        purpose: 'PENGGANTIAN',
        visitedAt,
        outcome: 'DIKEMBALIKAN',
        receivedAt: null,
      },
    ]);

    await db.insert(schema.branchSubmissions).values([
      {
        id: IDS.branchSub1,
        branchId: IDS.branch1,
        districtId: IDS.district1,
        periodYear: 2027,
        periodMonth: 5,
      },
      {
        id: IDS.branchSub2,
        branchId: IDS.branch2,
        districtId: IDS.district2,
        periodYear: 2027,
        periodMonth: 5,
      },
    ]);

    await db.insert(schema.ppkSubmissions).values([
      {
        id: IDS.ppkSub1,
        officerId: IDS.officer1,
        branchId: IDS.branch1,
        periodYear: 2027,
        periodMonth: 5,
      },
      {
        id: IDS.ppkSub2,
        officerId: IDS.officer2,
        branchId: IDS.branch2,
        periodYear: 2027,
        periodMonth: 5,
      },
    ]);

    TOKENS.ar1 = app.jwt.sign({ userId: IDS.ar1, role: 'ADMIN_RANTING', districtId: IDS.district1, branchId: IDS.branch1 });
    TOKENS.ar2 = app.jwt.sign({ userId: IDS.ar2, role: 'ADMIN_RANTING', districtId: IDS.district2, branchId: IDS.branch2 });
    TOKENS.ak1 = app.jwt.sign({ userId: IDS.ak1, role: 'ADMIN_KECAMATAN', districtId: IDS.district1 });
    TOKENS.ak2 = app.jwt.sign({ userId: IDS.ak2, role: 'ADMIN_KECAMATAN', districtId: IDS.district2 });
  });

  afterAll(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    await db.delete(schema.activityLogs).where(
      or(
        inArray(schema.activityLogs.userId, [
          IDS.ar1, IDS.ar2, IDS.ak1, IDS.ak2, IDS.officerUser1, IDS.officerUser2,
        ]),
        inArray(schema.activityLogs.officerId, [IDS.officer1, IDS.officer2]),
      ),
    );
    await db.delete(schema.canVisits).where(inArray(schema.canVisits.id, [IDS.visit1, IDS.visit2]));
    await db.delete(schema.cans).where(inArray(schema.cans.id, [IDS.can1, IDS.can2]));
    await db.delete(schema.branchSubmissions).where(
      inArray(schema.branchSubmissions.id, [IDS.branchSub1, IDS.branchSub2]),
    );
    await db.delete(schema.ppkSubmissions).where(inArray(schema.ppkSubmissions.id, [IDS.ppkSub1, IDS.ppkSub2]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await db.delete(schema.activityLogs).where(
      or(
        inArray(schema.activityLogs.userId, [
          IDS.ar1, IDS.ar2, IDS.ak1, IDS.ak2, IDS.officerUser1, IDS.officerUser2,
        ]),
        inArray(schema.activityLogs.officerId, [IDS.officer1, IDS.officer2]),
      ),
    );
    await db.delete(schema.officers).where(inArray(schema.officers.id, [IDS.officer1, IDS.officer2]));
    await db.delete(schema.users).where(inArray(schema.users.id, [
      IDS.ar1, IDS.ar2, IDS.ak1, IDS.ak2, IDS.officerUser1, IDS.officerUser2,
    ]));
    await db.delete(schema.branches).where(inArray(schema.branches.id, [IDS.branch1, IDS.branch2]));
    await db.delete(schema.districts).where(inArray(schema.districts.id, [IDS.district1, IDS.district2]));
    rmSync(BACKUP_FLAG_PATH, { force: true });
    if (PREVIOUS_BACKUP_FLAG_PATH === undefined) delete process.env.BACKUP_FLAG_PATH;
    else process.env.BACKUP_FLAG_PATH = PREVIOUS_BACKUP_FLAG_PATH;
    await closeApp();
  });

  describe('generate-qr satuan', () => {
    it('AR seranting boleh, AR ranting lain 403', async () => {
      const app = await getApp();
      const own = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can1}/generate-qr`,
        headers: { authorization: `Bearer ${TOKENS.ar1}` },
      });
      expect(own.statusCode).toBe(200);

      const cross = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can2}/generate-qr`,
        headers: { authorization: `Bearer ${TOKENS.ar1}` },
      });
      expect(cross.statusCode).toBe(403);
    });

    it('AK sedistrik boleh, AK distrik lain 403', async () => {
      const app = await getApp();
      const own = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can2}/generate-qr`,
        headers: { authorization: `Bearer ${TOKENS.ak2}` },
      });
      expect(own.statusCode).toBe(200);

      const cross = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can2}/generate-qr`,
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
      });
      expect(cross.statusCode).toBe(403);
    });
  });

  describe('return-receipt', () => {
    it('lintas wilayah 403 dan receivedAt tidak berubah', async () => {
      const app = await getApp();
      const viaAk = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can2}/return-receipt`,
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
      });
      expect(viaAk.statusCode).toBe(403);

      const viaAr = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can2}/return-receipt`,
        headers: { authorization: `Bearer ${TOKENS.ar1}` },
      });
      expect(viaAr.statusCode).toBe(403);

      const [pending] = await db.query.canVisits.findMany({
        where: and(eq(schema.canVisits.canId, IDS.can2), isNull(schema.canVisits.receivedAt)),
      });
      expect(pending).toBeDefined();
    });

    it('wilayah sendiri 200 untuk AR seranting dan AK sedistrik', async () => {
      const app = await getApp();
      const arOwn = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can2}/return-receipt`,
        headers: { authorization: `Bearer ${TOKENS.ar2}` },
      });
      expect(arOwn.statusCode).toBe(200);

      const akOwn = await app.inject({
        method: 'POST',
        url: `/v1/admin/cans/${IDS.can1}/return-receipt`,
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
      });
      expect(akOwn.statusCode).toBe(200);
    });
  });

  describe('bulk-generate-qr', () => {
    it('menolak AR/ AK lintas wilayah dan mengizinkan wilayah sendiri', async () => {
      const app = await getApp();
      const crossAk = await app.inject({
        method: 'POST',
        url: '/v1/admin/cans/bulk-generate-qr',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
        payload: { ids: [IDS.can2] },
      });
      expect(crossAk.statusCode).toBe(403);

      const crossAr = await app.inject({
        method: 'POST',
        url: '/v1/admin/cans/bulk-generate-qr',
        headers: { authorization: `Bearer ${TOKENS.ar1}` },
        payload: { ids: [IDS.can2] },
      });
      expect(crossAr.statusCode).toBe(403);

      const ownAk = await app.inject({
        method: 'POST',
        url: '/v1/admin/cans/bulk-generate-qr',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
        payload: { ids: [IDS.can1] },
      });
      expect(ownAk.statusCode).toBe(200);

      const ownAr = await app.inject({
        method: 'POST',
        url: '/v1/admin/cans/bulk-generate-qr',
        headers: { authorization: `Bearer ${TOKENS.ar2}` },
        payload: { ids: [IDS.can2] },
      });
      expect(ownAr.statusCode).toBe(200);
    });
  });

  describe('backup', () => {
    it('AR ditolak 403 pada status/start/stop', async () => {
      const app = await getApp();
      for (const [method, url] of [
        ['GET', '/v1/admin/backup/status'],
        ['POST', '/v1/admin/backup/start'],
        ['POST', '/v1/admin/backup/stop'],
      ] as const) {
        const res = await app.inject({
          method,
          url,
          headers: { authorization: `Bearer ${TOKENS.ar1}` },
        });
        expect(res.statusCode).toBe(403);
      }
    });

    it('AK tetap bisa status/start/stop', async () => {
      const app = await getApp();
      const status = await app.inject({
        method: 'GET',
        url: '/v1/admin/backup/status',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
      });
      expect(status.statusCode).toBe(200);

      const start = await app.inject({
        method: 'POST',
        url: '/v1/admin/backup/start',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
      });
      expect(start.statusCode).toBe(200);
      expect(start.json().data).toMatchObject({ active: true });
      expect(existsSync(BACKUP_FLAG_PATH)).toBe(true);

      const stop = await app.inject({
        method: 'POST',
        url: '/v1/admin/backup/stop',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
      });
      expect(stop.statusCode).toBe(200);
      expect(stop.json().data).toMatchObject({ active: false });
      expect(existsSync(BACKUP_FLAG_PATH)).toBe(false);
    });
  });

  describe('DELETE /admin/signatures (N-03)', () => {
    it('AK distrik lain 403 untuk submission branch dan ppk', async () => {
      const app = await getApp();
      const branchKey = `signatures/branch/${IDS.branchSub2}/ranting-${TAG}.png`;
      const ppkKey = `signatures/ppk/${IDS.ppkSub2}/ppk-${TAG}.png`;

      const resBranch = await app.inject({
        method: 'DELETE',
        url: '/v1/admin/signatures',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
        payload: { key: branchKey, reason: 'uji lintas distrik branch' },
      });
      expect(resBranch.statusCode).toBe(403);

      const resPpk = await app.inject({
        method: 'DELETE',
        url: '/v1/admin/signatures',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
        payload: { key: ppkKey, reason: 'uji lintas distrik ppk' },
      });
      expect(resPpk.statusCode).toBe(403);
    });

    it('AK pemilik distrik 200 untuk submission branch dan ppk', async () => {
      const app = await getApp();
      const branchKey = `signatures/branch/${IDS.branchSub2}/ranting-${TAG}-own.png`;
      const ppkKey = `signatures/ppk/${IDS.ppkSub1}/ppk-${TAG}-own.png`;

      const resBranch = await app.inject({
        method: 'DELETE',
        url: '/v1/admin/signatures',
        headers: { authorization: `Bearer ${TOKENS.ak2}` },
        payload: { key: branchKey, reason: 'uji pemilik distrik branch' },
      });
      expect(resBranch.statusCode).toBe(200);

      const resPpk = await app.inject({
        method: 'DELETE',
        url: '/v1/admin/signatures',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
        payload: { key: ppkKey, reason: 'uji pemilik distrik ppk' },
      });
      expect(resPpk.statusCode).toBe(200);
    });

    it('AR ditolak 403', async () => {
      const app = await getApp();
      const res = await app.inject({
        method: 'DELETE',
        url: '/v1/admin/signatures',
        headers: { authorization: `Bearer ${TOKENS.ar1}` },
        payload: {
          key: `signatures/branch/${IDS.branchSub1}/ranting-${TAG}.png`,
          reason: 'uji role admin ranting',
        },
      });
      expect(res.statusCode).toBe(403);
    });

    it('key tidak valid atau submission tidak ada ditolak', async () => {
      const app = await getApp();
      const invalid = await app.inject({
        method: 'DELETE',
        url: '/v1/admin/signatures',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
        payload: { key: 'ba-pdfs/salah.pdf', reason: 'uji key tidak valid' },
      });
      expect(invalid.statusCode).toBe(400);

      const missing = await app.inject({
        method: 'DELETE',
        url: '/v1/admin/signatures',
        headers: { authorization: `Bearer ${TOKENS.ak1}` },
        payload: { key: `signatures/branch/${randomUUID()}/hilang.png`, reason: 'uji submission hilang' },
      });
      expect(missing.statusCode).toBe(404);
    });
  });
});
