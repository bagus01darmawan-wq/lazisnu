import { sql, type SQL } from 'drizzle-orm';
import { db } from '../config/database';

/**
 * Hanya catatan WA koleksi; tidak menyentuh transaksi, notifikasi push staf,
 * atau status berhenti gateway. Batas setiap kelompok berasal dari catatan
 * pertamanya; catatan berikutnya tidak memperpanjang masa simpan.
 */
type RetentionRow = { groups: number; records: number };
type RetentionExecutor = (query: SQL) => PromiseLike<RetentionRow[]>;

export async function purgeExpiredWhatsappHistory(options: {
  now?: Date;
  limit?: number;
  dryRun?: boolean;
  execute?: RetentionExecutor;
} = {}) {
  const now = options.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid retention time');
  const requestedLimit = options.limit ?? 100;
  const limit = Number.isFinite(requestedLimit) ? Math.min(500, Math.max(1, Math.floor(requestedLimit))) : 100;
  const dryRun = options.dryRun ?? false;
  const execute: RetentionExecutor = options.execute ?? ((query) => db.execute<RetentionRow>(query));
  const groups = sql`
    select collection_id
    from notifications
    where message_template = 'collection_receipt' and collection_id is not null
    group by collection_id
    having min(created_at) + interval '3 months' <= (${now.toISOString()}::timestamptz at time zone 'UTC')
    order by min(created_at), collection_id
    limit ${limit}
  `;
  if (dryRun) {
    const rows = await execute(sql`
      with expired as (${groups})
      select (select count(*)::int from expired) as groups,
        (select count(*)::int from notifications n
          where n.message_template = 'collection_receipt'
            and n.collection_id in (select collection_id from expired)) as records
    `);
    return { groups: Number(rows[0]?.groups ?? 0), records: Number(rows[0]?.records ?? 0), dryRun };
  }
  const rows = await execute(sql`
    with expired as (${groups}),
    removed as (
      delete from notifications n
      where n.message_template = 'collection_receipt'
        and n.collection_id in (select collection_id from expired)
      returning n.id
    )
    select (select count(*)::int from expired) as groups,
      (select count(*)::int from removed) as records
  `);
  return { groups: Number(rows[0]?.groups ?? 0), records: Number(rows[0]?.records ?? 0), dryRun };
}
