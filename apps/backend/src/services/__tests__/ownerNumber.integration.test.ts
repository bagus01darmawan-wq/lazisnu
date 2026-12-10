/**
 * Opt-in only: dedicated local database lazisnu_owner_integration, already
 * migrated. Never point this suite at staging, production, or a shared test DB.
 */
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import * as schema from '../../database/schema';

const enabled = process.env.RUN_OWNER_DB_INTEGRATION === '1';
const integration = enabled ? describe : describe.skip;

integration('integrasi nomor pemilik dengan PostgreSQL terisolasi', () => {
  let db: typeof import('../../config/database').db;
  let closeDb: typeof import('../../config/database').closeDbConnection;
  let service: typeof import('../canService');
  let queryService: typeof import('../collectionQueryService');
  const districtId = randomUUID();
  const branchId = randomUUID();
  const userId = randomUUID();
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const ids: string[] = [];
  const actor = { role: 'ADMIN_RANTING' as const, branchId, userId };

  beforeAll(async () => {
    // Check before importing the database module or opening any connection.
    let url: URL;
    try { url = new URL(process.env.DATABASE_URL || ''); }
    catch { throw new Error('DATABASE_URL uji tidak valid'); }
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
        url.pathname !== '/lazisnu_owner_integration' || url.search || url.hash) {
      throw new Error('Ditolak: wajib database lokal khusus lazisnu_owner_integration tanpa parameter URL');
    }
    const database = await import('../../config/database.js');
    db = database.db;
    closeDb = database.closeDbConnection;
    service = await import('../canService.js');
    queryService = await import('../collectionQueryService.js');
    await db.insert(schema.districts).values({ id: districtId, code: `OI${tag}`, name: 'Uji integrasi', regionCode: '33' });
    await db.insert(schema.branches).values({ id: branchId, districtId, code: `OB${tag}`, name: 'Uji integrasi' });
    await db.insert(schema.users).values({ id: userId, branchId, email: `${tag}@example.invalid`, passwordHash: 'test-only', fullName: 'Uji integrasi', phone: `TEST-${tag}`, role: 'ADMIN_RANTING' });
  });

  afterAll(async () => {
    if (!db) return;
    try {
      if (ids.length) {
        await db.delete(schema.canStateHistory).where(inArray(schema.canStateHistory.canId, ids));
        await db.delete(schema.cans).where(inArray(schema.cans.id, ids));
      }
      await db.delete(schema.users).where(eq(schema.users.id, userId));
      await db.delete(schema.branches).where(eq(schema.branches.id, branchId));
      await db.delete(schema.districts).where(eq(schema.districts.id, districtId));
    } finally {
      await closeDb();
    }
  });

  it('buat, edit, dan cari nomor kanonis tanpa kolom lama', async () => {
    const created = await service.createCan({ owner_name: 'Pemilik uji', owner_whatsapp: '081234567890', qr_code: `OWNER-${tag}` }, actor);
    ids.push(created.id);
    expect(created).toMatchObject({ ownerWhatsapp: '081234567890' });
    expect(created).not.toHaveProperty('ownerPhone');
    await service.updateCan(created.id, { owner_whatsapp: '082345678901' }, actor);
    const updated = await db.query.cans.findFirst({ where: eq(schema.cans.id, created.id) });
    expect(updated).toMatchObject({ ownerWhatsapp: '082345678901' });
    expect((await queryService.buildCollectionsQuery({ search: '082345678901', scope: { branchId } })).emptyResult).toBe(false);
  });

  it('impor menyimpan nomor kanonis dan mempertahankan placeholder', async () => {
    const imported = await service.createBulkCans(branchId, [
      { qr_code: `IM1-${tag}`, owner_name: 'Uji 1', owner_whatsapp: '085678901234' },
      { qr_code: `IM2-${tag}`, owner_name: 'Uji 2' },
    ], actor);
    ids.push(...imported.map((row) => row.id));
    expect(imported[0]).toMatchObject({ ownerWhatsapp: '085678901234' });
    expect(imported[1]).toMatchObject({ ownerWhatsapp: '0000000000' });
  });
});
