import {
  closeActiveAssignmentsForCan,
  type AssignmentClosureMeta,
} from './periodTaskService';
import { db } from '../config/database';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Efek perubahan status kaleng terhadap tugas yang masih terbuka.
 *
 * Aktif ↔ Masa jeda TIDAK lagi mengubah jenis tugas atau memindahkan
 * assignment. Keduanya adalah tugas penjemputan yang sama. Hanya kaleng yang
 * benar-benar Nonaktif (fisik sudah dikembalikan) yang menutup segmen aktif.
 */
export async function syncActiveAssignmentsForCan(
  tx: Tx,
  canId: string,
  condition: string,
  now: Date = new Date(),
  closure?: AssignmentClosureMeta,
): Promise<void> {
  if (condition !== 'DIKEMBALIKAN') return;
  await closeActiveAssignmentsForCan(tx, canId, now, 'COMPLETED', closure);
}
