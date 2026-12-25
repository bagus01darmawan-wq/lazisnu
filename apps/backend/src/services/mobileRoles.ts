/**
 * C1-T9 — Layanan peran mobile (1 APK, tampil beda per kartu).
 *
 * Penjaga tetap di server (routes + service induk); fungsi di sini hanya
 * merangkum data baca per peran dari tabel yang sudah ada:
 * - `getPeriodInfo`: batas + status + countdown satu periode (murni tanggal,
 *   tanpa DB — dipakai chip toleransi & countdown semua peran).
 * - `saveDeviceToken`: simpan fcm_token milik sendiri (fondasi push T11).
 * - `getStafSummary`: ringkasan Staf Pengumpulan (setuju/monitor).
 * - `getKeuanganInbox`: antrean countersign Staf Keuangan.
 */
import { db } from '../config/database';
import * as schema from '../database/schema';
import { and, eq, ne, sql } from 'drizzle-orm';
import { Errors } from '../utils/errorCatalog';
import { insertActivityLog } from './auditLogService';
import {
  buildPeriodBoundaries,
  periodKey,
  resolvePeriodStatus,
} from './periodCalendar';
import { isEscalated } from './periodDrafts';
import type { SubmissionActor } from './ppkSubmissions';

export interface PeriodInfo {
  period: string;
  period_year: number;
  period_month: number;
  assign_date: Date;
  due_date: Date;
  tolerance_end: Date;
  period_status: 'OPEN' | 'TOLERANCE' | 'LOCKED' | 'DIBUKA_SEBAGIAN';
  /** Sisa hari penjemputan s/d due (tgl 27); 0 bila lewat. */
  days_to_due: number;
  /** Sisa hari s/d kunci keras (tgl 9 bln berikut 23:59); 0 bila terkunci. */
  days_to_lock: number;
  /** True bila masih dalam masa toleransi 28–9. */
  in_tolerance: boolean;
}

export function getPeriodInfo(year: number, month: number, now: Date = new Date()): PeriodInfo {
  let b: ReturnType<typeof buildPeriodBoundaries>;
  try {
    b = buildPeriodBoundaries(year, month);
  } catch {
    throw Errors.VALIDATION_ERROR('Periode tidak valid (year 2020–2100, month 1–12).');
  }
  const status = resolvePeriodStatus(now, b);
  const dayMs = 24 * 3_600_000;
  return {
    period: periodKey(year, month),
    period_year: year,
    period_month: month,
    assign_date: b.assignDate,
    due_date: b.dueDate,
    tolerance_end: b.toleranceEnd,
    period_status: status,
    days_to_due: Math.max(0, Math.ceil((b.dueDate.getTime() - now.getTime()) / dayMs)),
    days_to_lock: Math.max(0, Math.ceil((b.toleranceEnd.getTime() - now.getTime()) / dayMs)),
    in_tolerance: status === 'TOLERANCE',
  };
}

function normalizeDeviceToken(fcmToken: string): string {
  const token = (fcmToken ?? '').trim();
  if (token.length < 1 || token.length > 255) {
    throw Errors.VALIDATION_ERROR('fcm_token wajib 1–255 karakter.');
  }
  return token;
}

/** Claim the installation for the authenticated account, not for a user in the body. */
export async function saveDeviceToken(userId: string, fcmToken: string): Promise<{ saved: boolean }> {
  const token = normalizeDeviceToken(fcmToken);
  await db.transaction(async (tx) => {
    // Serialize concurrent claims for the same token. The database index
    // enforces the invariant even outside this API.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(48180, hashtext(${token}))`);
    const now = new Date();
    await tx.update(schema.users).set({ fcmToken: null, updatedAt: now })
      .where(and(eq(schema.users.fcmToken, token), ne(schema.users.id, userId)));
    const updated = await tx.update(schema.users).set({ fcmToken: token, updatedAt: now })
      .where(and(eq(schema.users.id, userId), eq(schema.users.isActive, true)))
      .returning({ id: schema.users.id });
    if (updated.length === 0) throw Errors.VALIDATION_ERROR('Pengguna aktif tidak ditemukan');
  });
  // K3 (review-T9): jejak audit agar T11 mudah menelusur token yang dipakai.
  try {
    await insertActivityLog({
      userId,
      officerId: null,
      actionType: 'DEVICE_TOKEN_SAVED',
      entityType: 'user',
      entityId: userId,
      oldData: null,
      newData: { token_updated: true },
      ipAddress: 'device-token',
      userAgent: null,
    });
  } catch {
    // Audit tak boleh menggagalkan simpan yang sah.
  }
  return { saved: true };
}

/** A delayed logout cannot unbind another account or a newer token. */
export async function removeDeviceToken(userId: string, fcmToken: string): Promise<{ removed: boolean }> {
  const token = normalizeDeviceToken(fcmToken);
  const removed = await db.update(schema.users).set({ fcmToken: null, updatedAt: new Date() })
    .where(and(eq(schema.users.id, userId), eq(schema.users.fcmToken, token)))
    .returning({ id: schema.users.id });
  return { removed: removed.length === 1 };
}

export interface StafSummary {
  period: string;
  period_status: string;
  // K1 (review-T9): countdown nyata dari server agar pengingat klien jujur.
  days_to_due: number;
  days_to_lock: number;
  in_tolerance: boolean;
  scope: { kind: 'RANTING' | 'PROGRAM_MWC'; branch_id: string | null; district_id: string | null };
  drafts: { pending: number; escalated: number; approved: number };
  ppk: { final_count: number; total_count: number };
  tugas_active: number;
}

/**
 * Ringkasan Staf Pengumpulan: draft menunggu/eskalasi/disetujui + progres
 * PPK + sisa ACTIVE dalam scope-nya (rantingnya / program MWC distriknya).
 */
export async function getStafSummary(
  actor: SubmissionActor,
  year: number,
  month: number,
  now: Date = new Date(),
): Promise<StafSummary> {
  if (actor.role !== 'STAF_PENGUMPULAN') {
    throw Errors.FORBIDDEN('Hanya Staf Bid. Pengumpulan');
  }
  try {
    buildPeriodBoundaries(year, month);
  } catch {
    throw Errors.VALIDATION_ERROR('Periode tidak valid (year 2020–2100, month 1–12).');
  }
  const countdown = getPeriodInfo(year, month, now);
  const periodStatus = countdown.period_status;

  // Scope: ranting (branchId) atau program MWC distrik (districtId).
  let draftBranchIds: string[];
  let ppkBranchIds: string[];
  let scope: StafSummary['scope'];
  if (actor.branchId) {
    draftBranchIds = [actor.branchId];
    ppkBranchIds = [actor.branchId];
    scope = { kind: 'RANTING', branch_id: actor.branchId, district_id: actor.districtId ?? null };
  } else if (actor.districtId) {
    const progs = await db
      .select({ id: schema.branches.id })
      .from(schema.branches)
      .where(and(eq(schema.branches.districtId, actor.districtId), eq(schema.branches.kind, 'PROGRAM_MWC')));
    draftBranchIds = progs.map((p) => p.id);
    ppkBranchIds = progs.map((p) => p.id);
    scope = { kind: 'PROGRAM_MWC', branch_id: null, district_id: actor.districtId };
  } else {
    throw Errors.FORBIDDEN_SCOPE('Akun staf tanpa scope ranting/distrik');
  }

  let pending = 0;
  let escalated = 0;
  let approved = 0;
  for (const branchId of draftBranchIds) {
    const d = await db.query.periodDrafts.findFirst({
      where: and(
        eq(schema.periodDrafts.periodYear, year),
        eq(schema.periodDrafts.periodMonth, month),
        eq(schema.periodDrafts.branchId, branchId),
      ),
      columns: { status: true, preparedAt: true },
    });
    if (!d) continue;
    if (d.status === 'APPROVED') approved += 1;
    else if (isEscalated(d.preparedAt, now)) escalated += 1;
    else pending += 1;
  }

  let finalCount = 0;
  let totalCount = 0;
  let tugasActive = 0;
  for (const branchId of ppkBranchIds) {
    const subs = await db.query.ppkSubmissions.findMany({
      where: and(
        eq(schema.ppkSubmissions.branchId, branchId),
        eq(schema.ppkSubmissions.periodYear, year),
        eq(schema.ppkSubmissions.periodMonth, month),
      ),
      columns: { status: true, officerId: true },
    });
    totalCount += subs.length;
    finalCount += subs.filter((s) => s.status === 'FINAL').length;
    for (const s of subs) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.assignments)
        .where(
          and(
            eq(schema.assignments.officerId, s.officerId),
            eq(schema.assignments.periodYear, year),
            eq(schema.assignments.periodMonth, month),
            eq(schema.assignments.status, 'ACTIVE'),
          ),
        );
      tugasActive += n;
    }
  }

  return {
    period: periodKey(year, month),
    period_status: periodStatus,
    days_to_due: countdown.days_to_due,
    days_to_lock: countdown.days_to_lock,
    in_tolerance: countdown.in_tolerance,
    scope,
    drafts: { pending, escalated, approved },
    ppk: { final_count: finalCount, total_count: totalCount },
    tugas_active: tugasActive,
  };
}

export interface KeuanganInboxItem {
  kind: 'ppk';
  submission_id: string;
  branch_id: string;
  branch_name: string;
  officer_name: string | null;
  total: number;
  status: string;
  version: number;
  needs_force: boolean;
}

export interface KeuanganInbox {
  period: string;
  items: KeuanganInboxItem[];
}

/**
 * Antrean Bendahara Ranting: hanya BA PPK berstatus PPK_SIGNED yang menunggu
 * counter-sign. Sesudahnya status FINAL berarti periode selesai.
 */
export async function getKeuanganInbox(
  actor: SubmissionActor,
  year: number,
  month: number,
): Promise<KeuanganInbox> {
  if (actor.role !== 'STAF_KEUANGAN') {
    throw Errors.FORBIDDEN('Hanya Staf Keuangan');
  }
  try {
    buildPeriodBoundaries(year, month);
  } catch {
    throw Errors.VALIDATION_ERROR('Periode tidak valid (year 2020–2100, month 1–12).');
  }
  const items: KeuanganInboxItem[] = [];

  if (actor.branchId) {
    // Keuangan ranting: PPK_SIGNED rantingnya.
    const subs = await db.query.ppkSubmissions.findMany({
      where: and(
        eq(schema.ppkSubmissions.branchId, actor.branchId),
        eq(schema.ppkSubmissions.periodYear, year),
        eq(schema.ppkSubmissions.periodMonth, month),
        eq(schema.ppkSubmissions.status, 'PPK_SIGNED'),
      ),
      with: {
        officer: { columns: { fullName: true } },
        branch: { columns: { name: true } },
      },
    });
    for (const s of subs) {
      const [{ n: activeLeft }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.assignments)
        .where(
          and(
            eq(schema.assignments.officerId, s.officerId),
            eq(schema.assignments.periodYear, year),
            eq(schema.assignments.periodMonth, month),
            eq(schema.assignments.status, 'ACTIVE'),
          ),
        );
      items.push({
        kind: 'ppk',
        submission_id: s.id,
        branch_id: s.branchId,
        branch_name: s.branch?.name ?? '',
        officer_name: s.officer?.fullName ?? null,
        total: Number(s.totalAmount),
        status: s.status,
        version: s.version,
        needs_force: activeLeft > 0,
      });
    }

  } else if (!actor.districtId) {
    throw Errors.FORBIDDEN_SCOPE('Akun keuangan tanpa scope ranting/distrik');
  }

  return { period: periodKey(year, month), items };
}

export interface RantingSetoranItem {
  kind: 'ppk';
  submission_id: string;
  branch_id: string;
  branch_name: string;
  officer_name: string | null;
  total: number;
  status: string;
  version: number;
  /** Masih ada tugas ACTIVE pada periode ini — jalur macet yang di-force AR. */
  needs_force: boolean;
}

export interface RantingSetoranList {
  period: string;
  items: RantingSetoranItem[];
}

/**
 * Daftar setoran PPK untuk Admin Ranting (tab Rekap): semua status
 * (DRAFT/PPK_SIGNED/FINAL) pada satu periode tampilan, ter-scope ke ranting
 * aktor. Berbeda dengan inbox Staf Keuangan yang hanya PPK_SIGNED menunggu
 * counter-sign; penanda needs_force (sisa tugas ACTIVE) menjadi pintu masuk
 * force-finalize oleh AR.
 */
export async function getRantingSetoranList(
  actor: SubmissionActor,
  year: number,
  month: number,
): Promise<RantingSetoranList> {
  if (actor.role !== 'ADMIN_RANTING') {
    throw Errors.FORBIDDEN('Hanya Admin Ranting');
  }
  if (!actor.branchId) {
    throw Errors.FORBIDDEN_SCOPE('Akun Admin Ranting tanpa scope ranting');
  }
  try {
    buildPeriodBoundaries(year, month);
  } catch {
    throw Errors.VALIDATION_ERROR('Periode tidak valid (year 2020–2100, month 1–12).');
  }

  const subs = await db.query.ppkSubmissions.findMany({
    where: and(
      eq(schema.ppkSubmissions.branchId, actor.branchId),
      eq(schema.ppkSubmissions.periodYear, year),
      eq(schema.ppkSubmissions.periodMonth, month),
    ),
    with: {
      officer: { columns: { fullName: true } },
      branch: { columns: { name: true } },
    },
  });

  const items: RantingSetoranItem[] = [];
  for (const s of subs) {
    const [{ n: activeLeft }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.assignments)
      .where(
        and(
          eq(schema.assignments.officerId, s.officerId),
          eq(schema.assignments.periodYear, year),
          eq(schema.assignments.periodMonth, month),
          eq(schema.assignments.status, 'ACTIVE'),
        ),
      );
    items.push({
      kind: 'ppk',
      submission_id: s.id,
      branch_id: s.branchId,
      branch_name: s.branch?.name ?? '',
      officer_name: s.officer?.fullName ?? null,
      total: Number(s.totalAmount),
      status: s.status,
      version: s.version,
      needs_force: activeLeft > 0,
    });
  }

  return { period: periodKey(year, month), items };
}

export interface KeuanganHistoryItem {
  id: string;
  period: string;
  period_year: number;
  period_month: number;
  officer_name: string | null;
}

/**
 * Arsip Bendahara Ranting: BA PPK berstatus FINAL pada satu periode —
 * satu baris per PPK di rantingnya. Dipakai kartu "Riwayat Berita Acara"
 * untuk unduh PDF; antrean kerja tetap di getKeuanganInbox.
 */
export async function getKeuanganHistory(
  actor: SubmissionActor,
  year: number,
  month: number,
): Promise<{ period: string; items: KeuanganHistoryItem[] }> {
  if (actor.role !== 'STAF_KEUANGAN') {
    throw Errors.FORBIDDEN('Hanya Staf Keuangan');
  }
  try {
    buildPeriodBoundaries(year, month);
  } catch {
    throw Errors.VALIDATION_ERROR('Periode tidak valid (year 2020–2100, month 1–12).');
  }
  if (!actor.branchId) {
    throw Errors.FORBIDDEN_SCOPE('Akun keuangan tanpa scope ranting/distrik');
  }

  const subs = await db.query.ppkSubmissions.findMany({
    where: and(
      eq(schema.ppkSubmissions.branchId, actor.branchId),
      eq(schema.ppkSubmissions.periodYear, year),
      eq(schema.ppkSubmissions.periodMonth, month),
      eq(schema.ppkSubmissions.status, 'FINAL'),
    ),
    with: {
      officer: { columns: { fullName: true } },
    },
  });

  const items = subs
    .map(s => ({
      id: s.id,
      period: periodKey(year, month),
      period_year: year,
      period_month: month,
      officer_name: s.officer?.fullName ?? null,
    }))
    .sort((a, b) => (a.officer_name ?? '').localeCompare(b.officer_name ?? '', 'id'));

  return { period: periodKey(year, month), items };
}
