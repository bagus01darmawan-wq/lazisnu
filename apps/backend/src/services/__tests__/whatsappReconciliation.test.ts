import { sql } from 'drizzle-orm';

const NOW = new Date('2026-12-07T12:00:00.000Z');

function candidateRow(overrides: Record<string, unknown> = {}) {
  return {
    collectionId: '11111111-1111-4111-8111-111111111111',
    collectedAt: new Date('2026-12-07T06:00:00.000Z'),
    correctedAt: null,
    submittedAt: new Date('2026-12-07T06:00:00.000Z'),
    recipientPhoneSnapshot: '081234567890',
    recipientNameSnapshot: 'Pemilik Uji',
    nominal: 50000n,
    ownerWhatsapp: '081234567890',
    ownerName: 'Pemilik Uji',
    branchId: '22222222-2222-4222-8222-222222222222',
    branchName: 'Ranting Uji',
    officerName: 'Petugas Uji',
    submitSequence: 1,
    ...overrides,
  };
}

describe('rekonsiliasi WA hilang (GW-04)', () => {
  let candidateRows: ReturnType<typeof candidateRow>[];
  let deferredRows: Array<{ id: string }>;
  let mockDb: {
    select: jest.Mock;
    query: { collections: { findMany: jest.Mock } };
  };
  let service: typeof import('../whatsappReconciliation');

  beforeEach(() => {
    jest.resetModules();
    candidateRows = [candidateRow()];
    deferredRows = [];

    const builder: Record<string, jest.Mock> = {};
    for (const method of ['from', 'innerJoin', 'leftJoin', 'where', 'orderBy']) {
      builder[method] = jest.fn(() => builder);
    }
    builder.limit = jest.fn(async () => candidateRows);

    mockDb = {
      select: jest.fn(() => builder),
      query: {
        collections: {
          findMany: jest.fn(async () => deferredRows),
        },
      },
    };

    jest.doMock('../../config/database', () => ({ db: mockDb }));
    jest.doMock('../../config/logger', () => ({
      logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
    }));
    jest.doMock('../whatsapp', () => ({ sendWhatsAppNotification: jest.fn() }));
    jest.doMock('../collectionSubmission', () => ({
      getLatestCollectionCondition: jest.fn(() => sql`true`),
    }));

    service = require('../whatsappReconciliation') as typeof import('../whatsappReconciliation');
  });

  afterEach(() => {
    jest.dontMock('../../config/database');
    jest.dontMock('../../config/logger');
    jest.dontMock('../whatsapp');
    jest.dontMock('../collectionSubmission');
  });

  it('mengirim kandidat normal yang belum memiliki tugas', async () => {
    deferredRows = [{ id: 'deferred-1' }, { id: 'deferred-2' }];
    const sender = jest.fn(async () => ({ id: 'job-1' })) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      sendNotification: sender,
    });

    expect(result).toEqual({
      candidates: 1,
      enqueued: 1,
      failed: 0,
      skippedInvalidPhone: 0,
      deferredCorrections: 0,
      dryRun: false,
    });
    expect(sender).toHaveBeenCalledWith(
      '081234567890',
      'Pemilik Uji',
      50000n,
      'Petugas Uji',
      expect.objectContaining({
        collectionId: '11111111-1111-4111-8111-111111111111',
        collectedAt: '2026-12-07T06:00:00.000Z',
        branchId: '22222222-2222-4222-8222-222222222222',
        branchName: 'Ranting Uji',
      }),
    );
  });

  it('dry_run tidak membuat tugas apa pun', async () => {
    const sender = jest.fn(async () => ({ id: 'job-1' })) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      dryRun: true,
      sendNotification: sender,
    });

    expect(result.candidates).toBe(1);
    expect(result.enqueued).toBe(0);
    expect(result.dryRun).toBe(true);
    expect(sender).not.toHaveBeenCalled();
  });

  it('nomor tidak valid dilewati dan dihitung, petugas lain tetap diproses', async () => {
    candidateRows = [
      candidateRow({ ownerWhatsapp: '123', recipientPhoneSnapshot: '123' }),
      candidateRow({
        collectionId: '33333333-3333-4333-8333-333333333333',
        ownerWhatsapp: '+62 812-3456-7890',
        recipientPhoneSnapshot: '+62 812-3456-7890',
      }),
    ];
    const sender = jest.fn(async () => ({ id: 'job-1' })) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      sendNotification: sender,
    });

    expect(result.skippedInvalidPhone).toBe(1);
    expect(result.candidates).toBe(1);
    expect(result.enqueued).toBe(1);
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it('kegagalan satu kandidat tidak menghentikan kandidat berikutnya', async () => {
    candidateRows = [
      candidateRow({ collectionId: '11111111-1111-4111-8111-111111111111' }),
      candidateRow({ collectionId: '33333333-3333-4333-8333-333333333333' }),
    ];
    const sender = jest.fn()
      .mockRejectedValueOnce(new Error('Redis tidak tersedia'))
      .mockResolvedValueOnce({ id: 'job-2' }) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      sendNotification: sender,
    });

    expect(result.candidates).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.enqueued).toBe(1);
  });

  it('GW-05: kandidat koreksi dikirim sebagai resubmit dengan correctedAt tersimpan', async () => {
    candidateRows = [candidateRow({
      collectionId: '44444444-4444-4444-8444-444444444444',
      submitSequence: 2,
      correctedAt: new Date('2026-12-07T10:00:00.000Z'),
      submittedAt: new Date('2026-12-07T11:00:00.000Z'),
    })];
    const sender = jest.fn(async () => ({ id: 'job-correction' })) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      sendNotification: sender,
    });

    expect(result.enqueued).toBe(1);
    expect(sender).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        collectionId: '44444444-4444-4444-8444-444444444444',
        isResubmit: true,
        correctedAt: '2026-12-07T10:00:00.000Z',
      }),
    );
  });

  it('GW-06: snapshot kosong tetap dilewati walau profil terkini sudah diperbaiki', async () => {
    candidateRows = [candidateRow({
      recipientPhoneSnapshot: '',
      recipientNameSnapshot: 'Pemilik Uji',
      ownerWhatsapp: '081234567890',
    })];
    const sender = jest.fn(async () => ({ id: 'job-1' })) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      sendNotification: sender,
    });

    expect(result.skippedInvalidPhone).toBe(1);
    expect(result.candidates).toBe(0);
    expect(sender).not.toHaveBeenCalled();
  });

  it('GW-06: pemulihan memakai nomor dan nama snapshot, bukan profil terkini', async () => {
    candidateRows = [candidateRow({
      recipientPhoneSnapshot: '081111111111',
      recipientNameSnapshot: 'Nama Beku',
      ownerWhatsapp: '089999999999',
      ownerName: 'Nama Terkini',
    })];
    const sender = jest.fn(async () => ({ id: 'job-1' })) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      sendNotification: sender,
    });

    expect(result.enqueued).toBe(1);
    expect(sender).toHaveBeenCalledWith(
      '081111111111',
      'Nama Beku',
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it('GW-06: baris lama tanpa snapshot memakai profil terkini sebagai fallback', async () => {
    candidateRows = [candidateRow({
      recipientPhoneSnapshot: null,
      recipientNameSnapshot: null,
    })];
    const sender = jest.fn(async () => ({ id: 'job-1' })) as any;

    const result = await service.reconcileMissingWhatsappNotifications({
      now: NOW,
      sendNotification: sender,
    });

    expect(result.enqueued).toBe(1);
    expect(sender).toHaveBeenCalledWith(
      '081234567890',
      'Pemilik Uji',
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it('isEligibleCandidate: deadline koreksi dari correctedAt, deadline lewat dan nominal nol ditolak', () => {
    expect(service.isEligibleCandidate(candidateRow() as any, NOW)).toBe(true);
    expect(service.isEligibleCandidate(candidateRow({
      submitSequence: 2,
      correctedAt: new Date('2026-12-07T10:00:00.000Z'),
    }) as any, NOW)).toBe(true);
    expect(service.isEligibleCandidate(candidateRow({
      submitSequence: 2,
      correctedAt: new Date('2026-12-06T10:00:00.000Z'),
      submittedAt: new Date('2026-12-06T10:00:00.000Z'),
    }) as any, NOW)).toBe(false);
    expect(service.isEligibleCandidate(candidateRow({ nominal: 0n }) as any, NOW)).toBe(false);
    expect(service.isEligibleCandidate(
      candidateRow({ collectedAt: new Date('2026-12-06T11:00:00.000Z') }) as any,
      NOW,
    )).toBe(false);
  });

  it('isValidReconcilerPhone menerima format lokal dan internasional yang masuk akal', () => {
    expect(service.isValidReconcilerPhone('081234567890')).toBe(true);
    expect(service.isValidReconcilerPhone('+62 812-3456-7890')).toBe(true);
    expect(service.isValidReconcilerPhone('6281234567890')).toBe(true);
    expect(service.isValidReconcilerPhone('')).toBe(false);
    expect(service.isValidReconcilerPhone(null)).toBe(false);
    expect(service.isValidReconcilerPhone('123')).toBe(false);
  });
});
