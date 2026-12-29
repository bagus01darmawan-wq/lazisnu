import { Queue, Worker } from 'bullmq';
import { addWhatsAppJob } from '../queues';
import { prepareGatewayNotification } from '../whatsapp';
import '../../workers/whatsapp.worker';

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({ add: jest.fn().mockResolvedValue({ id: 'job-1' }) })),
  Worker: jest.fn().mockImplementation(() => ({ on: jest.fn() })),
}));
jest.mock('../../config/env', () => ({
  config: {
    WA_GATEWAY_QUEUE_URL: 'https://gw.test',
    WA_GATEWAY_QUEUE_TOKEN: 'a'.repeat(43),
  },
}));
jest.mock('../whatsapp', () => ({
  gatewayRequestId: () => '00000000-0000-4000-8000-000000000099',
  prepareGatewayNotification: jest.fn(),
}));
jest.mock('../../config/logger', () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

describe('snapshot nomor dalam job WhatsApp', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    (prepareGatewayNotification as jest.Mock).mockClear();
    (prepareGatewayNotification as jest.Mock).mockResolvedValue({
      request_id: '00000000-0000-4000-8000-000000000099',
      expires_at: Date.now() + 60_000,
    });
    global.fetch = jest.fn(async () => ({ status: 202 })) as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('job menunggu dan retry memakai nomor saat enqueue, bukan profil terbaru', async () => {
    const queue = (Queue as unknown as jest.Mock).mock.results[0].value;
    let profilePhone = '081111111111';
    await addWhatsAppJob({ phone: profilePhone, ownerName: 'Pemilik', nominal: 1000, officerName: 'Petugas', collectionId: 'collection-1', branchId: '00000000-0000-4000-8000-000000000003' });
    const [name, data, options] = queue.add.mock.calls[0];
    expect(options).toEqual({ jobId: 'collection-collection-1' });
    profilePhone = '082222222222';
    expect(profilePhone).not.toBe(data.phone);
    const processor = (Worker as unknown as jest.Mock).mock.calls[0][1];
    await processor({ name, data, id: 'job-1' });
    await processor({ name, data, id: 'job-1' }); // simulasi retry pada job yang sama
    expect(prepareGatewayNotification).toHaveBeenCalledTimes(2);
    expect(prepareGatewayNotification).toHaveBeenNthCalledWith(1, 'job-1', undefined, expect.objectContaining({
      phone: '081111111111',
      ownerName: 'Pemilik',
      nominal: '1000',
      officerName: 'Petugas',
      collectionId: 'collection-1',
    }));
    expect(prepareGatewayNotification).toHaveBeenNthCalledWith(2, 'job-1', undefined, expect.objectContaining({
      phone: '081111111111',
      collectionId: 'collection-1',
    }));
  });
});
