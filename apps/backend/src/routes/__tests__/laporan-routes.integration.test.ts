/**
 * Batch 3: rename jalur laporan /v1/bendahara -> /v1/laporan (admin saja).
 *  - AR & AK tetap boleh (200) di jalur baru.
 *  - SK & SP tetap ditolak (403); jalur laporan hanya untuk admin ranting/kecamatan.
 *  - Jalur lama /v1/bendahara/* tidak punya alias -> 404 bahkan untuk AR.
 *
 * Pola mengikuti batch1-scope-security.integration.test.ts (app-helper +
 * app.jwt.sign + app.inject). DB tes lokal bisa tertinggal migrasi; CI
 * memasang DB baru yang termigrasi.
 */
import { randomUUID } from 'crypto';
import * as os from 'os';
import * as path from 'path';
import { inArray } from 'drizzle-orm';
import { db } from '../../config/database';
import * as schema from '../../database/schema';

const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
process.env.BACKUP_FLAG_PATH = path.join(os.tmpdir(), `lazisnu-test-laporan-${TAG}`);

jest.mock('../../services/r2', () => ({
  uploadToR2: jest.fn(async (p: { key: string }) => ({ success: true, key: p.key })),
  getSignedDownloadUrl: jest.fn(async () => 'https://signed.test/file'),
  deleteFromR2: jest.fn(async () => true),
  downloadFromR2: jest.fn(async () => Buffer.from('')),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getApp, closeApp } = require('./helpers/app-helper') as typeof import('./helpers/app-helper');

const IDS = {
  district: randomUUID(),
  branch: randomUUID(),
  ar: randomUUID(),
  ak: randomUUID(),
  sk: randomUUID(),
  sp: randomUUID(),
};

const TOKENS = { ar: '', ak: '', sk: '', sp: '' };

describe('Batch 3 jalur laporan /v1/laporan (rename dari /v1/bendahara)', () => {
  beforeAll(async () => {
    const app = await getApp();

    await db.insert(schema.districts).values([
      { id: IDS.district, code: `DL${TAG}`, name: 'Kecamatan Laporan', regionCode: '35' },
    ]);
    await db.insert(schema.branches).values([
      { id: IDS.branch, districtId: IDS.district, code: `RL${TAG}`, name: 'Ranting Laporan' },
    ]);
    await db.insert(schema.users).values([
      { id: IDS.ar, email: `b3.ar.${TAG}@example.test`, passwordHash: 'x', fullName: 'AR Laporan', phone: `62803${TAG}1`, role: 'ADMIN_RANTING', districtId: IDS.district, branchId: IDS.branch },
      { id: IDS.ak, email: `b3.ak.${TAG}@example.test`, passwordHash: 'x', fullName: 'AK Laporan', phone: `62803${TAG}2`, role: 'ADMIN_KECAMATAN', districtId: IDS.district, branchId: null },
      { id: IDS.sk, email: `b3.sk.${TAG}@example.test`, passwordHash: 'x', fullName: 'SK Laporan', phone: `62803${TAG}3`, role: 'STAF_KEUANGAN', districtId: IDS.district, branchId: IDS.branch },
      { id: IDS.sp, email: `b3.sp.${TAG}@example.test`, passwordHash: 'x', fullName: 'SP Laporan', phone: `62803${TAG}4`, role: 'STAF_PENGUMPULAN', districtId: IDS.district, branchId: IDS.branch },
    ]);

    TOKENS.ar = app.jwt.sign({ userId: IDS.ar, role: 'ADMIN_RANTING', districtId: IDS.district, branchId: IDS.branch });
    TOKENS.ak = app.jwt.sign({ userId: IDS.ak, role: 'ADMIN_KECAMATAN', districtId: IDS.district });
    TOKENS.sk = app.jwt.sign({ userId: IDS.sk, role: 'STAF_KEUANGAN', districtId: IDS.district, branchId: IDS.branch });
    TOKENS.sp = app.jwt.sign({ userId: IDS.sp, role: 'STAF_PENGUMPULAN', districtId: IDS.district, branchId: IDS.branch });
  });

  afterAll(async () => {
    try {
      await db.delete(schema.activityLogs).where(inArray(schema.activityLogs.userId, [IDS.ar, IDS.ak, IDS.sk, IDS.sp]));
      await db.delete(schema.users).where(inArray(schema.users.id, [IDS.ar, IDS.ak, IDS.sk, IDS.sp]));
      await db.delete(schema.branches).where(inArray(schema.branches.id, [IDS.branch]));
      await db.delete(schema.districts).where(inArray(schema.districts.id, [IDS.district]));
    } catch {
      // abaikan error cleanup
    }
    await closeApp();
  });

  test('AR dan AK boleh mengakses laporan di jalur baru (200)', async () => {
    const app = await getApp();
    const url = '/v1/laporan/reports/summary?year=2026&month=9';

    const ar = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${TOKENS.ar}` } });
    expect(ar.statusCode).toBe(200);

    const ak = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${TOKENS.ak}` } });
    expect(ak.statusCode).toBe(200);
  });

  test('SK dan SP ditolak (403) pada jalur laporan', async () => {
    const app = await getApp();

    const sk = await app.inject({ method: 'GET', url: '/v1/laporan/dashboard', headers: { authorization: `Bearer ${TOKENS.sk}` } });
    expect(sk.statusCode).toBe(403);

    const sp = await app.inject({ method: 'GET', url: '/v1/laporan/dashboard', headers: { authorization: `Bearer ${TOKENS.sp}` } });
    expect(sp.statusCode).toBe(403);
  });

  test('jalur lama /v1/bendahara tidak punya alias (404) bahkan untuk AR', async () => {
    const app = await getApp();
    const old = await app.inject({ method: 'GET', url: '/v1/bendahara/dashboard', headers: { authorization: `Bearer ${TOKENS.ar}` } });
    expect(old.statusCode).toBe(404);
  });
});
