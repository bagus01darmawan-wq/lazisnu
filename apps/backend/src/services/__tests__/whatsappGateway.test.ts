describe('identitas notifikasi gateway', () => {
  let savedNotification: Record<string, unknown> | undefined;
  let mockDb: {
    insert: jest.Mock;
    query: { notifications: { findFirst: jest.Mock } };
  };
  let gateway: typeof import('../whatsapp');

  beforeEach(() => {
    jest.resetModules();
    savedNotification = undefined;

    const values = jest.fn((candidate: Record<string, unknown>) => ({
      onConflictDoNothing: jest.fn(async () => {
        savedNotification ??= candidate;
      }),
    }));
    mockDb = {
      insert: jest.fn(() => ({ values })),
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

  it('menolak notifikasi tanpa ranting sebelum menulis ke database', async () => {
    await expect(
      gateway.prepareGatewayNotification('collection-job-1', Date.now(), {
        ...data,
        branchId: undefined,
      }),
    ).rejects.toThrow('Gateway notification branch missing');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});
