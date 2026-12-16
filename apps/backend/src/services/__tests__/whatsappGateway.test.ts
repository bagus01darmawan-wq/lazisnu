describe('identitas notifikasi gateway', () => {
  let savedNotification: Record<string, unknown> | undefined;
  let savedUpdate: Record<string, unknown> | undefined;
  let mockDb: {
    insert: jest.Mock;
    update: jest.Mock;
    query: { notifications: { findFirst: jest.Mock } };
  };
  let gateway: typeof import('../whatsapp');

  beforeEach(() => {
    jest.resetModules();
    savedNotification = undefined;
    savedUpdate = undefined;

    const values = jest.fn((candidate: Record<string, unknown>) => ({
      onConflictDoNothing: jest.fn(async () => {
        savedNotification ??= candidate;
      }),
    }));
    mockDb = {
      insert: jest.fn(() => ({ values })),
      update: jest.fn(() => ({
        set: jest.fn((candidate: Record<string, unknown>) => {
          savedUpdate = candidate;
          return { where: jest.fn(async () => []) };
        }),
      })),
      query: {
        notifications: {
          findFirst: jest.fn(async () => savedNotification),
        },
      },
    };

    jest.doMock('../../config/database', () => ({ db: mockDb }));
    jest.doMock('../../config/env', () => ({
      config: { WA_PROVIDER: 'meta' },
    }));
    jest.doMock('../../config/logger', () => ({
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
    }));
    jest.doMock('../queues', () => ({
      addWhatsAppJob: jest.fn(),
      whatsappQueue: { getJob: jest.fn() },
    }));

    gateway = require('../whatsapp') as typeof import('../whatsapp');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.dontMock('../../config/database');
    jest.dontMock('../../config/env');
    jest.dontMock('../../config/logger');
    jest.dontMock('../queues');
  });

  const data = {
    phone: '081234567890',
    ownerName: 'Pemilik Uji',
    nominal: 50000,
    officerName: 'Petugas Uji',
    branchId: '00000000-0000-4000-8000-000000000003',
    collectionId: '00000000-0000-4000-8000-000000000004',
    collectedAt: '2026-12-04T08:00:00.000Z',
    branchName: 'Ranting Uji',
  };

  it('menghasilkan payload retry yang stabil dan menyimpan hash idempotensi', async () => {
    const timestamp = Date.parse('2026-12-04T08:00:00.000Z');
    const first = await gateway.prepareGatewayNotification('collection-job-1', timestamp, data);
    const retry = await gateway.prepareGatewayNotification('collection-job-1', timestamp, data);

    expect(first).toEqual(retry);
    expect(first).toMatchObject({
      request_id: gateway.gatewayRequestId('collection-job-1'),
      phone: '6281234567890',
      kind: 'text',
      expires_at: timestamp + 86_400_000,
    });
    expect(savedNotification?.gatewayPayloadHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mockDb.insert).toHaveBeenCalledTimes(2);
  });

  it('menolak ID job yang dipakai ulang dengan isi berbeda', async () => {
    const timestamp = Date.parse('2026-12-04T08:00:00.000Z');
    await gateway.prepareGatewayNotification('collection-job-1', timestamp, data);

    await expect(
      gateway.prepareGatewayNotification('collection-job-1', timestamp, {
        ...data,
        ownerName: 'Pemilik Berbeda',
      }),
    ).rejects.toThrow('Gateway request identity conflicts with existing notification');
  });

  it('template ucapan memuat petunjuk BERHENTI (GW-09)', () => {
    const text = gateway.buildCollectionMessage('Pemilik Uji', 50000, 'Petugas Uji', '2026-12-04T08:00:00.000Z', false, 'Ranting Uji');
    expect(text).toContain('Untuk berhenti menerima pesan dari ranting ini, balas BERHENTI.');
  });

  it('menolak notifikasi tanpa ranting sebelum menulis ke database', async () => {
    await expect(
      gateway.prepareGatewayNotification('collection-job-1', Date.now(), {
        ...data,
        branchId: undefined,
      }),
    ).rejects.toThrow('Gateway notification branch missing');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('GW-03: deadline pesan normal dihitung dari collectedAt, bukan waktu sinkronisasi job', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T21:00:00.000Z'));
    const jobTimestamp = Date.parse('2026-12-04T20:00:00.000Z');

    const payload = await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, data);

    expect(payload.expires_at).toBe(Date.parse('2026-12-05T08:00:00.000Z'));
    expect(savedNotification?.status).toBe('PENDING');
    expect(savedNotification?.gatewayDeliveryStatus).toBe('waiting');
    nowSpy.mockRestore();
  });

  it('GW-03: penjemputan offline yang sudah lewat 24 jam ditandai expired dan payload retry tetap stabil', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-05T20:00:00.000Z'));
    const jobTimestamp = Date.parse('2026-12-05T20:00:00.000Z');

    const first = await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, data);
    const retry = await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, data);

    expect(first).toEqual(retry);
    expect(first.expires_at).toBe(Date.parse('2026-12-05T08:00:00.000Z'));
    expect(savedNotification?.status).toBe('FAILED');
    expect(savedNotification?.gatewayDeliveryStatus).toBe('expired');
    expect(savedNotification?.gatewayTerminalStatus).toBe('expired');
    nowSpy.mockRestore();
  });

  it('GW-03: baris waiting berpindah ke expired bila persiapan ulang melewati deadline', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T21:00:00.000Z'));
    const jobTimestamp = Date.parse('2026-12-04T20:00:00.000Z');
    await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, data);
    expect(savedNotification?.gatewayDeliveryStatus).toBe('waiting');

    nowSpy.mockReturnValue(Date.parse('2026-12-05T09:00:00.000Z'));
    await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, data);

    expect(savedUpdate).toMatchObject({
      status: 'FAILED',
      gatewayDeliveryStatus: 'expired',
      gatewayTerminalStatus: 'expired',
      gatewayCheckedAt: new Date('2026-12-05T09:00:00.000Z'),
    });
    nowSpy.mockRestore();
  });

  it('GW-03: deadline resubmit dihitung dari waktu koreksi (timestamp job), bukan collectedAt lama', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T09:00:00.000Z'));
    const correctionTimestamp = Date.parse('2026-12-04T08:00:00.000Z');

    const payload = await gateway.prepareGatewayNotification('collection-job-1', correctionTimestamp, {
      ...data,
      collectedAt: '2026-12-01T08:00:00.000Z',
      isResubmit: true,
    });

    expect(payload.expires_at).toBe(Date.parse('2026-12-05T08:00:00.000Z'));
    expect(savedNotification?.status).toBe('PENDING');
    expect(savedNotification?.gatewayDeliveryStatus).toBe('waiting');
    nowSpy.mockRestore();
  });

  it('GW-05: deadline resubmit memakai correctedAt, bukan timestamp job/sinkron', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T09:00:00.000Z'));
    const jobTimestamp = Date.parse('2026-12-04T08:00:00.000Z');

    const payload = await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, {
      ...data,
      collectedAt: '2026-12-01T08:00:00.000Z',
      correctedAt: '2026-12-04T07:00:00.000Z',
      isResubmit: true,
    });

    expect(payload.expires_at).toBe(Date.parse('2026-12-05T07:00:00.000Z'));
    expect(savedNotification?.status).toBe('PENDING');
    nowSpy.mockRestore();
  });

  it('GW-05: resubmit tanpa correctedAt memakai timestamp job sebagai fallback', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T09:00:00.000Z'));
    const jobTimestamp = Date.parse('2026-12-04T08:00:00.000Z');

    const payload = await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, {
      ...data,
      collectedAt: '2026-12-01T08:00:00.000Z',
      isResubmit: true,
    });

    expect(payload.expires_at).toBe(jobTimestamp + 86_400_000);
    nowSpy.mockRestore();
  });

  it('GW-03: tanpa collectedAt, deadline memakai timestamp job sebagai fallback', async () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-04T09:00:00.000Z'));
    const jobTimestamp = Date.parse('2026-12-04T08:00:00.000Z');

    const payload = await gateway.prepareGatewayNotification('collection-job-1', jobTimestamp, {
      ...data,
      collectedAt: undefined,
    });

    expect(payload.expires_at).toBe(jobTimestamp + 86_400_000);
    expect(savedNotification?.status).toBe('PENDING');
    nowSpy.mockRestore();
  });
});
