/**
 * Batch 8 — Admin Ranting mengelola akun staf (SP/SK) rantingnya.
 *
 * Matriks:
 *  - AR hanya melihat/membuat/mengubah/menghapus SP/SK rantingnya sendiri.
 *  - AR ditolak untuk peran AR/AK, ranting lain, dan akun cakupan distrik (branch null).
 *  - branch_id dipaksa dari token (body.branch_id diabaikan).
 *  - AK tetap seperti sebelumnya; PETUGAS/SP/SK ditolak preHandler.
 */
import { randomUUID } from 'crypto';
import { and, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { getApp, closeApp } from './helpers/app-helper';

// TAG 6 hex (tanpa awalan) agar kode cabang/distrik tetap <= varchar(10) — pola sama dengan tes lain.
const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();

const IDS = {
  district: randomUUID(),
  branch1: randomUUID(),
  branch2: randomUUID(),
  ar1: randomUUID(),
  ak1: randomUUID(),
  pet1: randomUUID(),
  spActor: randomUUID(),
  sp1: randomUUID(),
  sk1: randomUUID(),
  sp2: randomUUID(),
  skmwc: randomUUID(),
  arOther: randomUUID(),
};

const TOKENS = { ar1: '', ak1: '', pet1: '', sp: '' };

const email = (label: string) => `b8.${label}.${TAG}@example.test`;
const phone = (n: string) => `628${TAG}${n}`;

describe('Batch 8 — user-accounts cakupan Admin Ranting', () => {
  beforeAll(async () => {
    const app = await getApp();

    await db.insert(schema.districts).values([
      { id: IDS.district, code: `D8${TAG}`, name: 'Kecamatan Batch Delapan', regionCode: '35' },
    ]);
    await db.insert(schema.branches).values([
      { id: IDS.branch1, districtId: IDS.district, code: `R8A${TAG}`, name: 'Ranting Satu B8' },
      { id: IDS.branch2, districtId: IDS.district, code: `R8B${TAG}`, name: 'Ranting Dua B8' },
    ]);
    await db.insert(schema.users).values([
      { id: IDS.ar1, email: email('ar1'), passwordHash: 'x', fullName: 'AR Satu', phone: phone('101'), role: 'ADMIN_RANTING', districtId: IDS.district, branchId: IDS.branch1 },
      { id: IDS.ak1, email: email('ak1'), passwordHash: 'x', fullName: 'AK Satu', phone: phone('102'), role: 'ADMIN_KECAMATAN', districtId: IDS.district, branchId: null },
      { id: IDS.pet1, email: email('pet1'), passwordHash: 'x', fullName: 'Petugas Satu', phone: phone('103'), role: 'PETUGAS', districtId: IDS.district, branchId: IDS.branch1 },
      { id: IDS.spActor, email: email('spactor'), passwordHash: 'x', fullName: 'SP Aktor', phone: phone('104'), role: 'STAF_PENGUMPULAN', districtId: IDS.district, branchId: IDS.branch1 },
      { id: IDS.sp1, email: email('sp1'), passwordHash: 'x', fullName: 'SP Sendiri', phone: phone('105'), role: 'STAF_PENGUMPULAN', districtId: IDS.district, branchId: IDS.branch1 },
      { id: IDS.sk1, email: email('sk1'), passwordHash: 'x', fullName: 'SK Sendiri', phone: phone('106'), role: 'STAF_KEUANGAN', districtId: IDS.district, branchId: IDS.branch1 },
      { id: IDS.sp2, email: email('sp2'), passwordHash: 'x', fullName: 'SP Ranting Lain', phone: phone('107'), role: 'STAF_PENGUMPULAN', districtId: IDS.district, branchId: IDS.branch2 },
      { id: IDS.skmwc, email: email('skmwc'), passwordHash: 'x', fullName: 'SK Tingkat Distrik', phone: phone('108'), role: 'STAF_KEUANGAN', districtId: IDS.district, branchId: null },
      { id: IDS.arOther, email: email('arother'), passwordHash: 'x', fullName: 'AR Lain', phone: phone('109'), role: 'ADMIN_RANTING', districtId: IDS.district, branchId: IDS.branch1 },
    ]);

    TOKENS.ar1 = app.jwt.sign({ userId: IDS.ar1, role: 'ADMIN_RANTING', districtId: IDS.district, branchId: IDS.branch1 });
    TOKENS.ak1 = app.jwt.sign({ userId: IDS.ak1, role: 'ADMIN_KECAMATAN', districtId: IDS.district });
    TOKENS.pet1 = app.jwt.sign({ userId: IDS.pet1, role: 'PETUGAS', districtId: IDS.district, branchId: IDS.branch1 });
    TOKENS.sp = app.jwt.sign({ userId: IDS.spActor, role: 'STAF_PENGUMPULAN', districtId: IDS.district, branchId: IDS.branch1 });
  });

  afterAll(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const userIds = Object.values(IDS);
    await db.delete(schema.activityLogs).where(
      or(inArray(schema.activityLogs.userId, userIds), inArray(schema.activityLogs.entityId, userIds)),
    ).catch(() => undefined);
    await db.delete(schema.users).where(ilike(schema.users.email, `%${TAG}%`));
    await db.delete(schema.branches).where(inArray(schema.branches.id, [IDS.branch1, IDS.branch2]));
    await db.delete(schema.districts).where(eq(schema.districts.id, IDS.district));
    await closeApp();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  const url = '/v1/admin/user-accounts';

  test('AR GET hanya melihat SP/SK rantingnya (bukan ranting lain/akun distrik/AR/AK)', async () => {
    const app = await getApp();
    const res = await app.inject({ method: 'GET', url: `${url}?limit=100`, headers: auth(TOKENS.ar1) });
    expect(res.statusCode).toBe(200);
    const items = res.json().data.items as Array<{ id: string; role: string; branch_id: string | null }>;
    const ids = items.map((i) => i.id);
    expect(ids).toContain(IDS.sp1);
    expect(ids).toContain(IDS.sk1);
    expect(ids).not.toContain(IDS.sp2);
    expect(ids).not.toContain(IDS.skmwc);
    expect(ids).not.toContain(IDS.arOther);
    expect(ids).not.toContain(IDS.ak1);
    for (const item of items) {
      expect(item.branch_id).toBe(IDS.branch1);
      expect(['STAF_KEUANGAN', 'STAF_PENGUMPULAN']).toContain(item.role);
    }
  });

  test('AR POST buat SP: branch_id dipaksa ke rantingnya walau body kirim ranting lain', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url,
      headers: auth(TOKENS.ar1),
      payload: {
        full_name: 'SP Buatan AR',
        phone: phone('901'),
        password: 'rahasia123',
        role: 'STAF_PENGUMPULAN',
        branch_id: IDS.branch2,
      },
    });
    expect(res.statusCode).toBe(201);
    const createdId = res.json().data.id as string;
    const row = await db.query.users.findFirst({ where: eq(schema.users.id, createdId) });
    expect(row?.branchId).toBe(IDS.branch1);
    expect(row?.districtId).toBe(IDS.district);
    expect(row?.role).toBe('STAF_PENGUMPULAN');
  });

  test('AR POST buat akun AR/AK ditolak 403', async () => {
    const app = await getApp();
    const resAr = await app.inject({
      method: 'POST', url, headers: auth(TOKENS.ar1),
      payload: { full_name: 'Coba AR', phone: phone('902'), password: 'rahasia123', role: 'ADMIN_RANTING' },
    });
    expect(resAr.statusCode).toBe(403);
    const resAk = await app.inject({
      method: 'POST', url, headers: auth(TOKENS.ar1),
      payload: { full_name: 'Coba AK', phone: phone('903'), password: 'rahasia123', role: 'ADMIN_KECAMATAN' },
    });
    expect(resAk.statusCode).toBe(403);
  });

  test('AR PUT nonaktifkan SP sendiri 200; lalu branch_id pengubah dipaksa tetap', async () => {
    const app = await getApp();
    const off = await app.inject({
      method: 'PUT', url: `${url}/${IDS.sp1}`, headers: auth(TOKENS.ar1),
      payload: { is_active: false },
    });
    expect(off.statusCode).toBe(200);
    let row = await db.query.users.findFirst({ where: eq(schema.users.id, IDS.sp1) });
    expect(row?.isActive).toBe(false);

    const move = await app.inject({
      method: 'PUT', url: `${url}/${IDS.sp1}`, headers: auth(TOKENS.ar1),
      payload: { is_active: true, branch_id: IDS.branch2 },
    });
    expect(move.statusCode).toBe(200);
    row = await db.query.users.findFirst({ where: eq(schema.users.id, IDS.sp1) });
    expect(row?.isActive).toBe(true);
    expect(row?.branchId).toBe(IDS.branch1);
  });

  test('AR PUT ditolak: ranting lain, akun distrik (branch null), dan target AR', async () => {
    const app = await getApp();
    const cross = await app.inject({ method: 'PUT', url: `${url}/${IDS.sp2}`, headers: auth(TOKENS.ar1), payload: {} });
    expect(cross.statusCode).toBe(403);
    const district = await app.inject({ method: 'PUT', url: `${url}/${IDS.skmwc}`, headers: auth(TOKENS.ar1), payload: {} });
    expect(district.statusCode).toBe(403);
    const arTarget = await app.inject({ method: 'PUT', url: `${url}/${IDS.arOther}`, headers: auth(TOKENS.ar1), payload: {} });
    expect(arTarget.statusCode).toBe(403);
  });

  test('AR DELETE SK sendiri 200; DELETE ranting lain / distrik / AR / diri sendiri ditolak', async () => {
    const app = await getApp();
    const ok = await app.inject({ method: 'DELETE', url: `${url}/${IDS.sk1}`, headers: auth(TOKENS.ar1) });
    expect(ok.statusCode).toBe(200);

    const cross = await app.inject({ method: 'DELETE', url: `${url}/${IDS.sp2}`, headers: auth(TOKENS.ar1) });
    expect(cross.statusCode).toBe(403);
    const district = await app.inject({ method: 'DELETE', url: `${url}/${IDS.skmwc}`, headers: auth(TOKENS.ar1) });
    expect(district.statusCode).toBe(403);
    const arTarget = await app.inject({ method: 'DELETE', url: `${url}/${IDS.arOther}`, headers: auth(TOKENS.ar1) });
    expect(arTarget.statusCode).toBe(403);
    const self = await app.inject({ method: 'DELETE', url: `${url}/${IDS.ar1}`, headers: auth(TOKENS.ar1) });
    expect(self.statusCode).toBe(403);
  });

  test('AK tetap: GET daftar distrik 200 dan POST SK dengan branch 201', async () => {
    const app = await getApp();
    const list = await app.inject({ method: 'GET', url: `${url}?limit=100`, headers: auth(TOKENS.ak1) });
    expect(list.statusCode).toBe(200);
    const ids = (list.json().data.items as Array<{ id: string }>).map((i) => i.id);
    expect(ids).toContain(IDS.ak1);
    expect(ids).toContain(IDS.ar1);

    const create = await app.inject({
      method: 'POST', url, headers: auth(TOKENS.ak1),
      payload: {
        full_name: 'SK Buatan AK', phone: phone('910'), password: 'rahasia123',
        role: 'STAF_KEUANGAN', branch_id: IDS.branch1,
      },
    });
    expect(create.statusCode).toBe(201);
  });

  test('PETUGAS dan STAF ditolak 403 pada endpoint akun manajer', async () => {
    const app = await getApp();
    const pet = await app.inject({ method: 'GET', url, headers: auth(TOKENS.pet1) });
    expect(pet.statusCode).toBe(403);
    const staf = await app.inject({ method: 'GET', url, headers: auth(TOKENS.sp) });
    expect(staf.statusCode).toBe(403);
  });
});
