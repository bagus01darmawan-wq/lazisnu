import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { eq, and, desc, asc, gte, lte, lt, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { isValidQRCode } from '../../utils/qr';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import {
  getLatestCollectionCondition,
  assertSubmissionOpen,
  sumCollectionsByPeriod,
  submitCollection,
  validateAssignmentForSubmit,
  assertVisitAssignmentRevision,
} from '../../services/collectionSubmission';
import { skipAssignmentSchema, canVisitSchema, canVisitSubmitSchema } from './schemas';
import { AppError, isAppError } from '../../utils/AppError';
import { parseStatsRange, computeMonthsCovered } from '../../utils/statsRange';
import { computeTaskMetrics } from '../../services/taskMetrics';
import {
  actionLabel,
  resolveNonActiveVisit,
  type CanVisitOutcomeValue,
} from '../../services/conditionRules';
import type { CanConditionValue } from '../../services/conditionRules';
import {
  evaluateEmptyStreakForCan,
  getLatestProposalForCan,
} from '../../services/conditionProposalService';
import { assertCanAccess } from '../../services/canService';
import { insertActivityLog } from '../../services/auditLogService';
import { completeOfficerPeriod } from '../../services/periodComplete';
import { getPeriodState, resolveDisplayPeriod } from '../../services/periodState';
import { ensurePeriodCanTask, closeActiveAssignmentsForCan, lockActiveAssignmentsForCan } from '../../services/periodTaskService';
import { currentOperationalPeriod } from '../../utils/operationalTimeZone';
import { ErrorCode, Errors } from '../../utils/errorCatalog';
import {
  classifyScan,
  scanAlreadyCollectedMessage,
  scanClosedMessage,
  scanWrongPeriodMessage,
} from '../../services/scanClassification';
import { CAN_STATE_SOURCE, lockCanRow, recordCanStateChange } from '../../services/canStateHistory';
import {
  deriveIsActive,
  deriveLegacyCondition,
  stateAfterVisitOutcome,
  type CanState,
} from '../../services/canState';

export async function tasksRoutes(fastify: FastifyInstance) {
  // GET /mobile/dashboard
  fastify.get('/dashboard', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const latestCollectionCondition = getLatestCollectionCondition();

      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const weekStart = new Date(today);
      weekStart.setDate(weekStart.getDate() - weekStart.getDay());
      // Kartu bulanan mengikuti periode aksi (display_period), bukan bulan
      // kalender. Hari/Minggu Ini tetap aktivitas wall-clock di bawah.
      const display = (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod(now);
      const periodYear = display.year;
      const periodMonth = display.month;

      // Kompatibilitas APK lama: kartu "tugas kunjungan" dihitung dari tugas
      // kaleng Masa jeda, bukan dari jenis assignment lagi.
      const visitRows = await db
        .select({
          status: schema.assignments.status,
          count: sql<number>`count(*)::int`,
        })
        .from(schema.assignments)
        .innerJoin(schema.cans, eq(schema.assignments.canId, schema.cans.id))
        .where(and(
          eq(schema.assignments.officerId, officerId),
          ne(schema.assignments.status, 'REASSIGNED'),
          eq(schema.cans.condition, 'NON_AKTIF'),
          eq(schema.assignments.periodYear, periodYear),
          eq(schema.assignments.periodMonth, periodMonth),
        ))
        .groupBy(schema.assignments.status);
      const visitTasks = {
        total: visitRows.reduce((sum, row) => sum + Number(row.count), 0),
        completed: Number(visitRows.find((row) => row.status === 'COMPLETED')?.count ?? 0),
      };

      const [todayStats, weekStats, monthStats, pendingAssignments, latestRecent, remainingCount] = await Promise.all([
        db.select({
          collected: sql<number>`count(*)::int`,
          total_nominal: sql<number>`coalesce(sum(${schema.collections.nominal}), 0)::bigint`,
        }).from(schema.collections)
          .where(and(
            eq(schema.collections.officerId, officerId),
            gte(schema.collections.collectedAt, today),
            eq(schema.collections.syncStatus, 'COMPLETED'),
            latestCollectionCondition
          )).then(r => r[0]),
        db.select({
          collected: sql<number>`count(*)::int`,
          total_nominal: sql<number>`coalesce(sum(${schema.collections.nominal}), 0)::bigint`,
        }).from(schema.collections)
          .where(and(
            eq(schema.collections.officerId, officerId),
            gte(schema.collections.collectedAt, weekStart),
            eq(schema.collections.syncStatus, 'COMPLETED'),
            latestCollectionCondition
          )).then(r => r[0]),
        // Statistik bulan berjalan: penjemputan + progres tugas periode berjalan.
        // C1-T12 (§2.2): uang bulan = atribusi PERIODE assignment (helper
        // bersama), bukan bulan collected_at. collected_at 20 Sep–9 Okt milik
        // assignment Sept = pemasukan Sept. Hari/Minggu Ini di bawah tetap
        // wall-clock (aktivitas harian, bukan atribusi).
        Promise.all([
          sumCollectionsByPeriod(db, { officerId, periods: [{ year: periodYear, month: periodMonth }] }).then((s) => ({
            collected: s.collected,
            total_nominal: s.total_nominal,
          })),
          db.select({
            status: schema.assignments.status,
            count: sql<number>`count(*)::int`,
          }).from(schema.assignments)
            .where(and(
              eq(schema.assignments.officerId, officerId),
              eq(schema.assignments.periodYear, periodYear),
              eq(schema.assignments.periodMonth, periodMonth)
            ))
            .groupBy(schema.assignments.status),
          db.select({ count: sql<number>`count(*)::int` })
            .from(schema.assignments)
            .where(and(
              eq(schema.assignments.officerId, officerId),
              eq(schema.assignments.periodYear, periodYear),
              eq(schema.assignments.periodMonth, periodMonth),
              eq(schema.assignments.status, 'COMPLETED'),
              eq(schema.assignments.closureOutcome, 'DIKEMBALIKAN_ADMIN'),
            )),
        ]).then(([colRes, taskRows, adminClosureRows]) => {
          // Kontrak metrik final — rumus dipusatkan di taskMetrics
          // (docs/audit/dasar-perbaikan-metrik-tugas-mobile-2026-09-13.md §7).
          // Field lama (task_total/task_completed) dipertahankan untuk APK lama.
          const metrics = computeTaskMetrics(
            taskRows,
            Number(adminClosureRows[0]?.count ?? 0),
          );
          return {
            collected: colRes.collected,
            total_nominal: colRes.total_nominal,
            task_total: metrics.task_total,
            task_completed: metrics.task_completed,
            task_active: metrics.task_active,
            task_closed: metrics.task_closed,
            task_uncollected: metrics.task_uncollected,
          };
        }),
        db.query.assignments.findMany({
          where: and(
            eq(schema.assignments.officerId, officerId),
            eq(schema.assignments.status, 'ACTIVE'),
            // Penjaga yang sama dengan /tasks: dasbor hanya menagih periode
            // berjalan; tunggakan lama ditutup via Selesai Periode (total).
            eq(schema.assignments.periodYear, periodYear),
            eq(schema.assignments.periodMonth, periodMonth)
          ),
          with: {
            can: {
              columns: { id: true, qrCode: true, ownerName: true, ownerAddress: true, dukuh: true, rt: true, rw: true, latitude: true, longitude: true, condition: true, isActive: true },
              with: {
                dukuhDetails: { columns: { name: true } },
              },
            },
          },
          limit: 10,
          orderBy: [asc(schema.assignments.assignedAt)],
        }),
        db.query.collections.findMany({
          where: and(
            eq(schema.collections.officerId, officerId),
            eq(schema.collections.syncStatus, 'COMPLETED'),
            latestCollectionCondition
          ),
          with: { can: { columns: { qrCode: true, ownerName: true } } },
          orderBy: [desc(schema.collections.collectedAt)],
          limit: 5,
        }),
        // Hitung jumlah AKTUAL tugas yang belum selesai (tidak dibatasi limit)
        db.$count(
          schema.assignments,
          and(
            eq(schema.assignments.officerId, officerId),
            eq(schema.assignments.status, 'ACTIVE'),
            eq(schema.assignments.periodYear, periodYear),
            eq(schema.assignments.periodMonth, periodMonth)
          )
        ),
      ]);

      return sendSuccess(reply, {
        display_period: { year: periodYear, month: periodMonth },
        today_stats: {
          collected: todayStats.collected,
          total_nominal: Number(todayStats.total_nominal),
          remaining: remainingCount, // Jumlah aktual dari DB, bukan panjang array yang dibatasi limit 10
        },
        week_stats: {
          collected: weekStats.collected,
          total_nominal: Number(weekStats.total_nominal),
        },
        month_stats: {
          collected: monthStats.collected,
          total_nominal: Number(monthStats.total_nominal),
          task_total: monthStats.task_total,
          task_completed: monthStats.task_completed,
          // Field baru (kontrak 2026-09-13) — selalu ada sejak taskMetrics
          // dipusatkan; MonthStats mempertahankannya opsional demi APK lama.
          task_active: monthStats.task_active,
          task_closed: monthStats.task_closed,
          task_uncollected: monthStats.task_uncollected,
          period_year: periodYear,
          period_month: periodMonth,
        },
        pending_tasks: pendingAssignments.map((a) => ({
          id: a.id,
          can_id: a.can.id,
          qr_code: a.can.qrCode,
          owner_name: a.can.ownerName,
          address: a.can.ownerAddress,
          dukuh_name: a.can.dukuhDetails?.name || a.can.dukuh || '',
          rt: a.can.rt,
          rw: a.can.rw,
          kind: a.kind,
          latitude: a.can.latitude,
          longitude: a.can.longitude,
          condition: a.can.condition,
          is_active: a.can.isActive,
          assigned_at: a.assignedAt,
        })),
        // B2: kaleng NON_AKTIF di wilayah petugas — "tugas kunjungan"
        // (bukan assignment). Dihitung sebagai jumlah KALENG, bukan jumlah
        // kunjungan: 1 kaleng 3x visit = 1. Kaleng yang sudah ditarik
        // (DIKEMBALIKAN) otomatis keluar dari pembilang & penyebut.
        visit_tasks: visitTasks,
        recent_collections: latestRecent.map((c) => ({
          id: c.id,
          qr_code: c.can.qrCode,
          owner_name: c.can.ownerName,
          nominal: Number(c.nominal),
          collected_at: c.collectedAt,
        })),
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /mobile/tasks
  /**
   * GET /mobile/cans/visit-required
   *
   * Daftar kaleng NON_AKTIF di wilayah petugas yang perlu dikunjungi untuk
   * penyelesaian (pencabutan / verifikasi). Tidak menggunakan assignments —
   * kaleng NON_AKTIF memang tidak punya assignment (di luar mekanisme normal).
   * Filter wilayah tetap lewat `assertCanAccess` per item.
   */
  fastify.get('/cans/visit-required', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;
      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      // Officer selalu terikat ke 1 branch (ranting) — filter dari sana, bukan
      // dari parameter permintaan, supaya tidak bisa melihat wilayah lain.
      const officer = await db.query.officers.findFirst({
        where: eq(schema.officers.id, officerId),
        columns: { id: true, branchId: true, districtId: true },
      });
      if (!officer?.branchId) {
        return sendSuccess(reply, { items: [], total: 0 });
      }

      // Periode kerja = display_period (aksi), bukan bulan kalender.
      const display = (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod();
      const year = display.year;
      const month = display.month;

      const cans = await db.query.cans.findMany({
        where: and(
          eq(schema.cans.branchId, officer.branchId),
          eq(schema.cans.condition, 'NON_AKTIF'),
        ),
        with: {
          visits: {
            limit: 1,
            orderBy: [desc(schema.canVisits.visitedAt)],
            columns: { id: true, purpose: true, outcome: true, visitedAt: true },
          },
          dukuhDetails: { columns: { name: true } },
        },
        orderBy: [asc(schema.cans.qrCode)],
      });

      const assignmentRows = cans.length === 0
        ? []
        : await db.select({
            canId: schema.assignments.canId,
            id: schema.assignments.id,
            status: schema.assignments.status,
          }).from(schema.assignments).where(and(
            inArray(schema.assignments.canId, cans.map((c) => c.id)),
            eq(schema.assignments.periodYear, year),
            eq(schema.assignments.periodMonth, month),
          ));
      const assignmentByCan = new Map(assignmentRows.map((row) => [row.canId, row]));

      const items = cans.map((c) => {
        // B2: kaleng NON_AKTIF tidak diberi assignment oleh aturan
        // (ASSIGNABLE_CONDITIONS). Tapi kaleng NON_AKTIF yang TERNYATA berisi
        // harus bisa dikembalikan ke AKTIF — penjemputan berisi butuh assignment
        // (collections.assignment_id NOT NULL). Karena itu cari assignment
        // periode kerja untuk kaleng ini; bila tidak ada, app membuatnya
        // on-demand lewat POST /mobile/cans/:canId/ensure-assignment.
        // null = belum ada assignment.
        const assignment = assignmentByCan.get(c.id);

        return {
          can_id: c.id,
          qr_code: c.qrCode,
          owner_name: c.ownerName,
          owner_address: c.ownerAddress,
          dukuh_name: c.dukuhDetails?.name || c.dukuh || '',
          rt: c.rt,
          rw: c.rw,
          latitude: c.latitude,
          longitude: c.longitude,
          condition: c.condition,
          physical_condition: c.physicalCondition,
          physical_condition_source: c.physicalConditionSource,
          is_active: c.isActive,
          assignment_id: assignment?.id ?? null,
          assignment_status: assignment?.status ?? null,
          last_visit: c.visits[0]?.visitedAt ?? null,
          last_visit_purpose: c.visits[0]?.purpose ?? null,
          last_visit_outcome: c.visits[0]?.outcome ?? null,
        };
      }).filter((item) => item.assignment_status !== 'COMPLETED');

      return sendSuccess(reply, { items, total: items.length });
    } catch (error: unknown) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  /**
   * POST /mobile/cans/:canId/ensure-assignment (B2)
   *
   * Kaleng NON_AKTIF tidak punya assignment (ASSIGNABLE_CONDITIONS tidak
   * termasuk NON_AKTIF). Saat petugas menekan "Kaleng Terisi", app butuh
   * assignment asli agar penjemputan bisa disimpan (collections.assignment_id
   * NOT NULL). Endpoint ini membuat assignment periode berjalan jika belum
   * ada (idempoten), lalu mengembalikannya.
   */
  fastify.post('/cans/:canId/ensure-assignment', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { canId } = request.params as { canId: string };
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const can = await db.query.cans.findFirst({
        where: eq(schema.cans.id, canId),
        columns: { id: true, branchId: true, condition: true, isActive: true },
      });
      if (!can) {
        return sendError(reply, 404, 'NOT_FOUND', 'Kaleng tidak ditemukan');
      }
      if (can.condition !== 'NON_AKTIF') {
        return sendError(reply, 409, 'CAN_NOT_NON_ACTIVE', 'Assignment khusus hanya dapat dibuat untuk kaleng NON_AKTIF');
      }

      // Wilayah: petugas hanya boleh kaleng di branch-nya sendiri.
      await assertCanAccess(user, can, 'Kaleng ini bukan wilayah Anda');

      const now = new Date();
      const display = (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod(now);
      const year = display.year;
      const month = display.month;

      const existing = await db.query.assignments.findFirst({
        where: and(
          eq(schema.assignments.canId, canId),
          eq(schema.assignments.officerId, officerId),
          eq(schema.assignments.periodYear, year),
          eq(schema.assignments.periodMonth, month),
        ),
        columns: { id: true, status: true },
      });
      if (existing) {
        if (existing.status !== 'ACTIVE') {
          // Sudah ada penjemputan periode ini (mis. tersimpan Rp 0 sebelum kaleng
          // NON_AKTIF). Bukan kasus "belum ada assignment" — jangan ciptakan yang
          // baru (melanggar can_officer_period_unq) dan jangan diam-diam gagal.
          return sendError(
            reply,
            409,
            'ASSIGNMENT_NOT_ACTIVE',
            `Kaleng ini sudah dijemput pada periode ${month}/${year} (status: ${existing.status}).`,
          );
        }
        return sendSuccess(reply, { assignment_id: existing.id, status: existing.status });
      }

      // Satu tugas logis per kaleng/periode. Kalau petugas lain sudah
      // memegang tugas itu, jangan ciptakan duplikat.
      const otherAssignment = await db.query.assignments.findFirst({
        where: and(
          eq(schema.assignments.canId, canId),
          eq(schema.assignments.periodYear, year),
          eq(schema.assignments.periodMonth, month),
        ),
        columns: { id: true, officerId: true, status: true },
      });
      if (otherAssignment) {
        if (otherAssignment.officerId === officerId && otherAssignment.status === 'ACTIVE') {
          return sendSuccess(reply, { assignment_id: otherAssignment.id, status: otherAssignment.status });
        }
        return sendError(
          reply,
          409,
          'ASSIGNMENT_NOT_ACTIVE',
          'Kaleng ini sudah memiliki tugas pada periode berjalan.',
        );
      }

      const taskId = await ensurePeriodCanTask(db, canId, year, month);
      const [assignment] = await db.insert(schema.assignments).values({
        canId,
        taskId,
        officerId,
        periodYear: year,
        periodMonth: month,
        kind: 'PICKUP',
        status: 'ACTIVE',
        assignedAt: now,
        notes: 'Dibuat otomatis saat petugas menangani kaleng Masa jeda',
      }).onConflictDoNothing().returning({ id: schema.assignments.id });

      if (!assignment) {
        // Balapan jarang: baris sudah dibuat permintaan lain — ambil yang ada.
        const raced = await db.query.assignments.findFirst({
          where: and(
            eq(schema.assignments.canId, canId),
            eq(schema.assignments.periodYear, year),
            eq(schema.assignments.periodMonth, month),
          ),
          columns: { id: true, status: true, officerId: true },
        });
        if (!raced) {
          return sendInternalError(reply, new Error('Gagal membuat assignment'), fastify.log);
        }
        if (raced.officerId !== officerId) {
          return sendError(
            reply,
            409,
            'ASSIGNMENT_NOT_ACTIVE',
            'Kaleng ini sudah memiliki tugas milik petugas lain.',
          );
        }
        return sendSuccess(reply, { assignment_id: raced.id, status: raced.status });
      }

      return sendSuccess(reply, { assignment_id: assignment.id, status: 'ACTIVE' });
    } catch (error: unknown) {
      // AppError (mis. 403 "Kaleng ini bukan wilayah Anda") harus diteruskan apa
      // adanya — sendInternalError akan mengubahnya menjadi 500.
      if (isAppError(error)) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.get('/tasks', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;
      const query = request.query as { status?: string; kind?: string; page?: string; limit?: string; year?: string; month?: string; all?: string; current_period?: string };

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const page = parseInt(query.page || '1');
      const limit = parseInt(query.limit || '20');
      const status = query.status || 'ACTIVE';
      const skip = (page - 1) * limit;

      const conditions: any[] = [
        eq(schema.assignments.officerId, officerId!),
        eq(schema.assignments.status, status as any),
      ];
      if (query.kind === 'VISIT') {
        // Kompatibilitas APK lama: VISIT berarti kaleng Masa jeda.
        conditions.push(
          inArray(
            schema.assignments.canId,
            db.select({ id: schema.cans.id }).from(schema.cans)
              .where(eq(schema.cans.condition, 'NON_AKTIF')),
          ),
        );
      } else if (query.kind === 'PICKUP') {
        conditions.push(
          inArray(
            schema.assignments.canId,
            db.select({ id: schema.cans.id }).from(schema.cans)
              .where(ne(schema.cans.condition, 'NON_AKTIF')),
          ),
        );
      }
      // Periode eksplisit (`year`+`month`) berlaku untuk SEMUA status —
      // dibutuhkan layar berbasis periode aksi (Riwayat, hitungan kartu).
      // Tanpa parameter: ACTIVE mengikuti display_period (periode lebih tua
      // disembunyikan), status riwayat tetap lintas periode.
      const qYear = parseInt(query.year || '');
      const qMonth = parseInt(query.month || '');
      const explicitYear = Number.isInteger(qYear) && qYear >= 2020 && qYear <= 2100 ? qYear : null;
      const explicitMonth = Number.isInteger(qMonth) && qMonth >= 1 && qMonth <= 12 ? qMonth : null;
      if (explicitYear !== null && explicitMonth !== null) {
        conditions.push(eq(schema.assignments.periodYear, explicitYear));
        conditions.push(eq(schema.assignments.periodMonth, explicitMonth));
      } else if (query.current_period === 'true') {
        const op = currentOperationalPeriod();
        conditions.push(eq(schema.assignments.periodYear, op.year));
        conditions.push(eq(schema.assignments.periodMonth, op.month));
      } else if (status === 'ACTIVE' && query.all !== 'true') {
        const state = await getPeriodState({ kind: 'officer', officerId: officerId! });
        const start = state.display_period;
        const startOrdinal = start.year * 12 + (start.month - 1);
        conditions.push(
          sql`(${schema.assignments.periodYear} * 12 + ${schema.assignments.periodMonth} - 1) >= ${startOrdinal}`,
        );
      }
      const whereClause = and(...conditions);

      const [assignments, total] = await Promise.all([
        db.query.assignments.findMany({
          where: whereClause,
          with: {
            can: {
              columns: { id: true, qrCode: true, ownerName: true, ownerWhatsapp: true, ownerAddress: true, dukuh: true, rt: true, rw: true, latitude: true, longitude: true, condition: true, physicalCondition: true, physicalConditionSource: true, isActive: true },
              with: {
                visits: {
                  columns: { id: true, purpose: true, outcome: true, condition: true, receivedAt: true, visitedAt: true },
                  orderBy: [desc(schema.canVisits.visitedAt)],
                  limit: 1,
                },
                dukuhDetails: { columns: { name: true } },
              },
            },
          },
          orderBy: [
            status === 'COMPLETED'
              ? desc(schema.assignments.completedAt)
              : status === 'UNCOLLECTED' ? desc(schema.assignments.updatedAt) : asc(schema.assignments.assignedAt),
            asc(schema.assignments.id),
          ],
          offset: skip,
          limit,
        }),
        db.$count(schema.assignments, whereClause),
      ]);

      let totalNominal = 0;
      if (status === 'COMPLETED') {
        const nominalPeriod = explicitYear !== null && explicitMonth !== null
          ? { year: explicitYear, month: explicitMonth }
          : query.current_period === 'true'
            ? currentOperationalPeriod()
            : (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod();
        const nominalResult = await db.select({
          total_nominal: sql<number>`coalesce(sum(${schema.collections.nominal}), 0)::bigint`
        })
        .from(schema.collections)
        .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
        .where(and(
          eq(schema.collections.officerId, officerId),
          eq(schema.collections.syncStatus, 'COMPLETED'),
          eq(schema.assignments.periodYear, nominalPeriod.year),
          eq(schema.assignments.periodMonth, nominalPeriod.month),
          getLatestCollectionCondition()
        ));

        totalNominal = Number(nominalResult[0]?.total_nominal || 0);
      }

      const items = assignments.map((a) => ({
        id: a.id,
        can_id: a.can.id,
        qr_code: a.can.qrCode,
        owner_name: a.can.ownerName,
        owner_whatsapp: a.can.ownerWhatsapp,
        owner_address: a.can.ownerAddress,
        dukuh_name: a.can.dukuhDetails?.name || a.can.dukuh || '',
        rt: a.can.rt,
        rw: a.can.rw,
        latitude: a.can.latitude,
        longitude: a.can.longitude,
        kind: a.can.condition === 'NON_AKTIF' ? 'VISIT' : 'PICKUP',
        condition: a.can.condition,
        physical_condition: a.can.physicalCondition,
        physical_condition_source: a.can.physicalConditionSource,
        is_active: a.can.isActive,
        last_visit: a.can.visits[0]?.visitedAt ?? null,
        last_visit_purpose: a.can.visits[0]?.purpose ?? null,
        last_visit_outcome: a.can.visits[0]?.outcome ?? null,
        pending_return_visit_id: a.can.visits[0]?.outcome === 'DIKEMBALIKAN' && !a.can.visits[0].receivedAt
          ? a.can.visits[0].id
          : null,
        status: a.status,
        skip_reason_code: a.skipReasonCode,
        skip_operation_id: a.skipOperationId,
        updated_at: a.updatedAt,
        assigned_at: a.assignedAt,
        period: `${a.periodYear}-${String(a.periodMonth).padStart(2, '0')}`,
      }));

      return sendSuccess(reply, {
        items,
        tasks: items,
        total_nominal: totalNominal,
        pagination: {
          page,
          limit,
          total,
          total_pages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /mobile/tasks/stats-range?start=YYYY-MM-DD&end=YYYY-MM-DD
  // Akumulasi penjemputan dalam rentang tanggal + progres tugas dari semua
  // periode (bulan) yang tersentuh rentang.
  fastify.get('/tasks/stats-range', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const query = request.query as { start?: string; end?: string };
      const parsed = parseStatsRange(query.start, query.end);
      if (!parsed.ok) {
        return sendError(reply, 400, 'BAD_REQUEST', parsed.error!);
      }
      const startDate = parsed.startDate!;
      const endDate = parsed.endDate!;

      // Daftar periode kalender yang tersentuh rentang — hanya untuk kontrak
      // lama (`collected`/`total_nominal`). Untuk keterangan "periode tugas",
      // kita memakai periode assignment dari kejadian di rentang (di bawah).
      const monthsCovered = computeMonthsCovered(startDate, endDate);

      // Periode assignment yang benar-benar punya kejadian di rentang:
      // penjemputan (collected_at) + penandaan tidak dijemput (completed_at).
      const [collectedPeriodRows, uncollectedPeriodRows] = await Promise.all([
        db.selectDistinct({
          year: schema.assignments.periodYear,
          month: schema.assignments.periodMonth,
        }).from(schema.collections)
          .innerJoin(schema.assignments, eq(schema.collections.assignmentId, schema.assignments.id))
          .where(and(
            eq(schema.collections.officerId, officerId),
            eq(schema.collections.syncStatus, 'COMPLETED'),
            getLatestCollectionCondition(),
            gte(schema.collections.collectedAt, startDate),
            lte(schema.collections.collectedAt, endDate),
          )),
        db.selectDistinct({
          year: schema.assignments.periodYear,
          month: schema.assignments.periodMonth,
        }).from(schema.assignments)
          .where(and(
            eq(schema.assignments.officerId, officerId),
            eq(schema.assignments.status, 'UNCOLLECTED'),
            gte(schema.assignments.completedAt, startDate),
            lte(schema.assignments.completedAt, endDate),
          )),
      ]);

      const eventPeriods = Array.from(new Set(
        [...collectedPeriodRows, ...uncollectedPeriodRows].map(
          (row) => `${row.year}-${String(row.month).padStart(2, '0')}`,
        ),
      )).sort();
      const eventPeriodConditions = eventPeriods.map((period) => {
        const [y, m] = period.split('-').map(Number);
        return and(eq(schema.assignments.periodYear, y), eq(schema.assignments.periodMonth, m));
      });

      const [
        colRes,
        rangeColRes,
        taskRows,
        closedRangeRows,
        adminClosurePeriodRows,
        adminClosureRangeRows,
      ] = await Promise.all([
        // Kontrak lama: nominal per PERIODE assignment yang tersentuh rentang.
        // Dipertahankan agar APK lama tidak berubah.
        sumCollectionsByPeriod(db, {
          officerId,
          periods: monthsCovered.map((period) => {
            const [y, m] = period.split('-').map(Number);
            return { year: y as number, month: m as number };
          }),
        }),
        // Kontrak baru: uang dan jumlah kaleng kosong yang tercatat dalam rentang tanggal.
        db.select({
          collected: sql<number>`count(*)::int`,
          empty: sql<number>`count(*) filter (where ${schema.collections.nominal} = 0)::int`,
          total_nominal: sql<number>`coalesce(sum(${schema.collections.nominal}), 0)::bigint`,
        }).from(schema.collections)
          .where(and(
            eq(schema.collections.officerId, officerId),
            eq(schema.collections.syncStatus, 'COMPLETED'),
            getLatestCollectionCondition(),
            gte(schema.collections.collectedAt, startDate),
            lte(schema.collections.collectedAt, endDate),
          ))
          .then((rows) => rows[0]),
        // Progres tugas pada periode assignment yang punya kejadian di rentang
        // (bukan bulan kalender rentang). Dipakai untuk field lama + sisa.
        db.select({
          status: schema.assignments.status,
          count: sql<number>`count(*)::int`,
        }).from(schema.assignments)
          .where(and(
            eq(schema.assignments.officerId, officerId),
            eventPeriodConditions.length > 0 ? or(...eventPeriodConditions) : sql`false`,
          ))
          .groupBy(schema.assignments.status),
        // Tugas yang ditutup (COMPLETED/UNCOLLECTED) di dalam rentang tanggal.
        db.select({
          status: schema.assignments.status,
          count: sql<number>`count(*)::int`,
        }).from(schema.assignments)
          .where(and(
            eq(schema.assignments.officerId, officerId),
            inArray(schema.assignments.status, ['COMPLETED', 'UNCOLLECTED']),
            gte(schema.assignments.completedAt, startDate),
            lte(schema.assignments.completedAt, endDate),
          ))
          .groupBy(schema.assignments.status),
        db.select({ count: sql<number>`count(*)::int` })
          .from(schema.assignments)
          .where(and(
            eq(schema.assignments.officerId, officerId),
            eq(schema.assignments.status, 'COMPLETED'),
            eq(schema.assignments.closureOutcome, 'DIKEMBALIKAN_ADMIN'),
            eventPeriodConditions.length > 0 ? or(...eventPeriodConditions) : sql`false`,
          )),
        db.select({ count: sql<number>`count(*)::int` })
          .from(schema.assignments)
          .where(and(
            eq(schema.assignments.officerId, officerId),
            eq(schema.assignments.status, 'COMPLETED'),
            eq(schema.assignments.closureOutcome, 'DIKEMBALIKAN_ADMIN'),
            gte(schema.assignments.completedAt, startDate),
            lte(schema.assignments.completedAt, endDate),
          )),
      ]);

      const adminClosurePeriods = Number(adminClosurePeriodRows[0]?.count ?? 0);
      const adminClosureRange = Number(adminClosureRangeRows[0]?.count ?? 0);
      const metrics = computeTaskMetrics(taskRows, adminClosurePeriods);
      const countStatus = (rows: Array<{ status: string; count: number }>, value: string) =>
        Number(rows.find((row) => row.status === value)?.count ?? 0);
      const completedInRange = Math.max(
        0,
        countStatus(closedRangeRows, 'COMPLETED') - adminClosureRange,
      );
      const uncollectedInRange = countStatus(closedRangeRows, 'UNCOLLECTED');
      const collectedInRange = Number(rangeColRes?.collected ?? 0);
      return sendSuccess(reply, {
        collected: colRes.collected,
        total_nominal: Number(colRes.total_nominal),
        task_active: metrics.task_active,
        task_completed: metrics.task_completed,
        task_closed: metrics.task_closed,
        task_uncollected: metrics.task_uncollected,
        task_total: metrics.task_total,
        // Periode assignment yang punya kejadian di rentang — bukan bulan
        // kalender rentang. Dipakai label "Mencakup periode tugas".
        months_covered: eventPeriods,
        collected_in_range: collectedInRange,
        empty_in_range: Number(rangeColRes?.empty ?? 0),
        nominal_in_range: Number(rangeColRes?.total_nominal ?? 0),
        task_completed_in_range: completedInRange,
        task_uncollected_in_range: uncollectedInRange,
        // Kontrak event-based: selesai = dijemput + tidak dijemput pada rentang
        // yang sama, sehingga angka kartu selalu sinkron.
        task_closed_in_range: collectedInRange + uncollectedInRange,
        task_active_in_periods: metrics.task_active,
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /mobile/scan/:qrCode
  fastify.get('/scan/:qrCode', {
    config: {
      rateLimit: { max: 30, timeWindow: '1 minute' },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { qrCode } = request.params as { qrCode: string };
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      if (!isValidQRCode(qrCode)) {
        return sendError(reply, 400, 'QR_INVALID', 'Format kode QR tidak valid');
      }

      const can = await db.query.cans.findFirst({
        where: eq(schema.cans.qrCode, qrCode),
        with: {
          collections: { orderBy: [desc(schema.collections.collectedAt)], limit: 1 },
          dukuhDetails: { columns: { name: true } },
        },
      });

      if (!can) {
        return sendError(reply, 404, 'CAN_NOT_FOUND', 'Kaleng tidak ditemukan');
      }

      if (!can.isActive) {
        // Kaleng yang sudah ditarik admin (DIKEMBALIKAN) diberi kode khusus
        // agar petugas paham — bukan sekadar "QR tidak valid" (Fase 4).
        if (can.condition === 'DIKEMBALIKAN') {
          return sendError(reply, 400, 'CAN_RETURNED', 'Kaleng ini sudah dikembalikan dan ditarik admin, bukan tugas aktif');
        }
        return sendError(reply, 400, 'QR_INVALID', 'Kaleng tidak aktif');
      }

      // C1-T2 (§5 + §14.2/14.4): lookup toleran lintas periode. Hanya assignment
      // MILIK petugas yang dibaca — bukan tugas orang lain tidak tersentuh,
      // sehingga respons error tidak membocorkan owner_* (uji scan-qr tetap lulus).
      const myAssignments = await db.query.assignments.findMany({
        where: and(
          eq(schema.assignments.officerId, officerId!),
          eq(schema.assignments.canId, can.id),
        ),
        columns: { id: true, status: true, kind: true, periodYear: true, periodMonth: true, assignedAt: true, updatedAt: true },
        orderBy: [desc(schema.assignments.periodYear), desc(schema.assignments.periodMonth)],
      });

      const verdict = classifyScan(myAssignments, new Date());
      const lastCollection = can.collections[0];

      if (verdict.kind === 'NOT_ASSIGNED') {
        return sendError(reply, 403, ErrorCode.QR_NOT_ASSIGNED, 'Kaleng ini bukan tugas Anda pada periode berjalan');
      }

      if (verdict.kind === 'WRONG_PERIOD') {
        return sendError(reply, 409, ErrorCode.QR_WRONG_PERIOD, scanWrongPeriodMessage(verdict.period), {
          period: verdict.period,
        });
      }

      if (verdict.kind === 'PERIOD_CLOSED') {
        return sendError(reply, 409, ErrorCode.QR_PERIOD_CLOSED, scanClosedMessage(verdict.period, verdict.nextPeriod), {
          period: verdict.period,
          next_period: verdict.nextPeriod,
        });
      }

      if (verdict.kind === 'ALREADY_COLLECTED') {
        return sendError(reply, 409, ErrorCode.QR_ALREADY_SUBMITTED, scanAlreadyCollectedMessage(verdict.period), {
          period: verdict.period,
        });
      }

      const activeAssignment = verdict.assignment;
      return sendSuccess(reply, {
        id: activeAssignment.id,
        can_id: can.id,
        qr_code: can.qrCode,
        owner_name: can.ownerName,
        owner_whatsapp: can.ownerWhatsapp,
        owner_address: can.ownerAddress,
        dukuh_name: can.dukuhDetails?.name || can.dukuh || '',
        rt: can.rt,
        rw: can.rw,
        latitude: can.latitude ? Number(can.latitude) : undefined,
        longitude: can.longitude ? Number(can.longitude) : undefined,
        last_collection: lastCollection
          ? { nominal: Number(lastCollection.nominal), date: lastCollection.collectedAt }
          : null,
        status: activeAssignment.status,
        kind: can.condition === 'NON_AKTIF' ? 'VISIT' : 'PICKUP',
        condition: can.condition,
        physical_condition: can.physicalCondition,
        physical_condition_source: can.physicalConditionSource,
        assigned_at: activeAssignment.assignedAt,
        updated_at: myAssignments.find(item => item.id === activeAssignment.id)?.updatedAt,
        period: verdict.period,
        // C1-T2: badge Toleransi (chip periode di HP pada T9) + countdown.
        tolerance: verdict.tolerance,
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /mobile/assignments/:id/skip
  fastify.post('/assignments/:id/skip', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const body = skipAssignmentSchema.parse(request.body || {});
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const offline = Boolean(body.operation_id);
      const owned = and(eq(schema.assignments.id, id), eq(schema.assignments.officerId, officerId));
      const invalid = () => new AppError('ASSIGNMENT_INVALID', 'Tugas tidak valid atau bukan milik Anda.', 403);
      const changed = () => new AppError('SKIP_ASSIGNMENT_CHANGED', 'Tugas atau periode telah berubah. Periksa catatan sebelum mencoba lagi.', 409);
      const reasonCode = body.reason_code ?? 'OTHER';
      const notes = body.notes || (!body.reason_code ? 'APK lama tanpa reason_code (dipetakan ke OTHER)' : null);
      const display = offline ? (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod() : undefined;

      await db.transaction(async (tx) => {
        const snapshot = await tx.query.assignments.findFirst({
          where: offline ? owned : and(owned, eq(schema.assignments.status, 'ACTIVE')),
          columns: { canId: true },
        });
        if (!snapshot) throw invalid();

        const can = await lockCanRow(tx, snapshot.canId);
        // New offline requests yield instead of waiting if another submission
        // already holds the assignment while it is acquiring the can lock.
        const [locked] = await tx.select().from(schema.assignments).where(owned)
          .for('update', offline ? { noWait: true } : undefined);
        if (!locked) throw invalid();
        if (locked.canId !== snapshot.canId) throw changed();

        if (offline) {
          const active = await tx.query.officers.findFirst({
            where: and(eq(schema.officers.id, officerId), eq(schema.officers.userId, user.userId),
              eq(schema.officers.isActive, true)),
            columns: { branchId: true },
          });
          if (!active?.branchId || active.branchId !== can.branchId || user.role !== 'PETUGAS') throw invalid();

          if (locked.skipOperationId === body.operation_id) {
            if (locked.status === 'UNCOLLECTED' && locked.skipBaseRevision === body.assignment_updated_at
              && locked.skipReasonCode === reasonCode && locked.notes === notes) return;
            throw changed();
          }

          if (locked.updatedAt.toISOString() !== body.assignment_updated_at
            || locked.kind !== 'PICKUP' || !can.isActive
            || can.condition === 'NON_AKTIF' || can.condition === 'DIKEMBALIKAN'
            || locked.periodYear !== display?.year || locked.periodMonth !== display?.month) throw changed();
        }
        if (locked.status !== 'ACTIVE') throw changed();
        await assertSubmissionOpen(tx, officerId, locked.periodYear, locked.periodMonth);

        const now = new Date();
        const updated = await tx.update(schema.assignments)
          .set({
            status: 'UNCOLLECTED', skipReasonCode: reasonCode, notes,
            skipOperationId: body.operation_id ?? null,
            skipBaseRevision: body.assignment_updated_at ?? null,
            updatedAt: new Date(Math.max(now.getTime(), locked.updatedAt.getTime() + 1)),
            completedAt: now,
          })
          .where(and(owned, eq(schema.assignments.status, 'ACTIVE')))
          .returning({ id: schema.assignments.id });
        if (updated.length !== 1) throw changed();
      });

      return sendSuccess(reply, {
        id, status: 'UNCOLLECTED', reason_code: reasonCode,
        ...(body.operation_id ? { operation_id: body.operation_id } : {}),
        message: 'Kaleng ditandai tidak dijemput',
      });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Alasan atau identitas operasi Tidak Dijemput tidak valid.');
      }
      const pg = error as { code?: string; cause?: { code?: string } } | undefined;
      if (pg?.code === '55P03' || pg?.cause?.code === '55P03') {
        return sendError(reply, 503, 'ASSIGNMENT_BUSY', 'Tugas sedang diproses. Catatan dapat dicoba lagi.');
      }
      if (error instanceof AppError || isAppError(error)) {
        return sendError(reply, (error as AppError).statusCode, (error as AppError).code, (error as AppError).message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // Minimal online state for reconciling a field mutation without replaying it.
  fastify.get('/assignments/:id/field-state', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const { officerId } = request.currentUser!;
      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      const row = await db.query.assignments.findFirst({
        where: and(eq(schema.assignments.id, id), eq(schema.assignments.officerId, officerId)),
        columns: { id: true, status: true, updatedAt: true, skipOperationId: true },
      });
      if (!row) return sendError(reply, 403, 'ASSIGNMENT_INVALID', 'Tugas tidak valid atau bukan milik Anda');
      return reply.header('Cache-Control', 'no-store').send({
        success: true, data: { id: row.id, status: row.status, updated_at: row.updatedAt, skip_operation_id: row.skipOperationId },
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /mobile/assignments/:id/reopen
  //
  // Membuka kembali tugas yang ditandai UNCOLLECTED pada periode operasional
  // berjalan (keputusan produk 2026-10-25): mis. pemilik kaleng berubah
  // pikiran sehari setelah petugas menandai "tidak dijemput". Aturan:
  //   - hanya tugas milik petugas sendiri (officerId dari token);
  //   - hanya dari status UNCOLLECTED (ACTIVE/COMPLETED/REASSIGNED ditolak);
  //   - hanya untuk periode aksi dari server dan setoran yang belum FINAL;
  //   - transaksi + kunci baris assignment: dua reopen bersamaan tidak
  //     menghasilkan dobel;
  //   - jejak audit before/after wajib (pola perubahan penugasan admin);
  //   - skipReasonCode dipertahankan sebagai riwayat; catatan penandaan
  //     reopen ditambahkan ke `notes`; completedAt dikosongkan.
  // Ledger tidak diubah; kunci setoran hanya mengamankan mutasi tugas.
  fastify.post('/assignments/:id/reopen', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const body = z.object({ assignment_updated_at: z.string().datetime().optional() }).strict().parse(request.body ?? {});
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const now = new Date();
      const actionPeriod = (await resolveDisplayPeriod(user, now)) ?? currentOperationalPeriod(now);
      const updated = await db.transaction(async (tx) => {
        // Kunci baris assignment agar dua reopen bersamaan terserialisasi;
        // pemeriksaan status dilakukan ulang pada snapshot yang terkunci.
        const [existing] = await tx
          .select()
          .from(schema.assignments)
          .where(eq(schema.assignments.id, id))
          .for('update');

        if (!existing || existing.officerId !== officerId) {
          throw new AppError('ASSIGNMENT_INVALID', 'Tugas tidak ditemukan atau bukan milik Anda', 403);
        }
        if (existing.status !== 'UNCOLLECTED') {
          throw new AppError(
            'ASSIGNMENT_NOT_REOPENABLE',
            'Hanya tugas yang ditandai tidak dijemput yang bisa dibuka kembali',
            409,
          );
        }

        if (body.assignment_updated_at && body.assignment_updated_at !== existing.updatedAt.toISOString()) {
          throw new AppError('ASSIGNMENT_CHANGED', 'Tugas berubah. Muat ulang riwayat sebelum membuka kembali.', 409);
        }
        await assertSubmissionOpen(tx, officerId, existing.periodYear, existing.periodMonth);
        if (existing.periodYear !== actionPeriod.year || existing.periodMonth !== actionPeriod.month) {
          throw new AppError('PERIOD_CLOSED', 'Tugas hanya bisa dibuka kembali pada periode aksi Anda', 409);
        }

        const reopenNote = `Diaktifkan kembali oleh petugas pada ${new Date().toISOString()}`;
        return tx
          .update(schema.assignments)
          .set({
            status: 'ACTIVE',
            completedAt: null,
            requiresVisitRevision: true,
            updatedAt: new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1)),
            notes: existing.notes ? `${existing.notes} | ${reopenNote}` : reopenNote,
          })
          .where(and(eq(schema.assignments.id, id), eq(schema.assignments.status, 'UNCOLLECTED')))
          .returning();
      });

      if (!updated[0]) {
        return sendError(reply, 409, 'ASSIGNMENT_NOT_REOPENABLE', 'Tugas sudah dibuka kembali sebelumnya');
      }

      request.auditContext = {
        oldData: {
          id,
          kaleng: updated[0].canId,
          petugas: officerId,
          status: 'UNCOLLECTED',
        },
        newData: updated[0],
      };

      return sendSuccess(reply, {
        id,
        status: 'ACTIVE',
        message: 'Tugas diaktifkan kembali',
      });
    } catch (error) {
      if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Revisi tugas tidak valid');
      if (error instanceof AppError || isAppError(error)) {
        return sendError(reply, (error as AppError).statusCode, (error as AppError).code, (error as AppError).message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // Detail sensitif hanya untuk tugas aktif milik petugas di rantingnya.
  fastify.get('/assignments/:id/can-details', async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const { id } = request.params as { id: string };
      const user = request.currentUser!;
      if (user.role !== 'PETUGAS' || !user.officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      if (!z.string().uuid().safeParse(id).success) return sendError(reply, 400, 'VALIDATION_ERROR', 'ID tugas tidak valid');
      const assignment = await db.query.assignments.findFirst({
        where: and(eq(schema.assignments.id, id), eq(schema.assignments.officerId, user.officerId), eq(schema.assignments.status, 'ACTIVE')),
        columns: { canId: true },
        with: {
          officer: { columns: { userId: true, isActive: true, branchId: true } },
          can: { columns: { branchId: true, isActive: true, qrCode: true, ownerWhatsapp: true, ownerAddress: true, rt: true, rw: true } },
        },
      });
      const can = assignment?.can;
      if (!assignment || !can?.isActive || !assignment.officer?.isActive || assignment.officer.userId !== user.userId
        || assignment.officer.branchId !== can.branchId) {
        return sendError(reply, 404, 'ASSIGNMENT_NOT_FOUND', 'Detail tugas aktif tidak tersedia');
      }
      await assertCanAccess(user, can);
      const [last] = await db.select({ nominal: schema.collections.nominal, date: schema.collections.collectedAt })
        .from(schema.collections).where(and(eq(schema.collections.canId, assignment.canId),
          eq(schema.collections.syncStatus, 'COMPLETED'), getLatestCollectionCondition()))
        .orderBy(desc(schema.collections.collectedAt), desc(schema.collections.createdAt), desc(schema.collections.id)).limit(1);
      return sendSuccess(reply, {
        assignment_id: id, can_id: assignment.canId, qr_code: can.qrCode,
        owner_whatsapp: can.ownerWhatsapp, owner_address: can.ownerAddress, rt: can.rt, rw: can.rw,
        last_collection: last ? { nominal: Number(last.nominal), date: last.date } : null,
      });
    } catch (error) {
      if (isAppError(error)) return sendError(reply, error.statusCode, error.code, error.message);
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // GET /mobile/assignments/:id/proposal-status
  //
  // Status usulan kondisi terbaru untuk kaleng pada satu assignment milik
  // petugas (Fase 1 rencana susulan mobile–overview). Kepemilikan diperiksa
  // lewat assignment (officerId dari token) — petugas hanya bisa membaca
  // usulan untuk tugasnya sendiri. Proyeksi status saja, bukan detail penuh
  // admin (lihat getCanDetail di canService).
  fastify.get('/assignments/:id/proposal-status', async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      const { id } = request.params as { id: string };
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId || user.role !== 'PETUGAS') {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }
      if (!z.string().uuid().safeParse(id).success) return sendError(reply, 400, 'VALIDATION_ERROR', 'ID tugas tidak valid');

      const assignment = await db.query.assignments.findFirst({
        where: and(
          eq(schema.assignments.id, id),
          eq(schema.assignments.officerId, officerId),
        ),
        columns: { id: true, canId: true },
        with: {
          officer: { columns: { userId: true, isActive: true, branchId: true } },
          can: { columns: { branchId: true } },
        },
      });

      if (!assignment?.can || !assignment.officer?.isActive || assignment.officer.userId !== user.userId
        || assignment.officer.branchId !== assignment.can.branchId) {
        return sendError(reply, 403, 'ASSIGNMENT_INVALID', 'Assignment tidak valid atau bukan milik Anda');
      }
      await assertCanAccess(user, assignment.can);
      const proposal = await getLatestProposalForCan(assignment.canId);

      return sendSuccess(reply, {
        assignment_id: id,
        can_id: assignment.canId,
        proposal: proposal ? {
          id: proposal.id,
          from_condition: proposal.fromCondition,
          to_condition: proposal.toCondition,
          status: proposal.status,
          reason_code: proposal.reasonCode,
          action_label: actionLabel(proposal.toCondition as CanConditionValue),
          created_at: proposal.createdAt,
          decided_at: proposal.approvedAt,
        } : null,
      });
    } catch (error) {
      if (isAppError(error)) return sendError(reply, error.statusCode, error.code, error.message);
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // POST /mobile/periods/complete
  // Menutup tugas periode berjalan + tugas ACTIVE kedaluwarsa (< periode
  // berjalan) menjadi UNCOLLECTED. Tanpa ini assignment lama abadi:
  // tampil di daftar (yang tak kenal periode) tapi semua aksi atasnya
  // ditolak kunci periode — "mayat hidup".
  fastify.post('/periods/complete', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const query = request.query as { year?: unknown; month?: unknown };
      const now = new Date();
      const target = (await resolveDisplayPeriod(user, now)) ?? currentOperationalPeriod(now);
      if (query.year !== undefined || query.month !== undefined) {
        if (typeof query.year !== 'string' || !/^\d{4}$/.test(query.year)
          || typeof query.month !== 'string' || !/^\d{1,2}$/.test(query.month)
          || Number(query.year) < 2020 || Number(query.year) > 2100
          || Number(query.month) < 1 || Number(query.month) > 12) {
          return sendError(reply, 400, 'VALIDATION_ERROR', 'Tahun dan bulan penutupan harus valid dan diisi bersama');
        }
        if (Number(query.year) !== target.year || Number(query.month) !== target.month) {
          return sendError(reply, 409, 'PERIOD_CLOSED', 'Hanya periode aksi Anda yang dapat ditutup');
        }
      }

      const result = await completeOfficerPeriod(
        {
          officerId,
          userId: user.userId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] || null,
        },
        now,
        target,
      );
      const display = (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod();
      return sendSuccess(reply, { ...result, display_period: display });
    } catch (error) {
      if (error instanceof AppError || isAppError(error)) {
        return sendError(reply, (error as AppError).statusCode, (error as AppError).code, (error as AppError).message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  /**
   * GET /mobile/visits
   *
   * Riwayat kunjungan non-penjemputan milik petugas (Fase 3 rencana susulan
   * mobile–overview). Proyeksi ringan untuk layar Riwayat; kunjungan bukan
   * collection sehingga tidak memengaruhi angka penjemputan/nominal.
   */
  fastify.get('/visits', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const officerId = user.officerId;

      if (!officerId) {
        return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      }

      const query = request.query as {
        limit?: string;
        year?: string;
        month?: string;
        exclude_collected?: string;
      };
      const limit = Math.min(Math.max(parseInt(query.limit || '50', 10) || 50, 1), 500);
      const conditions: any[] = [eq(schema.canVisits.officerId, officerId)];
      const year = parseInt(query.year || '', 10);
      const month = parseInt(query.month || '', 10);
      if (Number.isInteger(year) && year >= 2020 && year <= 2100 && Number.isInteger(month) && month >= 1 && month <= 12) {
        conditions.push(
          and(
            eq(schema.canVisits.periodYear, year),
            eq(schema.canVisits.periodMonth, month),
          ),
        );
      }
      // Riwayat Kunjungan berisi aktivitas non-penjemputan. Hasil ISI sudah
      // dicatat sebagai collection dan tetap muncul pada daftar Terjemput.
      if (query.exclude_collected === 'true') {
        conditions.push(inArray(schema.canVisits.outcome, ['KOSONG', 'DIKEMBALIKAN', 'TIDAK_DIKUNJUNGI']));
      }
      const whereClause = and(...conditions);

      const [rows, total] = await Promise.all([
        db.query.canVisits.findMany({
          where: whereClause,
          with: { can: { columns: { qrCode: true, ownerName: true } } },
          orderBy: [desc(schema.canVisits.visitedAt)],
          limit,
        }),
        db.$count(schema.canVisits, whereClause),
      ]);

      return sendSuccess(reply, {
        items: rows.map((v) => ({
          id: v.id,
          offline_id: v.offlineId,
          assignment_id: v.assignmentId,
          period: `${v.periodYear}-${String(v.periodMonth).padStart(2, '0')}`,
          can_id: v.canId,
          qr_code: v.can?.qrCode ?? '',
          owner_name: v.can?.ownerName ?? '',
          purpose: v.purpose,
          outcome: v.outcome,
          condition: v.condition,
          received_at: v.receivedAt,
          visited_at: v.visitedAt,
          notes: v.notes,
        })),
        pagination: {
          limit,
          total,
          total_pages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  /**
   * POST /mobile/cans/:canId/visits
   *
   * Tindakan NON_AKTIF tanpa nominal. Kaleng Isi dengan nominal memakai
   * /visits-filled agar collection dan perubahan kondisi berada dalam satu transaksi.
   */
  fastify.post('/cans/:canId/visits', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { canId } = request.params as { canId: string };
      const body = canVisitSchema.parse(request.body || {});
      const user = request.currentUser!;
      const officerId = user.officerId;
      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');
      if (body.outcome === 'ISI') {
        return sendError(reply, 400, 'NOMINAL_REQUIRED', 'Kaleng Isi harus mengirim nominal dan kondisi fisik');
      }

      const can = await db.query.cans.findFirst({
        where: eq(schema.cans.id, canId),
        with: { branch: { columns: { districtId: true } } },
        columns: { id: true, condition: true, isActive: true, branchId: true },
      });
      if (!can) return sendError(reply, 404, 'CAN_NOT_FOUND', 'Kaleng tidak ditemukan');
      await assertCanAccess(user, can, 'Kaleng ini bukan wilayah Anda');

      const visitedAt = body.visited_at ? new Date(body.visited_at) : new Date();
      const replayOperation = (existing: typeof schema.canVisits.$inferSelect) => {
        const identical =
          existing.canId === canId &&
          existing.officerId === officerId &&
          (!body.assignment_id || existing.assignmentId === body.assignment_id) &&
          existing.outcome === body.outcome &&
          existing.condition === (body.condition ?? null) &&
          existing.reasonCode === (body.reason_code ?? null) &&
          existing.notes === (body.notes ?? null) &&
          existing.visitedAt.getTime() === visitedAt.getTime();
        if (!identical) {
          return sendError(reply, 409, 'OPERATION_ID_CONFLICT', 'ID tindakan sudah digunakan untuk isi yang berbeda');
        }
        return sendSuccess(reply, {
          id: existing.id,
          can_id: canId,
          outcome: existing.outcome,
          visited_at: existing.visitedAt,
          condition: existing.condition ?? can.condition,
          offline_id: existing.offlineId,
          message: 'Tindakan yang sama sudah diterima server',
        }, 200);
      };
      if (body.offline_id) {
        const existing = await db.query.canVisits.findFirst({
          where: eq(schema.canVisits.offlineId, body.offline_id),
        });
        if (existing) return replayOperation(existing);
      }
      if (body.replay_only) {
        const committed = await db.transaction(async tx => {
          await lockCanRow(tx, canId);
          return tx.query.canVisits.findFirst({ where: eq(schema.canVisits.offlineId, body.offline_id!) });
        });
        if (committed) return replayOperation(committed);
        return sendError(reply, 409, 'VISIT_REVISION_REQUIRED', 'Kunjungan lama belum dikonfirmasi dan tidak memiliki revisi tugas. Tinjau catatan sebelum melanjutkan.');
      }

      const current = can.condition as CanConditionValue;
      if (current !== 'NON_AKTIF') {
        return sendError(reply, 409, 'CAN_NOT_NON_ACTIVE', 'Tindakan khusus hanya tersedia untuk kaleng NON_AKTIF');
      }
      const resolution = resolveNonActiveVisit(body.outcome, body.condition);

      // Tugas logis milik petugas ini. APK baru mengirim assignment_id;
      // APK lama tidak, jadi fallback ke tugas ACTIVE pada display_period.
      let visitPeriod = (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod();
      let targetAssignment: { id: string; periodYear: number; periodMonth: number } | null = null;
      if (body.assignment_id) {
        const found = await db.query.assignments.findFirst({
          where: and(
            eq(schema.assignments.id, body.assignment_id),
            eq(schema.assignments.canId, canId),
            eq(schema.assignments.officerId, officerId),
            eq(schema.assignments.status, 'ACTIVE'),
          ),
          columns: { id: true, periodYear: true, periodMonth: true },
        });
        targetAssignment = found ?? null;
        if (!targetAssignment) {
          if (body.offline_id) {
            const committed = await db.query.canVisits.findFirst({
              where: eq(schema.canVisits.offlineId, body.offline_id),
            });
            if (committed) return replayOperation(committed);
          }
          return sendError(reply, 403, 'ASSIGNMENT_INVALID', 'Tugas tidak valid atau bukan milik Anda');
        }
        visitPeriod = { year: targetAssignment.periodYear, month: targetAssignment.periodMonth };
      } else {
        // APK lama tanpa assignment_id: fallback hanya boleh bila tepat satu
        // tugas aktif milik petugas pada periode tampilan dapat dibuktikan.
        const found = await db.query.assignments.findMany({
          where: and(
            eq(schema.assignments.canId, canId),
            eq(schema.assignments.officerId, officerId),
            eq(schema.assignments.periodYear, visitPeriod.year),
            eq(schema.assignments.periodMonth, visitPeriod.month),
            eq(schema.assignments.status, 'ACTIVE'),
          ),
          columns: { id: true, periodYear: true, periodMonth: true },
          limit: 2,
        });
        if (found.length === 0) {
          return sendError(
            reply,
            409,
            'ASSIGNMENT_REQUIRED',
            'Tugas aktif untuk kaleng ini tidak ditemukan. Muat ulang daftar tugas lalu coba lagi.',
          );
        }
        if (found.length > 1) {
          return sendError(
            reply,
            409,
            'ASSIGNMENT_AMBIGUOUS',
            'Ada lebih dari satu tugas aktif untuk kaleng ini. Pilih tugas dari daftar, bukan scan lama.',
          );
        }
        targetAssignment = found[0] ?? null;
        if (targetAssignment) {
          visitPeriod = { year: targetAssignment.periodYear, month: targetAssignment.periodMonth };
        }
      }

      const transactionResult = await db.transaction(async (tx) => {
        // Kunci baris kaleng: dua tindakan bersamaan tidak boleh saling menimpa.
        const locked = await lockCanRow(tx, canId);
        if (body.offline_id) {
          const existing = await tx.query.canVisits.findFirst({
            where: eq(schema.canVisits.offlineId, body.offline_id),
          });
          if (existing) return {visit: existing, replayed: true};
        }
        if (locked.condition !== 'NON_AKTIF') {
          throw new AppError('CAN_NOT_NON_ACTIVE', 'Tindakan khusus hanya tersedia untuk kaleng Masa jeda', 409);
        }
        if (!targetAssignment) {
          throw new AppError(
            'ASSIGNMENT_REQUIRED',
            'Tugas aktif untuk kaleng ini tidak ditemukan',
            409,
          );
        }
        // Baca ulang setelah lock: transfer dapat mengubah pemilik/status
        // di antara pengecekan awal dan transaksi.
        // Returned cans close multiple periods, so acquire the entire set in
        // the same order as period completion, not the action-period row first.
        const returningRows = body.outcome === 'DIKEMBALIKAN' ? await lockActiveAssignmentsForCan(tx, canId) : undefined;
        const lockedAssignment = returningRows
          ? returningRows.find(row => row.id === targetAssignment.id)
          : (await tx.select().from(schema.assignments).where(eq(schema.assignments.id, targetAssignment.id)).for('update'))[0];
        if (
          !lockedAssignment
          || lockedAssignment.status !== 'ACTIVE'
          || lockedAssignment.officerId !== officerId
          || lockedAssignment.canId !== canId
          || lockedAssignment.periodYear !== visitPeriod.year
          || lockedAssignment.periodMonth !== visitPeriod.month
        ) {
          throw new AppError(
            'ASSIGNMENT_INVALID',
            'Tugas ini sudah berubah atau bukan milik Anda. Muat ulang daftar tugas.',
            409,
          );
        }
        assertVisitAssignmentRevision(lockedAssignment, body.assignment_updated_at, body.offline_id);
        // Multi-period returns acquire all submission locks in a shared
        // order in closeActiveAssignmentsForCan before committing any writes.
        if (!returningRows) await assertSubmissionOpen(tx, officerId, lockedAssignment.periodYear, lockedAssignment.periodMonth);

        const currentState: CanState = {
          lifecycleStatus: locked.lifecycleStatus,
          physicalCondition: locked.physicalCondition,
          physicalConditionSource: locked.physicalConditionSource ?? 'OBSERVED',
        };
        const nextState = stateAfterVisitOutcome(
          currentState,
          body.outcome as 'ISI' | 'KOSONG' | 'DIKEMBALIKAN' | 'TIDAK_DIKUNJUNGI',
          body.condition as 'BAIK' | 'RUSAK' | 'HILANG' | undefined,
        );
        const nextLegacy = deriveLegacyCondition(nextState.lifecycleStatus, nextState.physicalCondition);

        const inserted = await tx.insert(schema.canVisits).values({
          canId,
          officerId,
          assignmentId: targetAssignment?.id ?? null,
          offlineId: body.offline_id ?? null,
          periodYear: visitPeriod.year,
          periodMonth: visitPeriod.month,
          purpose: 'VERIFIKASI',
          outcome: body.outcome,
          condition: body.condition ?? null,
          reasonCode: body.reason_code ?? null,
          visitedAt,
          notes: body.notes ?? null,
        }).returning();

        await tx.update(schema.cans).set({
          lifecycleStatus: nextState.lifecycleStatus,
          physicalCondition: nextState.physicalCondition,
          physicalConditionSource: nextState.physicalConditionSource,
          condition: nextLegacy,
          isActive: deriveIsActive(nextState.lifecycleStatus),
          updatedAt: new Date(),
        }).where(eq(schema.cans.id, canId));

        await recordCanStateChange(tx, {
          canId,
          before: { ...currentState, branchId: locked.branchId },
          after: { ...nextState, branchId: locked.branchId },
          effectiveAt: visitedAt,
          sourceType: CAN_STATE_SOURCE.CAN_VISIT,
          sourceId: inserted[0].id,
          actorId: user.userId ?? null,
          reasonCode: body.outcome,
          periodYear: visitPeriod.year,
          periodMonth: visitPeriod.month,
          triggerAssignmentId: targetAssignment?.id ?? null,
        });

        if (body.outcome === 'DIKEMBALIKAN') {
          // Kaleng keluar dari sistem: tutup semua tugas ACTIVE untuk kaleng
          // ini, termasuk tugas kunjungan dan tugas penjemputan yang mungkin
          // masih terbuka. Penutupan memakai FINAL guard + lock identitas —
          // tugas yang periodenya sudah FINAL ditolak dengan instruksi reopen.
          await closeActiveAssignmentsForCan(tx, canId, visitedAt, 'COMPLETED', {
            outcome: 'DIKEMBALIKAN_PETUGAS',
            sourceId: inserted[0].id,
            closedBy: user.userId ?? null,
            reasonCode: body.reason_code ?? 'RETURNED_PHYSICAL',
          }, returningRows);
        } else if (targetAssignment) {
          // Kosong / tidak dikunjungi: tutup tugas VISIT bulan ini supaya
          // APK tidak menampilkan kartu yang sama sampai periode berikutnya.
          await tx.update(schema.assignments)
            .set({
              status: body.outcome === 'TIDAK_DIKUNJUNGI' ? 'UNCOLLECTED' : 'COMPLETED',
              skipReasonCode:
                body.outcome === 'TIDAK_DIKUNJUNGI' ? (body.reason_code ?? 'OTHER') : null,
              completedAt: new Date(),
              updatedAt: new Date(Math.max(Date.now(), lockedAssignment.updatedAt.getTime() + 1)),
            })
            .where(eq(schema.assignments.id, targetAssignment.id));
        }

        await insertActivityLog({
          userId: user.userId,
          officerId,
          actionType: 'CAN_VISIT_RECORDED',
          entityType: 'can',
          entityId: canId,
          oldData: { from: current },
          newData: { outcome: body.outcome, to: nextLegacy, visited_at: visitedAt.toISOString() },
          ipAddress: 'can-visit',
          userAgent: null,
        }, tx);
        return {visit: inserted[0]!, replayed: false};
      });

      if (transactionResult.replayed) return replayOperation(transactionResult.visit);
      const visit = transactionResult.visit;
      return sendSuccess(reply, {
        id: visit.id,
        can_id: canId,
        outcome: body.outcome,
        visited_at: visit.visitedAt,
        condition: resolution.condition,
        offline_id: visit.offlineId,
        message: resolution.condition === 'DIKEMBALIKAN'
          ? 'Kaleng dikembalikan dan menunggu penerimaan admin'
          : 'Tindakan Masa jeda berhasil dicatat',
      }, 201);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      if (isAppError(error)) return sendError(reply, error.statusCode, error.code, error.message);
      return sendInternalError(reply, error, fastify.log);
    }
  });

  /**
   * Kompatibilitas APK lama: Kaleng Isi + nominal atomik. Perilaku sekarang
   * memakai writer hasil terpadu (BERISI), bukan jalur status terpisah.
   */
  fastify.post('/cans/:canId/visits-filled', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { canId } = request.params as { canId: string };
      const body = canVisitSubmitSchema.parse(request.body || {});
      const user = request.currentUser!;
      const officerId = user.officerId;
      if (!officerId) return sendError(reply, 403, 'FORBIDDEN', 'Bukan akun petugas');

      const can = await db.query.cans.findFirst({
        where: eq(schema.cans.id, canId),
        with: { branch: { columns: { districtId: true } } },
        columns: { id: true, condition: true, isActive: true, branchId: true },
      });
      if (!can) return sendError(reply, 404, 'CAN_NOT_FOUND', 'Kaleng tidak ditemukan');
      await assertCanAccess(user, can, 'Kaleng ini bukan wilayah Anda');
      if (can.condition !== 'NON_AKTIF') {
        return sendError(reply, 409, 'CAN_NOT_NON_ACTIVE', 'Kaleng Isi hanya tersedia untuk kaleng Masa jeda');
      }

      const visitedAt = new Date(body.collected_at);
      const [collection, visit] = await db.transaction(async (tx) => {
        const assignment = await validateAssignmentForSubmit(tx, body.assignment_id, canId, officerId);
        assertVisitAssignmentRevision(assignment, body.assignment_updated_at, body.offline_id);

        const submitted = await submitCollection(tx, {
          assignmentId: assignment.id,
          canId,
          officerId,
          actorUserId: user.userId,
          allowNonActiveRestore: true,
          visitOutcome: 'ISI',
          resultOutcome: 'BERISI',
          nominal: body.nominal,
          collectedAt: visitedAt,
          latitude: body.latitude?.toString(),
          longitude: body.longitude?.toString(),
          deviceInfo: body.device_info,
          condition: body.condition,
          physicalCondition: body.physical_condition,
        });
        const inserted = await tx.insert(schema.canVisits).values({
          canId,
          officerId,
          assignmentId: assignment.id,
          periodYear: assignment.periodYear,
          periodMonth: assignment.periodMonth,
          purpose: 'VERIFIKASI',
          outcome: 'ISI',
          condition: body.condition,
          visitedAt,
          notes: body.notes ?? null,
        }).returning();
        await insertActivityLog({
          userId: user.userId,
          officerId,
          actionType: 'CAN_VISIT_RECORDED',
          entityType: 'can',
          entityId: canId,
          oldData: { from: 'NON_AKTIF' },
          newData: { outcome: 'ISI', to: body.condition, nominal: body.nominal },
          ipAddress: 'can-visit-filled',
          userAgent: null,
        }, tx);
        await evaluateEmptyStreakForCan(canId, tx);
        return [submitted, inserted[0]] as const;
      });

      return sendSuccess(reply, {
        id: visit.id,
        can_id: canId,
        outcome: 'ISI',
        visited_at: visit.visitedAt,
        condition: body.condition,
        collection_id: collection.id,
      }, 201);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      if (isAppError(error)) return sendError(reply, error.statusCode, error.code, error.message);
      return sendInternalError(reply, error, fastify.log);
    }
  });
}
