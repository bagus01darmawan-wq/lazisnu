import { sql } from 'drizzle-orm';
import { db, closeDbConnection } from '../../config/database';
import { purgeExpiredWhatsappHistory } from '../whatsappRetention';

// Hanya gunakan database test lokal di CI. Tabel sementara berada dalam satu
// transaksi dan tidak menyentuh tabel sebenarnya, walau nama tabel sama.
const databaseUrl = process.env.DATABASE_URL;
let safeCiDatabase = false;
try {
  const url = new URL(databaseUrl ?? '');
  safeCiDatabase = process.env.CI === 'true' && process.env.NODE_ENV === 'test'
    && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
    && url.pathname === '/lazisnu_test';
} catch {
  safeCiDatabase = false;
}
const suite = safeCiDatabase ? describe : describe.skip;

suite('retensi WA pada tabel database sementara', () => {
  afterAll(async () => { await closeDbConnection(); });

  it('memakai catatan pertama, tidak menghapus transaksi atau notifikasi staf', async () => {
    await db.transaction(async (tx) => {
      await tx.execute(sql`create temporary table notifications (
        id uuid primary key,
        collection_id uuid,
        message_template text,
        created_at timestamp not null
      ) on commit drop`);
      await tx.execute(sql`create temporary table collections (id uuid primary key) on commit drop`);
      await tx.execute(sql`create temporary table recipient_stop_fixture (id integer primary key) on commit drop`);
      await tx.execute(sql`
        insert into collections(id) values
          ('11111111-1111-4111-8111-111111111111'),
          ('22222222-2222-4222-8222-222222222222')
      `);
      await tx.execute(sql`insert into recipient_stop_fixture(id) values (1)`);
      await tx.execute(sql`
        insert into notifications(id, collection_id, message_template, created_at) values
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '11111111-1111-4111-8111-111111111111', 'collection_receipt', '2026-09-08 12:00:00'),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', '11111111-1111-4111-8111-111111111111', 'collection_receipt', '2026-12-01 12:00:00'),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '22222222-2222-4222-8222-222222222222', 'collection_receipt', '2026-09-10 12:00:00'),
          ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', null, 'PENGINGAT_H3', '2026-01-01 12:00:00')
      `);
      const now = new Date('2026-12-09T12:00:00.000Z');
      const execute = (query: Parameters<typeof tx.execute>[0]) => tx.execute<{ groups: number; records: number }>(query);

      expect(await purgeExpiredWhatsappHistory({ now, dryRun: true, execute })).toEqual({ groups: 1, records: 2, dryRun: true });
      expect(await purgeExpiredWhatsappHistory({ now, execute })).toEqual({ groups: 1, records: 2, dryRun: false });

      const left = await tx.execute<{ total: number }>(sql`select count(*)::int as total from notifications`);
      const collections = await tx.execute<{ total: number }>(sql`select count(*)::int as total from collections`);
      const stops = await tx.execute<{ total: number }>(sql`select count(*)::int as total from recipient_stop_fixture`);
      expect(Number(left[0].total)).toBe(2);
      expect(Number(collections[0].total)).toBe(2);
      expect(Number(stops[0].total)).toBe(1);
    });
  });
});
