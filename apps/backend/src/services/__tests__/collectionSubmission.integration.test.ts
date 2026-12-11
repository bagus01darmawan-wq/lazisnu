import { db, closeDbConnection } from '../../config/database';
import * as schema from '../../database/schema';
import { submitCollection, resubmitCollection, validateAssignmentForSubmit } from '../collectionSubmission';
import { and, eq, sql } from 'drizzle-orm';
import { ErrorCode } from '../../utils/errorCatalog';
import Fastify from 'fastify';
import { collectionsRoutes } from '../../routes/mobile/collections';
import { syncRoutes } from '../../routes/mobile/sync';
import { tasksRoutes } from '../../routes/mobile/tasks';
import { currentOperationalPeriod } from '../../utils/operationalTimeZone';
import { sendWhatsAppNotification } from '../whatsapp';
import { cancelGatewayBranchJob } from '../gatewayDeliveryStatus';
import { readCollectionOwnerContact } from '../collectionOwnerContact';

// Uji DB dan HTTP sungguhan; jangan pernah menghubungi antrean/layanan WhatsApp.
jest.mock('../whatsapp', () => ({
  sendWhatsAppNotification: jest.fn(),
  gatewayRequestId: jest.fn((key: string) => `test-${key}`),
}));
jest.mock('../gatewayDeliveryStatus', () => ({ cancelGatewayBranchJob: jest.fn() }));

/**
 * RULE immutable koleksi (migration 0004) memblokir DELETE/UPDATE pada collections.
 * Untuk kebutuhan cleanup data test, rules dinonaktifkan sementara lalu dibuat ulang.
 */
async function withImmutableRulesDisabled(fn: () => Promise<void>) {
  await db.execute(sql`DROP RULE IF EXISTS disable_delete_koleksi ON collections`);
  await db.execute(sql`DROP RULE IF EXISTS disable_update_nominal_koleksi ON collections`);
  try {
    await fn();
  } finally {
    await db.execute(sql`CREATE OR REPLACE RULE disable_delete_koleksi AS ON DELETE TO collections DO INSTEAD NOTHING`);
    await db.execute(sql`CREATE OR REPLACE RULE disable_update_nominal_koleksi AS ON UPDATE TO collections WHERE NEW.nominal <> OLD.nominal DO INSTEAD NOTHING`);
  }
}

describe('Collection Submission Integration Test', () => {
  let branchId: string;
  let canId: string;
  let officerId: string;
  let assignmentId: string;
  let userId: string;

  let districtId: string;

  beforeAll(async () => {
    // ── Bersihkan sisa data dari test run sebelumnya (idempotent) ──
    // Urutan: child → parent (karena foreign key constraints)
    await withImmutableRulesDisabled(async () => {
      // 1. Hapus collections & assignments terkait can 'TEST-QR-INT'
      const oldCans = await db.query.cans.findMany({
        where: eq(schema.cans.qrCode, 'TEST-QR-INT'),
        columns: { id: true },
      });
      for (const c of oldCans) {
        await db.delete(schema.collections).where(eq(schema.collections.canId, c.id));
        await db.delete(schema.assignments).where(eq(schema.assignments.canId, c.id));
        await db.delete(schema.cans).where(eq(schema.cans.id, c.id));
      }

      // 2. Hapus officers dengan employeeCode 'EMP-001'
      const oldOfficers = await db.query.officers.findMany({
        where: eq(schema.officers.employeeCode, 'EMP-001'),
        columns: { id: true },
      });
      for (const o of oldOfficers) {
        await db.delete(schema.activityLogs).where(eq(schema.activityLogs.officerId, o.id));
        await db.delete(schema.assignments).where(eq(schema.assignments.officerId, o.id));
        await db.delete(schema.officers).where(eq(schema.officers.id, o.id));
      }

      // 3. Hapus users dengan email test
      await db.delete(schema.users).where(eq(schema.users.email, 'officer-int@test.com'));

      // 4. Hapus branches dengan code 'BTI'
      await db.delete(schema.branches).where(eq(schema.branches.code, 'BTI'));

      // 5. Hapus districts dengan code 'DTI'
      await db.delete(schema.districts).where(eq(schema.districts.code, 'DTI'));
    });

    // ── Insert data baru ──

    // Insert district
    const [district] = await db.insert(schema.districts).values({
      name: 'District Test Integration',
      code: 'DTI',
      regionCode: 'DT',
    }).returning();
    districtId = district.id;

    // Insert branch
    const [branch] = await db.insert(schema.branches).values({
      districtId,
      name: 'Branch Test Integration',
      code: 'BTI',
    }).returning();
    branchId = branch.id;

    // Insert can
    const [can] = await db.insert(schema.cans).values({
      branchId,
      ownerName: 'Owner Test',
      ownerWhatsapp: '081234567890',
      qrCode: 'TEST-QR-INT',
    }).returning();
    canId = can.id;

    // Insert user + officer
    const [user] = await db.insert(schema.users).values({
      email: 'officer-int@test.com',
      passwordHash: 'hash',
      fullName: 'Officer Test',
      role: 'PETUGAS',
      branchId,
      phone: '081234567800',
    }).returning();
    userId = user.id;

    const [officer] = await db.insert(schema.officers).values({
      userId: user.id,
      districtId,
      branchId,
      employeeCode: 'EMP-001',
      fullName: 'Officer Test',
      phone: '081234567800',
    }).returning();
    officerId = officer.id;

    // Insert assignment — periode BERJALAN dinamis (C1-T2: validate kini menolak
    // periode terkunci; fixture statis Juni 2026 akan selalu terkunci).
    const now = new Date();
    const [assignment] = await db.insert(schema.assignments).values({
      officerId,
      canId,
      periodYear: now.getFullYear(),
      periodMonth: now.getMonth() + 1,
      status: 'ACTIVE',
    }).returning();
    assignmentId = assignment.id;
  });

  afterAll(async () => {
    // cleanup
    await withImmutableRulesDisabled(async () => {
      await db.delete(schema.collections).where(eq(schema.collections.canId, canId));
      await db.delete(schema.assignments).where(eq(schema.assignments.id, assignmentId));
      await db.delete(schema.activityLogs).where(eq(schema.activityLogs.officerId, officerId));
      await db.delete(schema.officers).where(eq(schema.officers.id, officerId));
      await db.delete(schema.users).where(eq(schema.users.id, userId));
      await db.delete(schema.cans).where(eq(schema.cans.id, canId));
      await db.delete(schema.branches).where(eq(schema.branches.id, branchId));
      await db.delete(schema.districts).where(eq(schema.districts.id, districtId));
    });
    await closeDbConnection();
  });

  it('should submit collection successfully (INSERT) and update totalCollected', async () => {
    await db.transaction(async (tx) => {
      // Validate
      const assignment = await validateAssignmentForSubmit(tx as any, assignmentId, canId, officerId);
      expect(assignment.id).toBe(assignmentId);

      // Submit
      const collection = await submitCollection(tx as any, {
        assignmentId,
        canId,
        officerId,
        nominal: 50000,
        collectedAt: new Date(),
      });

      expect(collection.submitSequence).toBe(1);
      expect(collection.nominal).toBe(BigInt(50000));
    });

    // Check DB effects
    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, canId) });
    expect(can?.totalCollected).toBe(BigInt(50000));
    expect(can?.collectionCount).toBe(1);

    const assignment = await db.query.assignments.findFirst({ where: eq(schema.assignments.id, assignmentId) });
    expect(assignment?.status).toBe('COMPLETED');
  });

  it('should resubmit collection successfully and update diff', async () => {
    const col = await db.query.collections.findFirst({
      where: eq(schema.collections.canId, canId)
    });
    
    expect(col).toBeDefined();

    await db.transaction(async (tx) => {
      const { newCollection } = await resubmitCollection(tx as any, {
        collectionId: col!.id,
        nominal: 75000,
        alasanResubmit: 'Salah ketik nominal',
      });

      expect(newCollection.submitSequence).toBe(2);
      expect(newCollection.nominal).toBe(BigInt(75000));
      expect(newCollection.alasanResubmit).toBe('Salah ketik nominal');
    });

    // Check DB effects (Total should be 75000)
    const can = await db.query.cans.findFirst({ where: eq(schema.cans.id, canId) });
    expect(can?.totalCollected).toBe(BigInt(75000));
  });

  it('mengakui ulang operasi koreksi yang sama tanpa menambah versi atau nominal', async () => {
    const source = await db.query.collections.findFirst({
      where: and(eq(schema.collections.canId, canId), eq(schema.collections.submitSequence, 2)),
    });
    expect(source).toBeDefined();
    const input = {
      collectionId: source!.id,
      nominal: 76000,
      alasanResubmit: 'Uji koreksi idempoten',
      requiredOfficerId: officerId,
      operationId: 'test-operation-sync-unique',
    };
    const [first, replay] = await Promise.all([
      db.transaction(tx => resubmitCollection(tx as any, input)),
      db.transaction(tx => resubmitCollection(tx as any, input)),
    ]);
    expect(first.newCollection.id).toBe(replay.newCollection.id);
    const rows = await db.query.collections.findMany({where: eq(schema.collections.canId, canId)});
    expect(rows.filter(row => row.submitSequence === 3)).toHaveLength(1);
    expect((await db.query.cans.findFirst({where: eq(schema.cans.id, canId)}))?.totalCollected).toBe(BigInt(76000));
    await expect(db.transaction(tx => resubmitCollection(tx as any, {...input, nominal: 77000})))
      .rejects.toMatchObject({code: ErrorCode.CONFLICT});
    await expect(db.transaction(tx => resubmitCollection(tx as any, {...input, requiredOfficerId: userId})))
      .rejects.toMatchObject({code: ErrorCode.COLLECTION_NOT_FOUND});

    const newer = await db.transaction(tx => resubmitCollection(tx as any, {
      collectionId: first.newCollection.id,
      nominal: 78000,
      alasanResubmit: 'Koreksi lanjutan',
      requiredOfficerId: officerId,
      operationId: 'test-operation-sync-second',
    }));
    const retried = await db.transaction(tx => resubmitCollection(tx as any, input));
    expect(retried.newCollection.id).toBe(first.newCollection.id);
    expect(newer.newCollection.submitSequence).toBe(4);
    expect((await db.query.cans.findFirst({where: eq(schema.cans.id, canId)}))?.totalCollected).toBe(BigInt(78000));
  });

  it('HTTP mengakui operasi koreksi yang sama dan menolak penggunaan ulang payload berbeda', async () => {
    const source = await db.query.collections.findFirst({
      where: and(eq(schema.collections.canId, canId), eq(schema.collections.submitSequence, 4)),
    });
    expect(source).toBeDefined();
    const app = Fastify();
    app.addHook('onRequest', async request => {
      request.currentUser = {userId, officerId, role: 'PETUGAS'} as typeof request.currentUser;
    });
    await app.register(collectionsRoutes);
    await app.ready();
    try {
      const payload = {nominal: 0, alasan_resubmit: 'Uji respons ulang', operation_id: 'http-operation-test'};
      const url = `/collections/${source!.id}/resubmit`;
      const first = await app.inject({method: 'POST', url, payload});
      const replay = await app.inject({method: 'POST', url, payload});
      expect(first.statusCode).toBe(200);
      expect(replay.statusCode).toBe(200);
      expect(replay.json().data.id).toBe(first.json().data.id);
      const conflict = await app.inject({method: 'POST', url, payload: {...payload, nominal: 1}});
      expect(conflict.statusCode).toBe(409);
      expect(conflict.json().error.code).toBe(ErrorCode.CONFLICT);
    } finally {
      await app.close();
    }
  });

  it('should prevent resubmitting an old sequence (NOT_LATEST)', async () => {
    const colSeq1 = await db.query.collections.findFirst({
      // Scope ke kaleng fixture ini: test DB dipakai bersama lintas suite,
      // sehingga submit_sequence=1 milik fixture lain bisa terbaca lebih dulu.
      where: and(
        eq(schema.collections.canId, canId),
        eq(schema.collections.submitSequence, 1),
      ),
    });
    
    expect(colSeq1).toBeDefined();

    await expect(
      db.transaction(async (tx) => {
        await resubmitCollection(tx as any, {
          collectionId: colSeq1!.id,
          nominal: 100000,
          alasanResubmit: 'Coba submit seq lama',
        });
      })
    ).rejects.toMatchObject({ code: ErrorCode.NOT_LATEST });
  });

  it('GW-06: snapshot penerima dibekukan saat pencatatan dan tidak berubah oleh edit profil', async () => {
    const seq1 = await db.query.collections.findFirst({
      where: and(
        eq(schema.collections.canId, canId),
        eq(schema.collections.submitSequence, 1),
      ),
    });
    expect(seq1?.recipientPhoneSnapshot).toBe('081234567890');

    const rows = await db.query.collections.findMany({
      where: eq(schema.collections.canId, canId),
    });
    const latest = rows.sort((a, b) => b.submitSequence - a.submitSequence)[0];
    expect(latest).toBeDefined();

    await db.update(schema.cans)
      .set({ ownerWhatsapp: '089999999999', ownerName: 'Nama Baru' })
      .where(eq(schema.cans.id, canId));

    const { newCollection } = await db.transaction(tx => resubmitCollection(tx as any, {
      collectionId: latest!.id,
      nominal: 79000,
      alasanResubmit: 'Uji snapshot penerima GW-06',
      requiredOfficerId: officerId,
      correctedAt: new Date(),
    }));
    // Baris koreksi membekukan profil terkini saat koreksi dibuat.
    expect(newCollection.recipientPhoneSnapshot).toBe('089999999999');
    expect(newCollection.recipientNameSnapshot).toBe('Nama Baru');

    const seq1After = await db.query.collections.findFirst({
      where: and(
        eq(schema.collections.canId, canId),
        eq(schema.collections.submitSequence, 1),
      ),
    });
    expect(seq1After?.recipientPhoneSnapshot).toBe('081234567890');
  });

  it('GW-19: batch offline membekukan profil saat sinkron, replay dan koreksi menjaga baris asal', async () => {
    jest.clearAllMocks();
    const phoneA = '081111111111';
    const phoneB = '082222222222';
    const phoneC = '083333333333';
    const collectedAt = new Date();
    const period = currentOperationalPeriod(collectedAt);
    const [can] = await db.insert(schema.cans).values({
      branchId, qrCode: 'TEST-QR-GW19', ownerName: 'Profil A', ownerWhatsapp: phoneA,
    }).returning();
    const app = Fastify();
    try {
      const [assignment] = await db.insert(schema.assignments).values({
        officerId, canId: can.id, periodYear: period.year, periodMonth: period.month, status: 'ACTIVE',
      }).returning();
      app.addHook('onRequest', async request => {
        request.currentUser = { userId, officerId, role: 'PETUGAS',
          branchId: request.headers['x-fixture-outside-branch'] ? districtId : branchId };
      });
      await app.register(syncRoutes, { prefix: '/mobile' });
      await app.register(collectionsRoutes, { prefix: '/mobile' });
      await app.register(tasksRoutes, { prefix: '/mobile' });

      // Payload dari perangkat dibuat saat profil masih A. Ia tidak membawa nomor tujuan.
      const item = {
        offline_id: `gw19-${can.id}`, assignment_id: assignment.id, can_id: can.id,
        nominal: 15000, collected_at: collectedAt.toISOString(), physical_condition: 'BAIK',
      };
      const submit = () => app.inject({
        method: 'POST', url: '/mobile/collections/batch', payload: { collections: [item] },
      });
      const rows = () => db.query.collections.findMany({ where: eq(schema.collections.canId, can.id) });
      const editProfile = (ownerWhatsapp: string, ownerName: string) => db.update(schema.cans)
        .set({ ownerWhatsapp, ownerName }).where(eq(schema.cans.id, can.id));

      await editProfile(phoneB, 'Profil B');
      const first = await submit();
      expect(first.statusCode).toBe(200);
      expect(first.json().data.results).toEqual([
        { offline_id: item.offline_id, status: 'COMPLETED', server_id: expect.any(String) },
      ]);
      const id = first.json().data.results[0].server_id;
      const original = {
        id, offlineId: item.offline_id, nominal: BigInt(item.nominal), collectedAt,
        recipientPhoneSnapshot: phoneB, recipientNameSnapshot: 'Profil B', submitSequence: 1,
      };
      expect(await rows()).toEqual([expect.objectContaining(original)]);
      expect(sendWhatsAppNotification).toHaveBeenCalledWith(phoneB, 'Profil B', item.nominal,
        expect.any(String), expect.objectContaining({ collectionId: id, branchId }));

      await editProfile(phoneC, 'Profil C');
      const history = await app.inject({ method: 'GET', url: '/mobile/history' });
      expect(history.statusCode).toBe(200);
      expect(history.json().data.items).toEqual(expect.arrayContaining([
        expect.objectContaining({ id, owner_whatsapp: phoneC, owner_name: 'Profil C' }),
      ]));

      const replay = await submit();
      expect(replay.statusCode).toBe(200);
      expect(replay.json().data.results).toEqual([
        { offline_id: item.offline_id, status: 'ALREADY_SYNCED', server_id: id },
      ]);
      expect(await rows()).toEqual([expect.objectContaining(original)]);
      expect(sendWhatsAppNotification).toHaveBeenCalledTimes(1);

      const corrected = await app.inject({
        method: 'POST', url: `/mobile/collections/${id}/resubmit`,
        payload: { nominal: 16000, alasan_resubmit: 'Fixture GW-19', operation_id: 'gw19-correction' },
      });
      expect(corrected.statusCode).toBe(200);
      const correctionId = corrected.json().data.id;
      const finalRows = await rows();
      expect(finalRows).toEqual(expect.arrayContaining([
        expect.objectContaining(original),
        expect.objectContaining({
          id: correctionId, submitSequence: 2, nominal: BigInt(16000), collectedAt,
          recipientPhoneSnapshot: phoneC, recipientNameSnapshot: 'Profil C',
        }),
      ]));
      expect(finalRows).toHaveLength(2);
      expect(sendWhatsAppNotification).toHaveBeenCalledTimes(2);
      expect(sendWhatsAppNotification).toHaveBeenNthCalledWith(2, phoneC, 'Profil C', 16000,
        expect.any(String), expect.objectContaining({ collectionId: correctionId, isResubmit: true }));
      expect(cancelGatewayBranchJob).toHaveBeenCalledWith(branchId, `test-collection-${id}`);

      // Tugas baru pada kaleng yang sama membaca profil kini dan nominal versi terakhir, bukan versi asli.
      const next = new Date(period.year, period.month, 1);
      const [newTask] = await db.insert(schema.assignments).values({
        officerId, canId: can.id, periodYear: next.getFullYear(), periodMonth: next.getMonth() + 1, status: 'ACTIVE',
      }).returning({ id: schema.assignments.id });
      const details = await app.inject({ method: 'GET', url: `/mobile/assignments/${newTask.id}/can-details` });
      expect(details.statusCode).toBe(200);
      expect(details.json().data).toMatchObject({
        owner_whatsapp: phoneC,
        last_collection: { nominal: 16000, date: collectedAt.toISOString() },
      });

      const contactUrl = `/mobile/collections/${correctionId}/owner-whatsapp`;
      const contact = await app.inject({ method: 'GET', url: contactUrl });
      expect(contact.statusCode).toBe(200);
      expect(contact.headers['cache-control']).toBe('no-store');
      expect(contact.json().data.owner_whatsapp).toBe(phoneC);
      expect((await app.inject({ method: 'GET', url: contactUrl, headers: { 'x-fixture-outside-branch': '1' } })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: `/mobile/collections/${id}/owner-whatsapp` })).statusCode).toBe(404);
      await expect(readCollectionOwnerContact(correctionId, { userId, officerId, branchId },
        new Date(collectedAt.getTime() + 86_400_001))).rejects.toMatchObject({ code: 'CORRECTION_WINDOW_EXPIRED' });

      const update = (owner_whatsapp: string, expected_owner_whatsapp = phoneC, outside = false) => app.inject({
        method: 'POST', url: contactUrl,
        headers: outside ? { 'x-fixture-outside-branch': '1' } : {},
        payload: { owner_whatsapp, expected_owner_whatsapp },
      });
      expect((await update('bukan nomor')).statusCode).toBe(400);
      expect((await update('085500000001', phoneC, true)).statusCode).toBe(404);
      const confirmed = await update('+62 855-0000-0001');
      expect(confirmed.statusCode).toBe(200);
      expect(confirmed.json().data.owner_whatsapp).toBe('6285500000001');
      expect((await update('085500000001')).json().data).toEqual(confirmed.json().data);
      expect((await update('085500000009')).statusCode).toBe(409);
      expect(await rows()).toEqual(finalRows);
      expect(sendWhatsAppNotification).toHaveBeenCalledTimes(2);
      expect(cancelGatewayBranchJob).toHaveBeenCalledTimes(1);
      const audit = await db.query.activityLogs.findMany({ where: and(
        eq(schema.activityLogs.entityId, can.id), eq(schema.activityLogs.actionType, 'CAN_OWNER_CONTACT_CORRECTED'),
      ) });
      expect(audit).toEqual([expect.objectContaining({
        oldData: { owner_whatsapp_last4: phoneC.slice(-4) },
        newData: { owner_whatsapp_last4: '0001', source_collection_id: correctionId },
      })]);
    } finally {
      await app.close();
      await withImmutableRulesDisabled(async () => {
        await db.delete(schema.collections).where(eq(schema.collections.canId, can.id));
        await db.delete(schema.assignments).where(eq(schema.assignments.canId, can.id));
        await db.delete(schema.cans).where(eq(schema.cans.id, can.id));
      });
    }
  });
});
