jest.mock('../../config/env', () => ({
  config: { WA_GATEWAY_QUEUE_URL: 'https://gw.test', WA_GATEWAY_QUEUE_TOKEN: 'test-token' },
}));
import { cancelGatewayBranchJob, deliveryStatus, fetchGatewayBranchJobs, MAX_GATEWAY_BRANCH_JOBS } from '../gatewayDeliveryStatus';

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
    expect(MAX_GATEWAY_BRANCH_JOBS).toBe(10_000);
    global.fetch = jest.fn(async () => jobsResponse(1001)) as any;

    const result = await fetchGatewayBranchJobs(branchId);

    expect(result.size).toBe(1001);
    expect(result.get('00000000-0000-4000-8000-000000001000')).toBe('submitted');
  });

  it('menolak daftar job di atas plafon retensi gateway', async () => {
    global.fetch = jest.fn(async () => jobsResponse(MAX_GATEWAY_BRANCH_JOBS + 1)) as any;

    await expect(fetchGatewayBranchJobs(branchId)).rejects.toThrow('Invalid gateway response');
  });
});
