import { sql } from 'drizzle-orm';
import type { db } from '../config/database';

/** Hold the same transaction lock for task mutations and PPK finalization. */
export async function lockPpkSubmissionIdentity(
  tx: Pick<typeof db, 'execute'>, officerId: string, year: number, month: number,
): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ppk-submission:${officerId}:${year}:${month}`}, 0))`);
}
