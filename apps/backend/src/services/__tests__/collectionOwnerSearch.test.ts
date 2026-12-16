import { PgDialect } from 'drizzle-orm/pg-core';
import { db } from '../../config/database';
import { buildCollectionsQuery } from '../collectionQueryService';

jest.mock('../../config/database', () => ({ db: { select: jest.fn() } }));

describe('pencarian nomor pemilik dalam laporan', () => {
  it('mencari kolom WhatsApp dengan pola pencarian yang ada', async () => {
    const where = jest.fn().mockResolvedValue([]);
    (db.select as jest.Mock).mockReturnValue({ from: () => ({ where }) });
    const result = await buildCollectionsQuery({ search: '081234', scope: {} });
    const query = new PgDialect().sqlToQuery(where.mock.calls[where.mock.calls.length - 1][0]);
    expect(query.sql).toContain('"cans"."owner_whatsapp"');
    expect(query.sql).not.toContain('"cans"."owner_phone"');
    expect(query.params).toContain('%081234%');
    expect(result.emptyResult).toBe(true);
  });
});
