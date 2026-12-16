/**
 * Productivity Service — angka produktivitas PPK per scope + periode.
 *
 * Prinsip (sama dengan overviewService):
 * 1. Semua filter scope & periode di SQL, bukan JavaScript.
 * 2. Hasil memakai `sync_status = COMPLETED` dan `getLatestCollectionCondition()`
 *    — resubmit dihitung sekali. Tindakan Dikembalikan/Tidak Dikunjungi dibaca
 *    dari catatan kunjungan terbaru per kaleng dan periode tugas.
 * 3. Atribusi wilayah memakai `cans.branch_id` (pemilik kaleng).
 * 4. Target dihitung per tugas logis (baris REASSIGNED tidak menambah target).
 *
 * Batasan jujur `reactivated`: dihitung dari proposal APPROVED → AKTIF.
 * Reaktivasi jalur cepat (`PUT /cans/:id`) dan restore otomatis lewat koreksi
 * tidak menulis proposal sehingga tidak tercakup.
 */
import { db } from '../config/database';
import * as schema from '../database/schema';
import { and, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { getLatestCollectionCondition } from './collectionSubmission';
import {
  inAssignmentPeriod,
  inSelectedMonths,
  scopeCondition,
  type OverviewScopeInput,
} from './overviewService';

/** Kaleng aktif kembali: proposal APPROVED → AKTIF pada periode. */
export async function getReactivatedCount(
  scope: OverviewScopeInput,
  year: number,
  months: number[],
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.canConditionProposals)
    .innerJoin(schema.cans, eq(schema.canConditionProposals.canId, schema.cans.id))
    .where(and(
      scopeCondition(scope),
      eq(schema.canConditionProposals.status, 'APPROVED'),
      eq(schema.canConditionProposals.toCondition, 'AKTIF'),
      isNotNull(schema.canConditionProposals.approvedAt),
      inSelectedMonths(schema.canConditionProposals.approvedAt, year, months),
    ));
  return Number(row?.count ?? 0);
}

/** Hasil jemput agregat: dijemput + kosong (nominal 0) pada periode. */
export async function getCollectionOutcome(
  scope: OverviewScopeInput,
  year: number,
  months: number[],
): Promise<{ collected: number; empty: number }> {
  const [row, collectionKeys, legacyEmptyKeys] = await Promise.all([
    db
      .select({
        collected: sql<number>`count(*)::int`,
        empty: sql<number>`count(*) filter (where ${schema.collections.nominal} = 0)::int`,
      })
      .from(schema.collections)
      .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
      .innerJoin(schema.cans, eq(schema.collections.canId, schema.cans.id))
      .where(and(
        scopeCondition(scope),
        eq(schema.collections.syncStatus, 'COMPLETED'),
        getLatestCollectionCondition(),
        inAssignmentPeriod(year, months),
      )),
    db.selectDistinct({
      canId: schema.collections.canId,
      periodYear: schema.assignments.periodYear,
      periodMonth: schema.assignments.periodMonth,
    })
      .from(schema.collections)
      .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
      .innerJoin(schema.cans, eq(schema.collections.canId, schema.cans.id))
      .where(and(
        scopeCondition(scope),
        eq(schema.collections.syncStatus, 'COMPLETED'),
        getLatestCollectionCondition(),
        inAssignmentPeriod(year, months),
      )),
    db.selectDistinct({
      canId: schema.canVisits.canId,
      periodYear: schema.canVisits.periodYear,
      periodMonth: schema.canVisits.periodMonth,
    })
      .from(schema.canVisits)
      .innerJoin(schema.cans, eq(schema.canVisits.canId, schema.cans.id))
      .where(and(
        scopeCondition(scope),
        eq(schema.canVisits.outcome, 'KOSONG'),
        eq(schema.canVisits.periodYear, year),
        inArray(schema.canVisits.periodMonth, months),
      )),
  ]);

  const keys = new Set(
    collectionKeys.map((item) => `${item.canId}:${item.periodYear}-${item.periodMonth}`),
  );
  let legacyEmpty = 0;
  for (const item of legacyEmptyKeys) {
    const key = `${item.canId}:${item.periodYear}-${item.periodMonth}`;
    if (!keys.has(key)) legacyEmpty += 1;
  }

  return {
    collected: Number(row[0]?.collected ?? 0) + legacyEmpty,
    empty: Number(row[0]?.empty ?? 0) + legacyEmpty,
  };
}

export interface OfficerProductivityItem {
  officer_id: string;
  full_name: string;
  employee_code: string;
  branch_id: string;
  branch_name: string;
  /** Target tugas logis pada periode (REASSIGNED tidak dihitung). */
  assigned: number;
  berisi: number;
  kosong: number;
  dikembalikan: number;
  tidak_dijemput: number;
  belum_selesai: number;
}

function periodKey(year: number, month: number): string {
  return `${year}-${month}`;
}

/**
 * Produktivitas per PPK. Target diatribusikan ke petugas assignment; hasil
 * ke petugas pelaksana. Keduanya sengaja tidak dipaksakan sama ketika tugas
 * ditransfer, tetapi tidak boleh ada hasil yang hilang atau dihitung dua kali.
 */
export async function getOfficerProductivity(
  scope: OverviewScopeInput,
  year: number,
  months: number[],
): Promise<OfficerProductivityItem[]> {
  const officerScope = scope.branchId
    ? eq(schema.officers.branchId, scope.branchId)
    : inArray(
      schema.officers.branchId,
      db.select({ id: schema.branches.id }).from(schema.branches)
        .where(eq(schema.branches.districtId, scope.districtId)),
    );

  const [officers, taskRows, collectionRows, visitRows] = await Promise.all([
    db.select({
      id: schema.officers.id,
      fullName: schema.officers.fullName,
      employeeCode: schema.officers.employeeCode,
      branchId: schema.officers.branchId,
      branchName: schema.branches.name,
    })
      .from(schema.officers)
      .innerJoin(schema.branches, eq(schema.officers.branchId, schema.branches.id))
      .where(officerScope),

    db.select({
      officerId: schema.assignments.officerId,
      assigned: sql<number>`count(*)::int`,
      tidakDijemput: sql<number>`count(*) filter (where ${schema.assignments.status} = 'UNCOLLECTED')::int`,
      belumSelesai: sql<number>`count(*) filter (where ${schema.assignments.status} = 'ACTIVE')::int`,
      dikembalikanAdmin: sql<number>`count(*) filter (
        where ${schema.assignments.status} = 'COMPLETED'
          and ${schema.assignments.closureOutcome} = 'DIKEMBALIKAN_ADMIN'
      )::int`,
    })
      .from(schema.assignments)
      .innerJoin(schema.cans, eq(schema.assignments.canId, schema.cans.id))
      .where(and(
        scopeCondition(scope),
        ne(schema.assignments.status, 'REASSIGNED'),
        inAssignmentPeriod(year, months),
      ))
      .groupBy(schema.assignments.officerId),

    db.select({
      officerId: schema.collections.officerId,
      canId: schema.collections.canId,
      periodYear: schema.assignments.periodYear,
      periodMonth: schema.assignments.periodMonth,
      berisi: sql<number>`count(*) filter (where ${schema.collections.nominal} > 0)::int`,
      kosong: sql<number>`count(*) filter (where ${schema.collections.nominal} = 0)::int`,
    })
      .from(schema.collections)
      .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
      .innerJoin(schema.cans, eq(schema.collections.canId, schema.cans.id))
      .where(and(
        scopeCondition(scope),
        eq(schema.collections.syncStatus, 'COMPLETED'),
        getLatestCollectionCondition(),
        inAssignmentPeriod(year, months),
      ))
      .groupBy(
        schema.collections.officerId,
        schema.collections.canId,
        schema.assignments.periodYear,
        schema.assignments.periodMonth,
      ),

    (async () => {
      const latestVisitRows = db.select({
        officerId: schema.canVisits.officerId,
        canId: schema.canVisits.canId,
        periodYear: schema.canVisits.periodYear,
        periodMonth: schema.canVisits.periodMonth,
        outcome: schema.canVisits.outcome,
        rowNumber: sql<number>`row_number() over (
          partition by ${schema.canVisits.canId}, ${schema.canVisits.periodYear}, ${schema.canVisits.periodMonth}
          order by ${schema.canVisits.visitedAt} desc, ${schema.canVisits.createdAt} desc, ${schema.canVisits.id} desc
        )`.as('visit_row_number'),
      })
        .from(schema.canVisits)
        .innerJoin(schema.cans, eq(schema.canVisits.canId, schema.cans.id))
        .where(and(
          scopeCondition(scope),
          eq(schema.canVisits.purpose, 'VERIFIKASI'),
          eq(schema.canVisits.periodYear, year),
          inArray(schema.canVisits.periodMonth, months),
        ))
        .as('latest_visit_rows');

      return db.select({
        officerId: latestVisitRows.officerId,
        canId: latestVisitRows.canId,
        periodYear: latestVisitRows.periodYear,
        periodMonth: latestVisitRows.periodMonth,
        outcome: latestVisitRows.outcome,
      })
        .from(latestVisitRows)
        .where(eq(latestVisitRows.rowNumber, 1));
    })(),
  ]);

  type OfficerCounts = {
    assigned: number;
    berisi: number;
    kosong: number;
    dikembalikan: number;
    tidak_dijemput: number;
    belum_selesai: number;
  };
  const counts = new Map<string, OfficerCounts>();
  const ensure = (officerId: string): OfficerCounts => {
    const found = counts.get(officerId);
    if (found) return found;
    const created: OfficerCounts = {
      assigned: 0,
      berisi: 0,
      kosong: 0,
      dikembalikan: 0,
      tidak_dijemput: 0,
      belum_selesai: 0,
    };
    counts.set(officerId, created);
    return created;
  };

  for (const row of taskRows) {
    const item = ensure(row.officerId);
    item.assigned = Number(row.assigned);
    item.tidak_dijemput = Number(row.tidakDijemput);
    item.belum_selesai = Number(row.belumSelesai);
    item.dikembalikan += Number(row.dikembalikanAdmin);
  }

  // Satu hasil per (kaleng, periode, petugas pelaksana). Koleksi positif dari
  // alur Masa jeda dan versi koreksi sudah dikolapskan oleh latest-version.
  const collectionKeys = new Set<string>();
  for (const row of collectionRows) {
    const item = ensure(row.officerId);
    item.berisi += Number(row.berisi);
    item.kosong += Number(row.kosong);
    collectionKeys.add(`${row.canId}:${periodKey(row.periodYear, row.periodMonth)}`);
  }

  for (const row of visitRows) {
    const item = ensure(row.officerId);
    const key = `${row.canId}:${periodKey(row.periodYear, row.periodMonth)}`;
    if (row.outcome === 'KOSONG' && !collectionKeys.has(key)) {
      // Kosong lama hanya di can_visits; jangan menambah hasil bila koleksi
      // baru untuk tugas yang sama sudah ada.
      item.kosong += 1;
    }
    if (row.outcome === 'DIKEMBALIKAN') {
      item.dikembalikan += 1;
    }
  }

  return officers
    .filter((o) => counts.has(o.id))
    .map((o) => {
      const item = counts.get(o.id)!;
      return {
        officer_id: o.id,
        full_name: o.fullName,
        employee_code: o.employeeCode,
        branch_id: o.branchId,
        branch_name: o.branchName ?? '',
        assigned: item.assigned,
        berisi: item.berisi,
        kosong: item.kosong,
        dikembalikan: item.dikembalikan,
        tidak_dijemput: item.tidak_dijemput,
        belum_selesai: item.belum_selesai,
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'id'));
}
