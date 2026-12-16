import { db } from '../config/database';
import * as schema from '../database/schema';
import { eq, and, asc, ne, notInArray } from 'drizzle-orm';
import { ensureTaskIdsForAssignments } from './periodTaskService';

/**
 * Cari kaleng yang belum punya tugas untuk periode tertentu.
 *
 * Aktif dan Masa jeda (lifecycle NON_AKTIF) sama-sama masuk target. Hanya
 * kaleng Nonaktif (lifecycle DIKEMBALIKAN / is_active=false) yang keluar.
 * Kondisi fisik (RUSAK/HILANG) tetap dimensi terpisah dan tidak mengubah
 * eligibility.
 */
export async function findCansWithoutAssignment(year: number, month: number) {
  const existingAssignments = await db.query.assignments.findMany({
    where: and(
      eq(schema.assignments.periodYear, year),
      eq(schema.assignments.periodMonth, month)
    ),
    columns: { canId: true },
  });
  const assignedCanIds = existingAssignments.map((a) => a.canId);

  const cansToAssign = await db.query.cans.findMany({
    where: and(
      eq(schema.cans.isActive, true),
      ne(schema.cans.condition, 'DIKEMBALIKAN'),
      assignedCanIds.length > 0 ? notInArray(schema.cans.id, assignedCanIds) : undefined,
    ),
    with: {
      branch: {
        with: {
          officers: {
            where: eq(schema.officers.isActive, true),
            orderBy: [asc(schema.officers.createdAt)],
          },
        },
      },
    },
  });

  return { cansToAssign, assignedCanIds };
}

type CanWithOfficers = typeof schema.cans.$inferSelect & {
  branch: typeof schema.branches.$inferSelect & {
    officers: (typeof schema.officers.$inferSelect)[];
  } | null;
};

type AssignmentInsert = typeof schema.assignments.$inferInsert;

/**
 * Generate assignment data menggunakan round-robin per ranting
 * Setiap kaleng di-round-robin ke petugas aktif di ranting yang sama
 * O(N) dengan Map<branchId, counter>
 */
export function buildRoundRobinAssignments(
  cansToAssign: CanWithOfficers[],
  year: number,
  month: number,
): AssignmentInsert[] {
  const assignmentData: AssignmentInsert[] = [];
  const branchCounter = new Map<string, number>();

  for (const can of cansToAssign) {
    const officers = can.branch?.officers ?? [];
    if (officers.length === 0) continue;

    const branchId = can.branchId;
    const currentCount = branchCounter.get(branchId) ?? 0;
    const idx = currentCount % officers.length;
    const assignedOfficer = officers[idx] ?? officers[0];
    branchCounter.set(branchId, currentCount + 1);

    assignmentData.push({
      canId: can.id,
      officerId: assignedOfficer.id,
      periodYear: year,
      periodMonth: month,
      // Proyek historis; semua tugas baru memakai satu jenis operasional.
      kind: 'PICKUP',
      status: 'ACTIVE' as const,
    });
  }

  return assignmentData;
}

/**
 * Generate assignment data menggunakan first-officer (ambil petugas pertama)
 */
export function buildFirstOfficerAssignments(
  cansToAssign: CanWithOfficers[],
  year: number,
  month: number,
): AssignmentInsert[] {
  const assignmentData: AssignmentInsert[] = [];

  for (const can of cansToAssign) {
    const officers = can.branch?.officers ?? [];
    if (officers.length === 0) continue;

    const primaryOfficer = officers[0];
    const backupOfficer = officers.length > 1 ? officers[1] : null;

    assignmentData.push({
      canId: can.id,
      officerId: primaryOfficer.id,
      backupOfficerId: backupOfficer?.id || null,
      periodYear: year,
      periodMonth: month,
      kind: 'PICKUP',
      status: 'ACTIVE' as const,
      assignedAt: new Date(),
    });
  }

  return assignmentData;
}

/**
 * Batch insert assignments ke database.
 *
 * `tx` opsional: bila dipakai di dalam transaksi (route assign massal yang
 * mengunci baris kaleng), chunk dijalankan berurutan pada koneksi transaksi
 * yang sama agar lock FOR UPDATE tetap berlaku sampai semua chunk selesai.
 */
export async function insertAssignments(
  assignmentData: AssignmentInsert[],
  useOnConflictDoNothing = false,
  tx: Pick<typeof db, 'insert' | 'select' | 'update' | 'query' | 'execute'> = db
) {
  if (assignmentData.length === 0) return { created: 0 };

  const taskIds = await ensureTaskIdsForAssignments(tx, assignmentData);
  const rows = assignmentData.map((assignment) => ({
    ...assignment,
    taskId: assignment.taskId ?? taskIds.get(
      `${assignment.canId}:${assignment.periodYear}:${assignment.periodMonth}`,
    ),
  }));

  const chunkSize = 50;
  const chunks: AssignmentInsert[][] = [];
  for (let i = 0; i < rows.length; i += chunkSize) {
    chunks.push(rows.slice(i, i + chunkSize));
  }

  let created = 0;
  for (const chunk of chunks) {
    if (useOnConflictDoNothing) {
      const inserted = await tx
        .insert(schema.assignments)
        .values(chunk as any)
        .onConflictDoNothing()
        .returning({ id: schema.assignments.id });
      created += inserted.length;
    } else {
      const inserted = await tx
        .insert(schema.assignments)
        .values(chunk as any)
        .returning({ id: schema.assignments.id });
      created += inserted.length;
    }
  }

  return { created };
}
