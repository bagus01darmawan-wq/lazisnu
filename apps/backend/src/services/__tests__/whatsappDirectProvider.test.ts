describe('jalur provider langsung WhatsApp (GW-11)', () => {
  let insertedRecords: Array<Record<string, unknown>>;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.resetModules();
    insertedRecords = [];
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-10T12:00:00.000Z'));
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ messages: [{ id: 'wa-uji-1' }] }),
    })) as any;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.dontMock('../../config/database');
    jest.dontMock('../../config/env');
    jest.dontMock('../../config/logger');
    jest.dontMock('../queues');
    global.fetch = originalFetch;
  });

  async function loadSync(envConfig: Record<string, unknown>) {
    jest.doMock('../../config/database', () => ({
      db: {
        insert: jest.fn(() => ({
          values: jest.fn(async (candidate: Record<string, unknown>) => {
            insertedRecords.push(candidate);
          }),
        })),
      },
    }));
    jest.doMock('../../config/env', () => ({ config: envConfig }));
    jest.doMock('../../config/logger', () => ({
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
    }));
    jest.doMock('../queues', () => ({
      addWhatsAppJob: jest.fn(),
      whatsappQueue: { getJob: jest.fn() },
    }));
    return (require('../whatsapp') as typeof import('../whatsapp')).sendWhatsAppNotificationSync;
  }

  const configured = {
    NODE_ENV: 'test',
    WA_PROVIDER: 'meta',
    WA_BUSINESS_API_URL: 'https://graph.example.test',
    WA_PHONE_NUMBER_ID: 'phone-uji',
    WA_ACCESS_TOKEN: 'token-uji',
  };

  it('pesan normal yang melewati deadline tidak dikirim ke provider', async () => {
    const send = await loadSync(configured);
    const result = await send('081234567890', 'Pemilik Uji', 50000n, 'Petugas Uji', {
      collectedAt: '2026-12-08T12:00:00.000Z',
    });
    expect(result.status).toBe('FAILED');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(insertedRecords[0]).toMatchObject({
      status: 'FAILED',
      errorMessage: 'Pesan kedaluwarsa sebelum pengiriman provider langsung',
    });
  });

  it('koreksi memakai correctedAt untuk deadline-nya sendiri', async () => {
    const send = await loadSync(configured);
    const sent = await send('081234567890', 'Pemilik Uji', 60000n, 'Petugas Uji', {
      collectedAt: '2026-12-08T12:00:00.000Z',
      correctedAt: '2026-12-10T11:00:00.000Z',
      isResubmit: true,
    });
    expect(sent.status).toBe('SENT');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    (global.fetch as jest.Mock).mockClear();
    const expired = await send('081234567890', 'Pemilik Uji', 60000n, 'Petugas Uji', {
      collectedAt: '2026-12-10T11:00:00.000Z',
      correctedAt: '2026-12-08T12:00:00.000Z',
      isResubmit: true,
    });
    expect(expired.status).toBe('FAILED');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('provider belum dikonfigurasi di luar development dicatat FAILED, bukan SENT', async () => {
    const send = await loadSync({ NODE_ENV: 'test', WA_PROVIDER: 'meta' });
    const result = await send('081234567890', 'Pemilik Uji', 50000n, 'Petugas Uji', {
      collectedAt: '2026-12-10T11:00:00.000Z',
    });
    expect(result.status).toBe('FAILED');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(insertedRecords[0]).toMatchObject({
      status: 'FAILED',
      errorMessage: 'Provider WhatsApp belum dikonfigurasi',
    });
  });

  it('dry-run development tetap ditandai SENT hanya di development', async () => {
    const send = await loadSync({ NODE_ENV: 'development', WA_PROVIDER: 'meta' });
    const result = await send('081234567890', 'Pemilik Uji', 50000n, 'Petugas Uji', {
      collectedAt: '2026-12-10T11:00:00.000Z',
    });
    expect(result.status).toBe('SENT');
    expect(result.message_id).toMatch(/^dev-/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
