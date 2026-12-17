import { syncCollectionsBatch } from '../mobileSyncService';
import * as schema from '../../database/schema';
import { AppError } from '../../utils/AppError';
import { db } from '../../config/database';
import { logger } from '../../config/logger';
import { submitCollection, validateAssignmentForSubmit, hashCollectionOperationPayload } from '../collectionSubmission';
import { sendWhatsAppNotification } from '../whatsapp';

jest.mock('../periodState', () => ({
  resolveDisplayPeriod: jest.fn(),
}));

jest.mock('../../utils/operationalTimeZone', () => ({
  currentOperationalPeriod: jest.fn(() => ({ year: 2026, month: 10 })),
}));

jest.mock('../../config/database', () => ({
  db: {
    query: {
      collections: {
        findFirst: jest.fn(),
      },
      cans: { findFirst: jest.fn() },
      officers: { findFirst: jest.fn() },
      canVisits: { findFirst: jest.fn() },
      canStateHistory: { findFirst: jest.fn() },
    },
    transaction: jest.fn(),
  },
}));

jest.mock('../../config/logger', () => ({ logger: { error: jest.fn() } }));

jest.mock('../collectionSubmission', () => ({
  validateAssignmentForSubmit: jest.fn(),
  submitCollection: jest.fn(),
  // C1-T2: mobileSyncService kini memanggil assertCollectedAtInWindow.
  assertCollectedAtInWindow: jest.fn(),
  assertVisitAssignmentRevision: jest.requireActual('../collectionSubmission').assertVisitAssignmentRevision,
  hashCollectionOperationPayload: jest.requireActual('../collectionSubmission').hashCollectionOperationPayload,
  readCommittedCollection: jest.requireActual('../collectionSubmission').readCommittedCollection,
  CollectionConfirmationError: jest.requireActual('../collectionSubmission').CollectionConfirmationError,
}));

const { assertCollectedAtInWindow } = jest.requireMock('../collectionSubmission') as {
  assertCollectedAtInWindow: jest.Mock;
};

jest.mock('../conditionProposalService', () => ({
  evaluateEmptyStreakForCan: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../auditLogService', () => ({
  insertActivityLog: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../whatsapp', () => ({
  sendWhatsAppNotification: jest.fn(),
}));

describe('mobileSyncService syncCollectionsBatch', () => {
  const officerId = 'officer-123';
  const validItem = {
    offline_id: 'loc-1',
    assignment_id: '00000000-0000-4000-8000-000000000001',
    can_id: '00000000-0000-4000-8000-000000000002',
    nominal: 50000,
    condition: 'AKTIF' as const,
    collected_at: '2026-05-17T10:00:00.000Z',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (db.query.collections.findFirst as jest.Mock).mockReset().mockResolvedValue(null);
    const { resolveDisplayPeriod } = jest.requireMock('../periodState') as {
      resolveDisplayPeriod: jest.Mock;
    };
    resolveDisplayPeriod.mockResolvedValue({ year: 2026, month: 10 });
  });

  it('berhasil memproses item baru yang belum pernah disinkronisasi', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'srv-1' });
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb());
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue({ periodYear: 2026, periodMonth: 5 });
    (submitCollection as jest.Mock).mockResolvedValue({ id: 'srv-1' });

    const result = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(result.total).toBe(1);
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.results[0]).toEqual({
      offline_id: 'loc-1',
      server_id: 'srv-1',
      status: 'COMPLETED',
    });
  });

  it('mengirim WA pemilik saat nominal > 0 dan pemilik punya nomor', async () => {
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb());
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue({ periodYear: 2026, periodMonth: 5 });
    (submitCollection as jest.Mock).mockResolvedValue({ id: 'srv-wa-1' });
    (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'srv-wa-1',
      recipientPhoneSnapshot: '628111111111',
      recipientNameSnapshot: 'Nama Beku',
      can: {
        branchId: '00000000-0000-4000-8000-000000000003',
        ownerWhatsapp: '6281234567890',
        ownerName: 'Bpk Tes',
        branch: { name: 'Ranting Uji' },
      },
      officer: { fullName: 'Petugas Uji' },
    });

    const result = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(result.succeeded).toBe(1);
    expect(sendWhatsAppNotification).toHaveBeenCalledTimes(1);
    // GW-06: snapshot transaksi menang atas profil terkini yang berubah.
    expect(sendWhatsAppNotification).toHaveBeenCalledWith(
      '628111111111',
      'Nama Beku',
      50000,
      'Petugas Uji',
      expect.objectContaining({
        collectionId: 'srv-wa-1',
        branchId: '00000000-0000-4000-8000-000000000003',
      }),
    );
  });

  it('tidak mengirim WA pemilik saat nominal Rp 0 — cukup dicatat sistem', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'srv-wa-2',
      can: { ownerWhatsapp: '6281234567890' },
    });
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb());
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue({ periodYear: 2026, periodMonth: 5 });
    (submitCollection as jest.Mock).mockResolvedValue({ id: 'srv-wa-2' });

    const result = await syncCollectionsBatch([{ ...validItem, nominal: 0 }], officerId, 'user-123');

    expect(result.succeeded).toBe(1);
    expect(sendWhatsAppNotification).not.toHaveBeenCalled();
  });

  it('mengembalikan FAILED yang bisa diulang jika transaksi selesai tanpa koleksi tersimpan', async () => {
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb());
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue({ periodYear: 2026, periodMonth: 5 });
    (submitCollection as jest.Mock)
      .mockResolvedValueOnce({ id: 'srv-rollback' })
      .mockResolvedValueOnce({ id: 'srv-retry' });

    const first = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(first).toMatchObject({
      succeeded: 0,
      failed: 1,
      results: [{
        offline_id: validItem.offline_id,
        status: 'FAILED',
        error_code: 'INTERNAL_ERROR',
        error_type: 'SERVER',
        can_retry: true,
      }],
    });
    expect(first.results[0]).not.toHaveProperty('server_id');
    expect(sendWhatsAppNotification).not.toHaveBeenCalled();

    (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'srv-retry',
      can: { ownerWhatsapp: '6281234567890' },
    });

    const retry = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(retry.results).toEqual([
      { offline_id: validItem.offline_id, server_id: 'srv-retry', status: 'COMPLETED' },
    ]);
    expect(sendWhatsAppNotification).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppNotification).toHaveBeenCalledWith(
      '6281234567890', '', validItem.nominal, 'Petugas Lazisnu', expect.objectContaining({ collectionId: 'srv-retry' }),
    );
  });

  it('tidak menggandakan koleksi saat konfirmasi sempat gagal tetapi commit sudah terjadi', async () => {
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb());
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue({ periodYear: 2026, periodMonth: 5 });
    (submitCollection as jest.Mock).mockResolvedValue({ id: 'srv-committed' });
    (db.query.collections.findFirst as jest.Mock)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('Detail internal query', {
        cause: Object.assign(new Error('Koneksi terputus'), { code: '08006' }),
      }))
      .mockResolvedValueOnce({
        id: 'srv-committed',
        syncStatus: 'COMPLETED',
        officerId,
        assignmentId: validItem.assignment_id,
        canId: validItem.can_id,
        nominal: String(validItem.nominal),
        collectedAt: new Date(validItem.collected_at),
        offlinePayloadHash: hashCollectionOperationPayload({
          assignmentId: validItem.assignment_id,
          canId: validItem.can_id,
          nominal: validItem.nominal,
          collectedAt: validItem.collected_at,
          condition: validItem.condition,
          physicalCondition: 'BAIK',
        }),
      });
    (db.query.cans.findFirst as jest.Mock).mockResolvedValue({ branchId: 'branch-1' });
    (db.query.officers.findFirst as jest.Mock).mockResolvedValue({ branchId: 'branch-1' });
    (db.query.canVisits.findFirst as jest.Mock).mockResolvedValue(null);

    const first = await syncCollectionsBatch([validItem], officerId, 'user-123');
    const retry = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(first.results[0]).toMatchObject({
      status: 'FAILED', error_code: 'INTERNAL_ERROR', error_type: 'SERVER', can_retry: true,
    });
    expect(first.results[0]).not.toHaveProperty('server_id');
    expect(first.results[0].error).not.toContain('Detail internal query');
    expect(logger.error).toHaveBeenCalledWith(
      { collectionId: 'srv-committed', databaseCode: '08006' },
      'Gagal membaca ulang koleksi setelah transaksi',
    );
    expect(retry.results).toEqual([
      { offline_id: validItem.offline_id, server_id: 'srv-committed', status: 'ALREADY_SYNCED' },
    ]);
    expect(submitCollection).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppNotification).not.toHaveBeenCalled();
  });

  it('memakai assignment kunjungan yang sudah dibuat klien (periode aksi), bukan membuat ulang', async () => {
    const clientAssignment = {
      id: 'client-visit-assignment', periodYear: 2026, periodMonth: 10,
      status: 'ACTIVE', requiresVisitRevision: false,
    };
    const tx = {
      query: {
        cans: { findFirst: jest.fn() },
        officers: { findFirst: jest.fn() },
        assignments: { findFirst: jest.fn().mockResolvedValue(clientAssignment) },
      },
      insert: jest.fn(() => ({ values: jest.fn().mockResolvedValue(undefined) })),
      select: jest.fn(() => ({
        from: jest.fn((table: unknown) => ({
          where: jest.fn(() => ({
            for: jest.fn().mockResolvedValue(table === schema.cans
              ? [{ id: validItem.can_id, branchId: 'branch-1', condition: 'AKTIF' }]
              : [clientAssignment]),
          })),
        })),
      })),
    };

    (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'srv-visit-1' });
    (db.query.cans.findFirst as jest.Mock).mockResolvedValue(null);
    (db.query.officers.findFirst as jest.Mock).mockResolvedValue(null);
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb(tx));
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue(clientAssignment);
    (submitCollection as jest.Mock).mockResolvedValue({ id: 'srv-visit-1' });

    const result = await syncCollectionsBatch(
      [{ ...validItem, assignment_id: clientAssignment.id, visit_outcome: 'ISI' }],
      officerId,
      'user-123',
    );

    expect(result.succeeded).toBe(1);
    // Tidak membuat tugas baru — ID kiriman klien dipakai apa adanya.
    const insertedTables = (tx.insert as jest.Mock).mock.calls.map(
      ([table]: [Record<PropertyKey, unknown>]) => table[Symbol.for('drizzle:Name')] as string,
    );
    expect(insertedTables).not.toContain('assignments');
    expect(validateAssignmentForSubmit).toHaveBeenCalledWith(
      tx,
      clientAssignment.id,
      validItem.can_id,
      officerId,
    );
  });

  it('membuat assignment kunjungan on-demand di display_period, bukan bulan sinkronisasi', async () => {
    const createdAssignment = { id: 'created-visit-assignment', periodYear: 2026, periodMonth: 10 };
    const returning = jest.fn().mockResolvedValue([createdAssignment]);
    const onConflictDoNothing = jest.fn(() => ({ returning }));
    const values = jest.fn(() => ({ onConflictDoNothing }));
    const taskLimit = jest.fn().mockResolvedValue([{ id: 'task-1' }]);
    const can = { id: validItem.can_id, branchId: 'branch-1', condition: 'NON_AKTIF' };
    const tx = {
      query: {
        cans: {
          findFirst: jest.fn().mockResolvedValue(can),
        },
        officers: {
          findFirst: jest.fn().mockResolvedValue({ branchId: 'branch-1' }),
        },
        assignments: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      },
      insert: jest.fn(() => ({ values })),
      select: jest.fn(() => ({
        from: jest.fn((table: unknown) => ({
          where: jest.fn(() => table === schema.cans
            ? { for: jest.fn().mockResolvedValue([can]) }
            : { limit: taskLimit }),
        })),
      })),
    };

    (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'srv-visit-2' });
    (db.query.cans.findFirst as jest.Mock).mockResolvedValue(null);
    (db.query.officers.findFirst as jest.Mock).mockResolvedValue(null);
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb(tx));
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue(createdAssignment);
    (submitCollection as jest.Mock).mockResolvedValue({ id: 'srv-visit-2' });

    const result = await syncCollectionsBatch(
      [{ ...validItem, assignment_id: '00000000-0000-4000-8000-000000000009', visit_outcome: 'ISI' }],
      officerId,
      'user-123',
    );

    expect(result.succeeded).toBe(1);
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({ periodYear: 2026, periodMonth: 10 }),
    );
    expect(validateAssignmentForSubmit).toHaveBeenCalledWith(
      tx,
      createdAssignment.id,
      validItem.can_id,
      officerId,
    );
    expect(submitCollection).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        assignmentId: createdAssignment.id,
        visitOutcome: 'ISI',
      }),
    );
  });

  it('mengembalikan ALREADY_SYNCED hanya bila ID dan seluruh payload cocok', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValue({
      id: 'srv-1',
      syncStatus: 'COMPLETED',
      officerId,
      assignmentId: validItem.assignment_id,
      canId: validItem.can_id,
      nominal: '50000',
      offlinePayloadHash: hashCollectionOperationPayload({
        assignmentId: validItem.assignment_id,
        canId: validItem.can_id,
        nominal: validItem.nominal,
        collectedAt: validItem.collected_at,
        condition: validItem.condition,
        physicalCondition: 'BAIK',
      }),
      collectedAt: new Date(validItem.collected_at),
    });
    (db.query.cans.findFirst as jest.Mock).mockResolvedValue({branchId: 'branch-1'});
    (db.query.officers.findFirst as jest.Mock).mockResolvedValue({branchId: 'branch-1'});
    (db.query.canVisits.findFirst as jest.Mock).mockResolvedValue(undefined);
    (db.query.canStateHistory.findFirst as jest.Mock).mockResolvedValue({physicalCondition: 'BAIK'});

    const result = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(result.total).toBe(1);
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.results[0]).toEqual({
      offline_id: 'loc-1',
      server_id: 'srv-1',
      status: 'ALREADY_SYNCED',
    });
  });

  it.each(['KOSONG', 'ISI'] as const)(
    'mengakui replay %s setelah server memakai ID tugas pengganti, bukan setelah input diubah',
    async (outcome) => {
      const item = {
        ...validItem,
        nominal: outcome === 'KOSONG' ? 0 : validItem.nominal,
        result_outcome: outcome === 'KOSONG' ? 'KOSONG' as const : undefined,
        visit_outcome: outcome === 'ISI' ? 'ISI' as const : undefined,
      };
      const resolvedId = '00000000-0000-4000-8000-000000000009';
      const winner = {
        id: 'srv-fallback',
        syncStatus: 'COMPLETED',
        officerId,
        assignmentId: resolvedId,
        canId: item.can_id,
        nominal: BigInt(item.nominal),
        collectedAt: new Date(item.collected_at),
        offlinePayloadHash: hashCollectionOperationPayload({
          assignmentId: item.assignment_id,
          canId: item.can_id,
          nominal: item.nominal,
          collectedAt: item.collected_at,
          condition: item.condition,
          physicalCondition: 'BAIK',
          resultOutcome: item.result_outcome,
          visitOutcome: item.visit_outcome,
        }),
      };
      (db.query.cans.findFirst as jest.Mock).mockResolvedValue({branchId: 'branch-1'});
      (db.query.officers.findFirst as jest.Mock).mockResolvedValue({branchId: 'branch-1'});
      (db.query.canVisits.findFirst as jest.Mock).mockResolvedValue(outcome === 'ISI' ? {
        canId: item.can_id,
        officerId,
        assignmentId: resolvedId,
        outcome: 'ISI',
        visitedAt: new Date(item.collected_at),
      } : null);
      (db.query.collections.findFirst as jest.Mock).mockResolvedValue(winner);

      const retry = await syncCollectionsBatch([item], officerId, 'user-123');
      expect(retry.results).toEqual([{ offline_id: item.offline_id, server_id: winner.id, status: 'ALREADY_SYNCED' }]);
      expect(db.transaction).not.toHaveBeenCalled();

      const changed = await syncCollectionsBatch([{ ...item, assignment_id: resolvedId }], officerId, 'user-123');
      expect(changed.results[0]).toMatchObject({ status: 'FAILED', error_code: 'OPERATION_ID_CONFLICT', can_retry: false });
      expect(db.transaction).not.toHaveBeenCalled();

      // Dua request lolos pre-check paralel: ACK hanya setelah pemenang commit terlihat.
      (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null);
      (db.transaction as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }));
      const raced = await syncCollectionsBatch([item], officerId, 'user-123');
      expect(raced.results).toEqual(retry.results);
      expect(submitCollection).not.toHaveBeenCalled();
      expect(sendWhatsAppNotification).not.toHaveBeenCalled();
    },
  );

  it('menolak pemakaian ulang offline_id dengan payload berbeda untuk diperiksa', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValue({
      id: 'srv-1',
      syncStatus: 'COMPLETED',
      officerId,
      assignmentId: validItem.assignment_id,
      canId: validItem.can_id,
      nominal: '50000',
      offlinePayloadHash: hashCollectionOperationPayload({
        assignmentId: validItem.assignment_id,
        canId: validItem.can_id,
        nominal: validItem.nominal,
        collectedAt: validItem.collected_at,
        condition: validItem.condition,
        physicalCondition: 'BAIK',
      }),
      collectedAt: new Date(validItem.collected_at),
    });
    (db.query.cans.findFirst as jest.Mock).mockResolvedValue({branchId: 'branch-1'});
    (db.query.officers.findFirst as jest.Mock).mockResolvedValue({branchId: 'branch-1'});
    (db.query.canVisits.findFirst as jest.Mock).mockResolvedValue(null);
    (db.query.canStateHistory.findFirst as jest.Mock).mockResolvedValue({physicalCondition: 'BAIK'});

    const result = await syncCollectionsBatch([{...validItem, nominal: 60000}], officerId, 'user-123');
    expect(result.succeeded).toBe(0);
    expect(result.results[0]).toMatchObject({
      status: 'FAILED',
      error_code: 'OPERATION_ID_CONFLICT',
      can_retry: false,
    });
  });

  it('mengklasifikasikan validation error (isRetryable = false) sebagai FAILED + can_retry = false', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValue(null);
    (db.transaction as jest.Mock).mockImplementation(async (cb) => {
      throw new AppError('QR_INVALID', 'Kaleng tidak valid', 400, false);
    });

    const result = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(result.total).toBe(1);
    expect(result.succeeded).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.results[0]).toEqual({
      offline_id: 'loc-1',
      status: 'FAILED',
      error: 'Kaleng tidak valid',
      error_code: 'QR_INVALID',
      error_type: 'VALIDATION',
      can_retry: false,
    });
  });

  it('mengklasifikasikan server error (isRetryable = true) sebagai FAILED + can_retry = true', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValue(null);
    (db.transaction as jest.Mock).mockImplementation(async (cb) => {
      throw new AppError('INTERNAL_ERROR', 'Koneksi database terputus', 500, true);
    });

    const result = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(result.total).toBe(1);
    expect(result.succeeded).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.results[0]).toEqual({
      offline_id: 'loc-1',
      status: 'FAILED',
      error: 'Koneksi database terputus',
      error_code: 'INTERNAL_ERROR',
      error_type: 'SERVER',
      can_retry: true,
    });
  });

  it('C1-T2 (revisi): collected_at di luar jendela TIDAK menggagalkan sync', async () => {
    // Jendela periode kini penanda, bukan gerbang: data terlambat tetap masuk
    // dan diatribusikan ke periode assignment.
    const real = jest.requireActual('../collectionSubmission') as typeof import('../collectionSubmission');
    assertCollectedAtInWindow.mockImplementationOnce(real.assertCollectedAtInWindow);
    (validateAssignmentForSubmit as jest.Mock).mockResolvedValue({ periodYear: 2026, periodMonth: 5 });
    (submitCollection as jest.Mock).mockResolvedValue({ id: 'srv-late' });
    (db.query.collections.findFirst as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'srv-late' });
    (db.transaction as jest.Mock).mockImplementation(async (cb) => cb());

    const result = await syncCollectionsBatch(
      [{ ...validItem, collected_at: '2026-08-20T12:00:00.000Z' }],
      officerId,
      'user-123',
    );

    expect(result.total).toBe(1);
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(0);
    expect(submitCollection).toHaveBeenCalled();
  });

  it('mengklasifikasikan error tidak dikenal (non-AppError) sebagai SERVER error + can_retry = true', async () => {
    (db.query.collections.findFirst as jest.Mock).mockResolvedValue(null);
    (db.transaction as jest.Mock).mockImplementation(async (cb) => {
      throw new Error('Database down connection error');
    });

    const result = await syncCollectionsBatch([validItem], officerId, 'user-123');

    expect(result.total).toBe(1);
    expect(result.succeeded).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.results[0]).toEqual({
      offline_id: 'loc-1',
      status: 'FAILED',
      error: 'Database down connection error',
      error_code: 'UNKNOWN',
      error_type: 'SERVER',
      can_retry: true,
    });
  });
});
