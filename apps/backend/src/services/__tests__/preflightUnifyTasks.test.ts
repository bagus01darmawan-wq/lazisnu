/**
 * Fixture konflik untuk preflight Q1: dua hasil efektif pada satu kaleng/periode
 * dari dua segmen assignment. Query dieksekusi langsung dari berkas SQL agar
 * yang diuji adalah query yang benar-benar dipakai operator.
 */
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../config/database';
import * as schema from '../../database/schema';

const TAG = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const IDS = {
  district: randomUUID(),
  branch: randomUUID(),
  user1: randomUUID(),
  user2: randomUUID(),
  officer1: randomUUID(),
  officer2: randomUUID(),
  can: randomUUID(),
  assignment1: randomUUID(),
  assignment2: randomUUID(),
  visitIsi: randomUUID(),
  visitIsiUnproven: randomUUID(),
  visitWrongLink: randomUUID(),
  collectionSuperseded: randomUUID(),
  visitKosongKonflik: randomUUID(),
  visitKosongOther: randomUUID(),
  visitKosongUnlinked: randomUUID(),
  visitKosongLinked: randomUUID(),
  collectionLinked: randomUUID(),
};

const preflightPath = path.resolve(
  __dirname,
  '../../../scripts/preflight-unify-tasks.sql',
);

function q2Sql(): string {
  const text = fs.readFileSync(preflightPath, 'utf8');
  const start = text.indexOf('\\if :has_source_visit_id');
  const elseIdx = text.indexOf('\\else', start);
  const end = text.indexOf('\\endif', elseIdx);
  if (start < 0 || elseIdx < 0 || end < 0) throw new Error('cabang Q2 tidak ditemukan di preflight');
  return text.slice(start + '\\if :has_source_visit_id'.length, elseIdx).trim();
}

function q1Sql(): string {
  const text = fs.readFileSync(preflightPath, 'utf8');
  const start = text.indexOf("\\echo 'Q1.");
  const end = text.indexOf("\\echo 'Q2.");
  if (start < 0 || end < 0) throw new Error('Q1 tidak ditemukan di preflight');
  return text.slice(start, end).replace(/^\\echo[^\n]*\n/, '').trim();
}

describe('preflight unify tasks — Q1', () => {
  beforeAll(async () => {
    await db.insert(schema.districts).values({
      id: IDS.district,
      code: `PFD${TAG}`,
      name: 'Kecamatan Preflight',
      regionCode: '41',
    });
    await db.insert(schema.branches).values({
      id: IDS.branch,
      districtId: IDS.district,
      code: `PFB${TAG}`,
      name: 'Ranting Preflight',
    });
    await db.insert(schema.users).values([
      {
        id: IDS.user1,
        email: `pf1.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Petugas Preflight 1',
        phone: `6285501${TAG}`,
        role: 'PETUGAS',
        districtId: IDS.district,
        branchId: IDS.branch,
      },
      {
        id: IDS.user2,
        email: `pf2.${TAG}@example.test`,
        passwordHash: 'x',
        fullName: 'Petugas Preflight 2',
        phone: `6285502${TAG}`,
        role: 'PETUGAS',
        districtId: IDS.district,
        branchId: IDS.branch,
      },
    ]);
    await db.insert(schema.officers).values([
      {
        id: IDS.officer1,
        userId: IDS.user1,
        employeeCode: `PF1${TAG}`,
        fullName: 'Petugas Preflight 1',
        phone: `6285501${TAG}`,
        districtId: IDS.district,
        branchId: IDS.branch,
        isActive: true,
      },
      {
        id: IDS.officer2,
        userId: IDS.user2,
        employeeCode: `PF2${TAG}`,
        fullName: 'Petugas Preflight 2',
        phone: `6285502${TAG}`,
        districtId: IDS.district,
        branchId: IDS.branch,
        isActive: true,
      },
    ]);
    await db.insert(schema.cans).values({
      id: IDS.can,
      branchId: IDS.branch,
      ownerName: 'Warga Konflik Preflight',
      ownerWhatsapp: `6285503${TAG}`,
      condition: 'AKTIF',
      isActive: true,
    });
    await db.insert(schema.assignments).values([
      {
        id: IDS.assignment1,
        canId: IDS.can,
        officerId: IDS.officer1,
        periodYear: 2031,
        periodMonth: 1,
        status: 'COMPLETED',
      },
      {
        id: IDS.assignment2,
        canId: IDS.can,
        officerId: IDS.officer2,
        periodYear: 2031,
        periodMonth: 1,
        status: 'COMPLETED',
      },
    ]);
    await db.insert(schema.collections).values([
      {
        id: IDS.collectionSuperseded,
        assignmentId: IDS.assignment1,
        canId: IDS.can,
        officerId: IDS.officer1,
        nominal: BigInt(10000),
        resultOutcome: 'BERISI',
        collectedAt: new Date('2031-01-05T03:00:00.000Z'),
        syncStatus: 'COMPLETED',
        submitSequence: 1,
      },
      {
        assignmentId: IDS.assignment2,
        canId: IDS.can,
        officerId: IDS.officer2,
        nominal: BigInt(20000),
        offlineId: `preflight-isi-${TAG}`,
        resultOutcome: 'BERISI',
        collectedAt: new Date('2031-01-05T04:00:00.000Z'),
        syncStatus: 'COMPLETED',
        submitSequence: 1,
      },
    ]);
    await db.insert(schema.canVisits).values([
      {
        id: IDS.visitIsi,
        canId: IDS.can,
        officerId: IDS.officer2,
        assignmentId: IDS.assignment2,
        offlineId: `preflight-isi-${TAG}`,
        periodYear: 2031,
        periodMonth: 1,
        purpose: 'VERIFIKASI',
        outcome: 'ISI',
        visitedAt: new Date('2031-01-05T04:00:00.000Z'),
      },
      {
        id: IDS.visitIsiUnproven,
        canId: IDS.can,
        officerId: IDS.officer1,
        assignmentId: IDS.assignment1,
        periodYear: 2031,
        periodMonth: 1,
        purpose: 'VERIFIKASI',
        outcome: 'ISI',
        visitedAt: new Date('2031-01-05T06:00:00.000Z'),
      },
      {
        id: IDS.visitWrongLink,
        canId: IDS.can,
        officerId: IDS.officer2,
        assignmentId: IDS.assignment2,
        offlineId: `preflight-conflict-${TAG}`,
        periodYear: 2031,
        periodMonth: 1,
        purpose: 'VERIFIKASI',
        outcome: 'ISI',
        visitedAt: new Date('2031-01-05T05:00:00.000Z'),
      },
      {
        id: IDS.visitKosongKonflik,
        canId: IDS.can,
        officerId: IDS.officer1,
        assignmentId: IDS.assignment1,
        periodYear: 2031,
        periodMonth: 1,
        purpose: 'VERIFIKASI',
        outcome: 'KOSONG',
        visitedAt: new Date('2031-01-05T07:00:00.000Z'),
        reasonCode: 'OWNER_ABSENT',
      },
      {
        id: IDS.visitKosongOther,
        canId: IDS.can,
        officerId: IDS.officer2,
        assignmentId: IDS.assignment2,
        periodYear: 2031,
        periodMonth: 1,
        purpose: 'VERIFIKASI',
        outcome: 'KOSONG',
        visitedAt: new Date('2031-01-05T08:00:00.000Z'),
        reasonCode: 'OWNER_ABSENT',
      },
      {
        id: IDS.visitKosongUnlinked,
        canId: IDS.can,
        officerId: IDS.officer1,
        assignmentId: null,
        periodYear: 2031,
        periodMonth: 1,
        purpose: 'VERIFIKASI',
        outcome: 'KOSONG',
        visitedAt: new Date('2031-01-05T09:00:00.000Z'),
        reasonCode: 'OWNER_ABSENT',
      },
      {
        id: IDS.visitKosongLinked,
        canId: IDS.can,
        officerId: IDS.officer1,
        assignmentId: IDS.assignment1,
        periodYear: 2031,
        periodMonth: 1,
        purpose: 'VERIFIKASI',
        outcome: 'KOSONG',
        visitedAt: new Date('2031-01-05T10:00:00.000Z'),
        reasonCode: 'OWNER_ABSENT',
      },
    ]);
    // Tertaut rantai koreksi (setelah visit ada): TERTAUT via source_visit_id.
    await db.insert(schema.collections).values({
      id: IDS.collectionLinked,
      assignmentId: IDS.assignment1,
      canId: IDS.can,
      officerId: IDS.officer1,
      nominal: BigInt(5000),
      resultOutcome: 'BERISI',
      collectedAt: new Date('2031-01-05T05:00:00.000Z'),
      syncStatus: 'COMPLETED',
      submitSequence: 2,
      offlineId: `preflight-conflict-${TAG}`,
      sourceVisitId: IDS.visitKosongLinked,
      correctionOperationId: `preflight-linked-${TAG}`,
    });
  });

  afterAll(async () => {
    await db.execute(sql`DROP RULE IF EXISTS disable_delete_koleksi ON collections`);
    try {
      await db.delete(schema.collections).where(eq(schema.collections.canId, IDS.can));
      await db.delete(schema.canVisits).where(inArray(schema.canVisits.id, [
        IDS.visitIsi,
        IDS.visitIsiUnproven,
        IDS.visitWrongLink,
        IDS.visitKosongKonflik,
        IDS.visitKosongOther,
        IDS.visitKosongUnlinked,
        IDS.visitKosongLinked,
      ]));
      await db.delete(schema.assignments).where(inArray(schema.assignments.id, [
        IDS.assignment1,
        IDS.assignment2,
      ]));
      await db.delete(schema.cans).where(eq(schema.cans.id, IDS.can));
      await db.delete(schema.officers).where(inArray(schema.officers.id, [
        IDS.officer1,
        IDS.officer2,
      ]));
      await db.delete(schema.users).where(inArray(schema.users.id, [IDS.user1, IDS.user2]));
      await db.delete(schema.branches).where(eq(schema.branches.id, IDS.branch));
      await db.delete(schema.districts).where(eq(schema.districts.id, IDS.district));
    } finally {
      await db.execute(sql`CREATE OR REPLACE RULE disable_delete_koleksi AS ON DELETE TO collections DO INSTEAD NOTHING`);
    }
  });

  it('menemukan dua hasil efektif lintas assignment pada kaleng/periode yang sama', async () => {
    const rows = await db.execute(sql.raw(q1Sql())) as unknown as Array<{
      can_id: string;
      effective_results: number;
    }>;
    const conflict = rows.find((row) => row.can_id === IDS.can);
    expect(conflict).toBeDefined();
    expect(Number(conflict?.effective_results)).toBe(2);
  });

  it('Q2 hanya menautkan versi efektif dengan sumber dan identitas yang cocok', async () => {
    const rows = await db.execute(sql.raw(q2Sql())) as unknown as Array<{
      kategori: string;
      visit_id: string;
      collection_id: string;
    }>;
    const mine = rows.filter((row) => IDS_visit_set.has(row.visit_id));
    const tertaut = mine.filter((r) => r.kategori === 'TERTAUT').map((r) => r.visit_id);
    const konflik = mine.filter((r) => r.kategori === 'KONFLIK').map((r) => r.visit_id);
    const perlu = mine.filter((r) => r.kategori === 'PERLU_REKONSILIASI').map((r) => r.visit_id);
    // TERTAUT hanya untuk visit yang terbukti satu kejadian/tertaut rantai.
    expect(tertaut.length).toBeGreaterThan(0);
    expect(tertaut.every((id) => ([IDS.visitIsi, IDS.visitKosongLinked] as string[]).includes(id))).toBe(true);
    expect(tertaut).toContain(IDS.visitIsi);
    expect(tertaut).toContain(IDS.visitKosongLinked);
    // Konflik asli tetap terdeteksi lintas petugas pada assignment yang sama.
    expect(konflik).toContain(IDS.visitKosongKonflik);
    expect(konflik).toContain(IDS.visitKosongOther);
    expect(perlu).toContain(IDS.visitKosongUnlinked);
    expect(perlu).toContain(IDS.visitIsiUnproven);
    expect(mine).toContainEqual(expect.objectContaining({
      visit_id: IDS.visitWrongLink,
      collection_id: IDS.collectionLinked,
      kategori: 'KONFLIK',
    }));
    expect(mine.some((r) => r.collection_id === IDS.collectionSuperseded)).toBe(false);
  });

  it('Q2 punya guard pra/pasca migrasi 0033 tanpa referensi kolom di cabang pra', () => {
    const text = fs.readFileSync(preflightPath, 'utf8');
    const q2Start = text.indexOf("\\echo 'Q2.");
    const q3Start = text.indexOf("\\echo 'Q3.");
    const q2 = text.slice(q2Start, q3Start);
    const ifIdx = q2.indexOf('\\if :has_source_visit_id');
    expect(q2.indexOf('information_schema.columns')).toBeGreaterThanOrEqual(0);
    expect(ifIdx).toBeGreaterThan(q2.indexOf('information_schema.columns'));
    const elseIdx = q2.indexOf('\\else', ifIdx);
    const endIdx = q2.indexOf('\\endif', elseIdx);
    expect(elseIdx).toBeGreaterThan(ifIdx);
    expect(endIdx).toBeGreaterThan(elseIdx);
    const postBranch = q2.slice(ifIdx, elseIdx);
    const preBranch = q2
      .slice(elseIdx, endIdx)
      .split('\n')
      .filter((line) => !line.trim().startsWith('\\echo'))
      .join('\n');
    expect(postBranch).toMatch(/WITH collection_latest AS/);
    expect(preBranch).not.toMatch(/source_visit_id/);
    expect(preBranch).toMatch(/PERLU_REKONSILIASI/);
  });

  it('Q9 punya guard pra/pasca migrasi 0032 tanpa referensi kolom di cabang pra', () => {
    const text = fs.readFileSync(preflightPath, 'utf8');
    const q9Start = text.indexOf("\\echo 'Q9.");
    const q10Start = text.indexOf("\\echo 'Q10.");
    const q9 = text.slice(q9Start, q10Start);
    const ifIdx = q9.indexOf('\\if :has_task_id');
    const elseIdx = q9.indexOf('\\else', ifIdx);
    const endIdx = q9.indexOf('\\endif', elseIdx);
    expect(ifIdx).toBeGreaterThanOrEqual(0);
    expect(elseIdx).toBeGreaterThan(ifIdx);
    expect(endIdx).toBeGreaterThan(elseIdx);
    const preSqlish = q9
      .slice(elseIdx, endIdx)
      .split('\n')
      .filter((line) => !line.trim().startsWith('\\echo'))
      .join('\n');
    expect(preSqlish).not.toMatch(/task_id/);
  });

  it('preflight memaksa penghentian pada error SQL pertama (ON_ERROR_STOP selalu aktif)', () => {
    const text = fs.readFileSync(preflightPath, 'utf8');
    const setAt = text.indexOf('\\set ON_ERROR_STOP');
    const firstDataEcho = text.indexOf("\\echo 'Q1.");
    expect(setAt).toBeGreaterThanOrEqual(0);
    // ON_ERROR_STOP diset SEBELUM statement data apa pun (baris tanpa versi baris apa pun).
    expect(setAt).toBeLessThan(firstDataEcho);
    // Contoh pemanggilan header dan skrip sama-sama berhenti pada error → bukan "bersih" palsu.
    expect(text).toContain('ON_ERROR_STOP=1');
    // Skrip tetap read-only: tidak ada statement yang menulis data.
    expect(text).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\s+(INTO|TABLE|INDEX|VIEW|OR\s+REPLACE)/i);
  });
});

const IDS_visit_set = new Set<string>([
  IDS.visitIsi,
  IDS.visitIsiUnproven,
  IDS.visitWrongLink,
  IDS.visitKosongKonflik,
  IDS.visitKosongOther,
  IDS.visitKosongUnlinked,
  IDS.visitKosongLinked,
]);
