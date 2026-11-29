import { Queue, Worker } from 'bullmq';
import { addWhatsAppJob } from '../queues';
import { sendWhatsAppNotificationSync } from '../whatsapp';
import '../../workers/whatsapp.worker';

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({ add: jest.fn().mockResolvedValue({}) })),
  Worker: jest.fn().mockImplementation(() => ({ on: jest.fn() })),
}));
jest.mock('../whatsapp', () => ({ sendWhatsAppNotificationSync: jest.fn(), sendStaffTextSync: jest.fn() }));
jest.mock('../../config/logger', () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

describe('snapshot nomor dalam job WhatsApp', () => {
  it('job menunggu dan retry memakai nomor saat enqueue, bukan profil terbaru', async () => {
    const queue = (Queue as unknown as jest.Mock).mock.results[0].value;
    let profilePhone = '081111111111';
    await addWhatsAppJob({ phone: profilePhone, ownerName: 'Pemilik', nominal: 1000, officerName: 'Petugas', collectionId: 'collection-1' });
    const [name, data, options] = queue.add.mock.calls[0];
    expect(options).toEqual({ jobId: 'collection-collection-1' });
    profilePhone = '082222222222';
    expect(profilePhone).not.toBe(data.phone);
    const processor = (Worker as unknown as jest.Mock).mock.calls[0][1];
    await processor({ name, data, id: 'job-1' });
    await processor({ name, data, id: 'job-1' }); // simulasi retry pada job yang sama
    expect(sendWhatsAppNotificationSync).toHaveBeenCalledTimes(2);
    expect(sendWhatsAppNotificationSync).toHaveBeenNthCalledWith(1, '081111111111', 'Pemilik', 1000n, 'Petugas', { collectionId: 'collection-1' });
    expect(sendWhatsAppNotificationSync).toHaveBeenNthCalledWith(2, '081111111111', 'Pemilik', 1000n, 'Petugas', { collectionId: 'collection-1' });
  });
});
