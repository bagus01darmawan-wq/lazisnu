jest.mock('../../config/env', () => ({
  config: { WA_GATEWAY_QUEUE_URL: 'https://gw.test', WA_GATEWAY_QUEUE_TOKEN: 'test-token' },
}));
import { cancelGatewayBranchJob, deliveryStatus, deliveryFromMergedAttempts, fetchGatewayBranchJobs, fetchGatewayRecipientStops, gatewayJobSnapshot, mergeDeliveryStatus, mergeGatewayAttempts, MAX_GATEWAY_BRANCH_JOBS } from '../gatewayDeliveryStatus';

test('only a WhatsApp receipt establishes delivery or reading', () => {
  expect(deliveryStatus({ id: 'a', status: 'submitted' })).toBe('submitted');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'server' })).toBe('server');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'rejected' })).toBe('rejected');
  expect(deliveryStatus({ id: 'a', status: 'waiting_retry', receipt: 'rejected' })).toBe('unknown');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'delivered' })).toBe('delivered');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'read' })).toBe('read');
  expect(deliveryStatus({ id: 'a', status: 'unknown' })).toBe('unknown');
  expect(deliveryStatus({ id: 'a', status: 'waiting_event' })).toBe('waiting');
  expect(deliveryStatus({ id: 'a', status: 'waiting_event', unknown: true })).toBe('unknown');
});

test('late receipt is stronger evidence than expiry or cancellation', () => {
  expect(deliveryStatus({ id: 'a', status: 'expired', receipt: 'delivered' })).toBe('delivered');
  expect(deliveryStatus({ id: 'a', status: 'cancelled', receipt: 'read' })).toBe('read');
  expect(deliveryStatus({ id: 'a', status: 'expired' })).toBe('expired');
});

test('hasil terlambat mempertahankan kedaluwarsa dan riwayat tidak pasti', () => {
  const attempt = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', started: 1, result: 'unknown' as const, late: 'submitted' as const };
  expect(gatewayJobSnapshot({
    id: 'a',
    status: 'expired',
    receipt: 'delivered',
    unknown: true,
    attempts: [attempt],
  })).toEqual({ status: 'delivered', terminalStatus: 'expired', hadUnknown: true, lateSubmitted: true, attempts: [attempt] });
  expect(gatewayJobSnapshot({
    id: 'a',
    status: 'cancelled',
    attempts: [attempt],
  })).toEqual({ status: 'submitted', terminalStatus: 'cancelled', hadUnknown: true, lateSubmitted: true, attempts: [attempt] });
});

test('gabungan riwayat tidak menurunkan bukti ketika respons lama datang belakangan', () => {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const saved = [{ id, started: 10, result: 'unknown' as const, late: 'submitted' as const, receipt: 'delivered' as const, receipt_at: 30 }];
  const old = [{ id, started: 10, result: 'running' as const, receipt: 'server' as const, receipt_at: 20 }];
  expect(mergeGatewayAttempts(saved, old)).toEqual(saved);
});

test('hasil percobaan yang selesai sesudah pembatalan tetap terlihat sebagai hasil kirim', () => {
  const attempt = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', started: 1, result: 'submitted' as const };
  expect(gatewayJobSnapshot({ id: 'a', status: 'cancelled', attempts: [attempt] })).toMatchObject({
    status: 'submitted', terminalStatus: 'cancelled', lateSubmitted: true,
  });
});

test('penerimaan server pada percobaan lain tidak dihapus oleh penolakan', () => {
  const attempts = [
    { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', started: 1, result: 'submitted' as const, receipt: 'rejected' as const },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', started: 2, result: 'submitted' as const, receipt: 'server' as const },
  ];
  expect(deliveryFromMergedAttempts('rejected', 'server', attempts)).toBe('server');
  expect(deliveryFromMergedAttempts('read', 'server', attempts)).toBe('read');
  expect(deliveryFromMergedAttempts('rejected', 'server', attempts.slice(0, 1))).toBe('rejected');
  expect(mergeDeliveryStatus('expired', 'waiting')).toBe('expired');
});

test('bukti tersimpan tidak diturunkan bila penyimpanan baru gagal', () => {
  expect(mergeDeliveryStatus('read', 'waiting')).toBe('read');
  expect(mergeDeliveryStatus('delivered', 'expired')).toBe('delivered');
  expect(mergeDeliveryStatus('submitted', 'unknown')).toBe('submitted');
  expect(mergeDeliveryStatus('waiting', 'expired')).toBe('expired');
});

describe('cancelGatewayBranchJob (GW-05)', () => {
  const branchId = '22222222-2222-4222-8222-222222222222';
  const jobId = '33333333-3333-4333-8333-333333333333';
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('melaporkan true hanya bila gateway membatalkan job', async () => {
    global.fetch = jest.fn(async () => ({
      status: 200,
      ok: true,
      json: async () => ({ id: jobId, status: 'cancelled' }),
    })) as any;

    await expect(cancelGatewayBranchJob(branchId, jobId)).resolves.toBe(true);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(String(url)).toContain(`/v1/branches/${branchId}/jobs/${jobId}/cancel`);
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
  });

  it('job terminal (submitted) tidak diklaim batal', async () => {
    global.fetch = jest.fn(async () => ({
      status: 200,
      ok: true,
      json: async () => ({ id: jobId, status: 'submitted' }),
    })) as any;

    await expect(cancelGatewayBranchJob(branchId, jobId)).resolves.toBe(false);
  });

  it('job yang tidak pernah dibuat (404) adalah false, bukan error', async () => {
    global.fetch = jest.fn(async () => ({ status: 404, ok: false, json: async () => ({}) })) as any;

    await expect(cancelGatewayBranchJob(branchId, jobId)).resolves.toBe(false);
  });

  it('branch tidak valid ditolak sebelum memanggil gateway', async () => {
    global.fetch = jest.fn(async () => ({ status: 200, ok: true, json: async () => ({}) })) as any;

    await expect(cancelGatewayBranchJob('bukan-uuid', jobId)).rejects.toThrow('Invalid branch');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('fetchGatewayBranchJobs (GW-08/GW-07)', () => {
  const branchId = '22222222-2222-4222-8222-222222222222';
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function jobsResponse(count: number) {
    const jobs = Array.from({ length: count }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      status: 'submitted',
    }));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ jobs })));
        controller.close();
      },
    });
    return { status: 200, ok: true, body };
  }

  it('menerima lebih dari 1000 job sepanjang tidak melewati plafon retensi gateway', async () => {
    expect(MAX_GATEWAY_BRANCH_JOBS).toBe(20_000);
    global.fetch = jest.fn(async () => jobsResponse(1001)) as any;

    const result = await fetchGatewayBranchJobs(branchId);

    expect(result.size).toBe(1001);
    expect(result.get('00000000-0000-4000-8000-000000001000')).toEqual({
      status: 'submitted', terminalStatus: null, hadUnknown: false, lateSubmitted: false, attempts: [],
    });
  });

  it('menolak daftar job di atas plafon retensi gateway', async () => {
    global.fetch = jest.fn(async () => jobsResponse(MAX_GATEWAY_BRANCH_JOBS + 1)) as any;

    await expect(fetchGatewayBranchJobs(branchId)).rejects.toThrow('Invalid gateway response');
  });
});

describe('fetchGatewayRecipientStops (GW-11)', () => {
  const branchId = '22222222-2222-4222-8222-222222222222';
  const phones = ['620000000000', '620000000001'];
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('membaca status per nomor tanpa mengasumsikan nomor lain sama', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ stopped: [true, false] }), { status: 200 })) as any;
    const result = await fetchGatewayRecipientStops(branchId, phones);
    expect(result.get(phones[0])).toBe(true);
    expect(result.get(phones[1])).toBe(false);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(String(url)).toContain(`/v1/branches/${branchId}/recipients/stopped`);
    expect(JSON.parse(init.body)).toEqual({ phones });
  });

  it('menolak jawaban tidak lengkap dan tidak menganggapnya aktif', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ stopped: [false] }), { status: 200 })) as any;
    await expect(fetchGatewayRecipientStops(branchId, phones)).rejects.toThrow('Invalid gateway response');
  });

  it('menolak input tidak sah sebelum menghubungi gateway', async () => {
    global.fetch = jest.fn();
    await expect(fetchGatewayRecipientStops(branchId, ['nomor-tidak-sah'])).rejects.toThrow('Invalid recipient lookup');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
