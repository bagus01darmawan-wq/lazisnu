import NetInfo from '@react-native-community/netinfo';
import {SyncStatus, Collection} from '@lazisnu/shared-types';
import {getOfflineStorage, initializeOfflineStorage} from '../../src/services/offline/mmkv';
import {correctionQueue, QueuedCorrection} from '../../src/services/offline/corrections';
import {collectionsCache} from '../../src/services/offline/cache';
import {syncService} from '../../src/services/offline/sync';
import {collectionService} from '../../src/services/api';
import {mergeCollectionsWithQueues, useCollectionsStore} from '../../src/stores/useCollectionStore';

const mmkvMock = require('react-native-mmkv');

const first = <T>(items: T[]): T => {
  const item = items[0];
  if (!item) {
    throw new Error('Expected minimal satu item');
  }
  return item;
};

const makeCorrection = (
  collectionId: string,
  overrides: Partial<QueuedCorrection> = {},
): QueuedCorrection => ({
  correction_id: `corr-${collectionId}`,
  collection_id: collectionId,
  nominal_lama: 50000,
  nominal_baru: 75000,
  alasan_resubmit: 'salah input nominal sebelumnya',
  created_at: '2026-08-24T02:00:00.000Z',
  ...overrides,
});

const makeServerCollection = (overrides: Partial<Collection> = {}): Collection => ({
  id: 'server-1',
  assignment_id: 'assignment-server-1',
  can_id: 'can-server-1',
  officer_id: 'officer-1',
  nominal: 50000,
  collected_at: '2026-07-15T02:00:00.000Z',
  sync_status: SyncStatus.COMPLETED,
  can: {
    qr_code: 'QR-SERVER-1',
    owner_name: 'Donatur Server',
    owner_address: 'Alamat Server',
  },
  ...overrides,
});

describe('correctionQueue (corrections.ts)', () => {
  beforeEach(() => {
    mmkvMock.__resetMock();
    initializeOfflineStorage('test-corrections-key');
    getOfflineStorage().clearAll();
    jest.clearAllMocks();
  });

  describe('enqueue & validasi', () => {
    it('menerima koreksi valid dan menyimpan ke MMKV', () => {
      const result = correctionQueue.enqueue({
        collection_id: 'server-1',
        nominal_lama: 50000,
        nominal_baru: 75000,
        alasan_resubmit: 'salah input nominal sebelumnya',
      });

      expect(result.queued).toBe(true);
      expect(result.collapsed).toBe(false);
      expect(correctionQueue.getQueueCount()).toBe(1);
      expect(first(correctionQueue.getQueue()).correction_id).toBeTruthy();
    });

    it('menolak nominal negatif, alasan pendek, dan collection_id kosong', () => {
      const invalidNominal = correctionQueue.enqueue({
        collection_id: 'server-1',
        nominal_lama: 50000,
        nominal_baru: -1000,
        alasan_resubmit: 'alasan yang cukup panjang',
      });
      const shortReason = correctionQueue.enqueue({
        collection_id: 'server-1',
        nominal_lama: 50000,
        nominal_baru: 75000,
        alasan_resubmit: 'sala',
      });
      const emptyId = correctionQueue.enqueue({
        collection_id: '',
        nominal_lama: 50000,
        nominal_baru: 75000,
        alasan_resubmit: 'alasan yang cukup panjang',
      });

      expect(invalidNominal.queued).toBe(false);
      expect(shortReason.queued).toBe(false);
      expect(emptyId.queued).toBe(false);
      expect(correctionQueue.getQueueCount()).toBe(0);
    });

    it('tidak menimpa koreksi yang sudah mulai dikirim', () => {
      const initial = correctionQueue.enqueue(makeCorrection('server-1'));
      expect(correctionQueue.markSending(initial.correction_id)).toBe(true);
      const second = correctionQueue.enqueue(
        makeCorrection('server-1', {
          correction_id: 'corr-second',
          nominal_baru: 80000,
        }),
      );
      expect(second.queued).toBe(false);
      expect(first(correctionQueue.getQueue()).correction_id).toBe(initial.correction_id);
      expect(first(correctionQueue.getQueue()).nominal_baru).toBe(75000);
    });

    it('collapse: koreksi kedua untuk collection_id sama menimpa yang lama', () => {
      correctionQueue.enqueue({
        collection_id: 'server-1',
        nominal_lama: 50000,
        nominal_baru: 60000,
        alasan_resubmit: 'salah input pertama',
      });
      const second = correctionQueue.enqueue({
        collection_id: 'server-1',
        nominal_lama: 50000,
        nominal_baru: 75000,
        alasan_resubmit: 'salah input kedua, dikoreksi lagi',
      });

      expect(second.collapsed).toBe(true);
      expect(correctionQueue.getQueueCount()).toBe(1);
      expect(correctionQueue.getLatestByCollectionId('server-1')?.nominal_baru).toBe(75000);
    });
  });

  describe('retry & backoff', () => {
    it('incrementRetryAttempts menaikkan counter dan mengatur backoff eksponensial', () => {
      correctionQueue.enqueue(makeCorrection('server-1'));
      const id = first(correctionQueue.getQueue()).correction_id;

      correctionQueue.incrementRetryAttempts([id]);
      let item = first(correctionQueue.getQueue());
      expect(item.retry_attempts).toBe(1);

      correctionQueue.incrementRetryAttempts([id]);
      item = first(correctionQueue.getQueue());
      expect(item.retry_attempts).toBe(2);

      const firstDelay = Date.parse(item.next_retry_at || '') - Date.now();
      expect(firstDelay).toBeGreaterThan(0);
    });

    it('getRetryableCorrections mengecualikan item yang menunggu backoff', () => {
      jest.useFakeTimers();
      try {
        correctionQueue.enqueue(makeCorrection('server-1'));
        const id = first(correctionQueue.getQueue()).correction_id;

        correctionQueue.incrementRetryAttempts([id]);
        expect(correctionQueue.getRetryableCorrections()).toHaveLength(0);

        // Lewati window backoff (1s setelah retry pertama)
        jest.advanceTimersByTime(2000);
        expect(correctionQueue.getRetryableCorrections()).toHaveLength(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('hasExceededRetries true pada retry_attempts >= 3', () => {
      expect(correctionQueue.hasExceededRetries(makeCorrection('x', {retry_attempts: 2}))).toBe(
        false,
      );
      expect(correctionQueue.hasExceededRetries(makeCorrection('x', {retry_attempts: 3}))).toBe(
        true,
      );
    });
  });

  describe('quarantine gagal permanen', () => {
    it('moveToFailedPermanent memindahkan antrean aktif ke karantina', () => {
      const item = makeCorrection('server-1');
      correctionQueue.enqueue(item);
      correctionQueue.moveToFailedPermanent([
        {...item, error_type: 'NOT_LATEST', can_retry: false},
      ]);

      expect(correctionQueue.getQueueCount()).toBe(0);
      expect(correctionQueue.getFailedPermanentCount()).toBe(1);
      expect(first(correctionQueue.getFailedPermanent()).error_type).toBe('NOT_LATEST');
    });

    it('removeFromFailedPermanent menghapus entri karantina', () => {
      const item = makeCorrection('server-1');
      correctionQueue.moveToFailedPermanent([{...item, error_type: 'VALIDATION'}]);

      correctionQueue.removeFromFailedPermanent([item.correction_id]);
      expect(correctionQueue.getFailedPermanentCount()).toBe(0);
    });
  });
});

describe('flush koreksi (sync.ts)', () => {
  beforeEach(() => {
    mmkvMock.__resetMock();
    initializeOfflineStorage('test-corrections-key');
    getOfflineStorage().clearAll();
    jest.clearAllMocks();
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
  });

  it('dua sinkronisasi bersamaan hanya mengirim satu koreksi', async () => {
    correctionQueue.enqueue(makeCorrection('server-1'));
    let releaseNetwork!: (value: {isConnected: boolean; isInternetReachable: boolean}) => void;
    const network = new Promise<{isConnected: boolean; isInternetReachable: boolean}>(resolve => {
      releaseNetwork = resolve;
    });
    (NetInfo.fetch as jest.Mock).mockReturnValue(network);
    const resubmitSpy = jest
      .spyOn(collectionService, 'resubmitCollection')
      .mockResolvedValue({success: true, data: {id: 'new-row'}} as any);

    const firstSync = syncService.autoSync();
    const secondSync = syncService.autoSync();
    releaseNetwork({isConnected: true, isInternetReachable: true});
    await Promise.all([firstSync, secondSync]);

    expect(resubmitSpy).toHaveBeenCalledTimes(1);
    expect(correctionQueue.getQueueCount()).toBe(0);
    expect(correctionQueue.getFailedPermanentCount()).toBe(0);
  });

  it('autoSync dan flushCorrections berbagi kunci sebelum memeriksa jaringan', async () => {
    correctionQueue.enqueue(makeCorrection('server-1'));
    let releaseNetwork!: (value: {isConnected: boolean; isInternetReachable: boolean}) => void;
    (NetInfo.fetch as jest.Mock).mockReturnValue(
      new Promise(resolve => {
        releaseNetwork = resolve;
      }),
    );
    const resubmitSpy = jest
      .spyOn(collectionService, 'resubmitCollection')
      .mockResolvedValue({success: true, data: {id: 'new-row'}} as any);
    const auto = syncService.autoSync();
    const flush = syncService.flushCorrections();
    releaseNetwork({isConnected: true, isInternetReachable: true});
    await Promise.all([auto, flush]);
    expect(resubmitSpy).toHaveBeenCalledTimes(1);
  });

  it('dua flush koreksi bersamaan hanya mengirim satu koreksi', async () => {
    correctionQueue.enqueue(makeCorrection('server-1'));
    let releaseNetwork!: (value: {isConnected: boolean; isInternetReachable: boolean}) => void;
    (NetInfo.fetch as jest.Mock).mockReturnValue(
      new Promise(resolve => {
        releaseNetwork = resolve;
      }),
    );
    const resubmitSpy = jest
      .spyOn(collectionService, 'resubmitCollection')
      .mockResolvedValue({success: true, data: {id: 'new-row'}} as any);
    const firstFlush = syncService.flushCorrections();
    const secondFlush = syncService.flushCorrections();
    releaseNetwork({isConnected: true, isInternetReachable: true});
    await Promise.all([firstFlush, secondFlush]);
    expect(resubmitSpy).toHaveBeenCalledTimes(1);
    expect(correctionQueue.getFailedPermanentCount()).toBe(0);
  });

  it('melepaskan kunci setelah pemeriksaan menunjukkan perangkat offline', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });
    const offline = await syncService.autoSync();
    expect(offline.error).toBe('NO_NETWORK');
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: true,
      isInternetReachable: true,
    });
    const online = await syncService.autoSync();
    expect(online.error).not.toBe('SYNC_IN_PROGRESS');
  });

  it('melepaskan kunci setelah pemeriksaan jaringan gagal', async () => {
    (NetInfo.fetch as jest.Mock).mockRejectedValueOnce(new Error('network unavailable'));
    await expect(syncService.autoSync()).rejects.toThrow('network unavailable');
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: true,
      isInternetReachable: true,
    });
    const result = await syncService.autoSync();
    expect(result.error).not.toBe('SYNC_IN_PROGRESS');
  });

  it('koreksi sukses didequeue dan dilaporkan di corrections_synced', async () => {
    correctionQueue.enqueue(makeCorrection('server-1'));
    const resubmitSpy = jest
      .spyOn(collectionService, 'resubmitCollection')
      .mockResolvedValueOnce({success: true, data: {id: 'new-row'}} as any);

    const result = await syncService.autoSync();

    expect(resubmitSpy).toHaveBeenCalledWith('server-1', {
      nominal: 75000,
      alasan_resubmit: 'salah input nominal sebelumnya',
      operation_id: 'corr-server-1',
      corrected_at: '2026-08-24T02:00:00.000Z',
    });
    expect(result.corrections_synced).toBe(1);
    expect(correctionQueue.getQueueCount()).toBe(0);
  });

  it('NOT_LATEST dipindah ke gagal permanen tanpa retry', async () => {
    correctionQueue.enqueue(makeCorrection('server-1'));
    jest.spyOn(collectionService, 'resubmitCollection').mockResolvedValueOnce({
      success: false,
      error: {code: 'NOT_LATEST', message: 'Hanya record terbaru yang bisa di-resubmit'},
    } as any);

    const result = await syncService.autoSync();

    expect(result.corrections_failed).toBe(1);
    expect(correctionQueue.getQueueCount()).toBe(0);
    const failed = correctionQueue.getFailedPermanent();
    expect(failed).toHaveLength(1);
    expect(first(failed).error_type).toBe('NOT_LATEST');
    expect(first(failed).error_message).toContain('terbaru');
  });

  it('NETWORK_ERROR tetap di antrean dengan retry_attempts naik', async () => {
    correctionQueue.enqueue(makeCorrection('server-1'));
    jest.spyOn(collectionService, 'resubmitCollection').mockResolvedValueOnce({
      success: false,
      error: {code: 'NETWORK_ERROR', message: 'Tidak ada koneksi internet'},
    } as any);

    await syncService.autoSync();

    expect(correctionQueue.getQueueCount()).toBe(1);
    expect(first(correctionQueue.getQueue()).retry_attempts).toBe(1);
  });

  it('koreksi yang melebihi batas retry dikarantina sebelum dikirim', async () => {
    correctionQueue.enqueue(makeCorrection('server-1', {retry_attempts: 3}));
    const resubmitSpy = jest.spyOn(collectionService, 'resubmitCollection');

    const result = await syncService.autoSync();

    expect(resubmitSpy).not.toHaveBeenCalled();
    expect(result.corrections_failed).toBe(1);
    expect(correctionQueue.getQueueCount()).toBe(0);
    expect(first(correctionQueue.getFailedPermanent()).error_message).toContain('Melebihi batas');
  });
});

describe('integrasi koreksi offline dengan store riwayat', () => {
  beforeEach(() => {
    mmkvMock.__resetMock();
    initializeOfflineStorage('test-corrections-key');
    getOfflineStorage().clearAll();
    jest.clearAllMocks();
    useCollectionsStore.setState({
      collections: [],
      isLoading: false,
      error: null,
      page: 1,
      totalPages: 1,
      total: 0,
    });
  });

  it('resubmit saat offline masuk antrean tanpa panggil API dan tampil optimistis', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });
    const resubmitSpy = jest.spyOn(collectionService, 'resubmitCollection');
    collectionsCache.set([makeServerCollection()]);

    const result = await useCollectionsStore.getState().resubmitCollection('server-1', {
      nominal: 75000,
      alasan_resubmit: 'salah input nominal sebelumnya',
      nominal_lama: 50000,
    });

    expect(result.success).toBe(true);
    expect(result.queued).toBe(true);
    expect(resubmitSpy).not.toHaveBeenCalled();
    expect(correctionQueue.getQueueCount()).toBe(1);

    const item = useCollectionsStore.getState().collections.find(c => c.id === 'server-1');
    expect(item?.nominal).toBe(75000);
    expect(item?.pending_correction).toBe(true);
  });

  it('respons online hilang menyimpan ID operasi yang sama untuk percobaan ulang', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValue({isConnected: true, isInternetReachable: true});
    collectionsCache.set([makeServerCollection()]);
    const resubmit = jest
      .spyOn(collectionService, 'resubmitCollection')
      .mockResolvedValueOnce({
        success: false,
        error: {code: 'NETWORK_ERROR', message: 'timeout'},
      } as any)
      .mockResolvedValueOnce({success: true, data: {id: 'new-row'}} as any);
    const result = await useCollectionsStore.getState().resubmitCollection('server-1', {
      nominal: 75000,
      alasan_resubmit: 'salah input nominal sebelumnya',
      nominal_lama: 50000,
    });
    expect(result.queued).toBe(true);
    const sentId = resubmit.mock.calls[0]?.[1].operation_id;
    const sentCorrectedAt = resubmit.mock.calls[0]?.[1].corrected_at;
    expect(sentId).toBeTruthy();
    expect(sentCorrectedAt).toBeTruthy();
    expect(first(correctionQueue.getQueue()).correction_id).toBe(sentId);
    expect(first(correctionQueue.getQueue()).created_at).toBe(sentCorrectedAt);
    await syncService.autoSync();
    expect(resubmit.mock.calls[1]?.[1].operation_id).toBe(sentId);
    expect(resubmit.mock.calls[1]?.[1].corrected_at).toBe(sentCorrectedAt);
    expect(correctionQueue.getQueueCount()).toBe(0);
  });

  it('koreksi beruntun offline mempertahankan nominal_lama server asli', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });
    collectionsCache.set([makeServerCollection()]);

    await useCollectionsStore.getState().resubmitCollection('server-1', {
      nominal: 60000,
      alasan_resubmit: 'salah input pertama',
      nominal_lama: 50000,
    });
    await useCollectionsStore.getState().resubmitCollection('server-1', {
      nominal: 75000,
      alasan_resubmit: 'salah input kedua, koreksi ulang',
      nominal_lama: 60000,
    });

    const queue = correctionQueue.getQueue();
    expect(queue).toHaveLength(1);
    expect(first(queue).nominal_lama).toBe(50000);
    expect(first(queue).nominal_baru).toBe(75000);
  });

  it('merge overlay hanya menerapkan koreksi aktif, bukan yang gagal permanen', () => {
    correctionQueue.enqueue(makeCorrection('server-1'));

    const withPending = mergeCollectionsWithQueues([makeServerCollection()]);
    expect(withPending.find(c => c.id === 'server-1')?.nominal).toBe(75000);
    expect(withPending.find(c => c.id === 'server-1')?.pending_correction).toBe(true);

    const item = makeCorrection('server-2');
    correctionQueue.moveToFailedPermanent([{...item, error_type: 'NOT_LATEST'}]);
    const afterFailure = mergeCollectionsWithQueues([
      makeServerCollection(),
      makeServerCollection({id: 'server-2'}),
    ]);
    const server2 = afterFailure.find(c => c.id === 'server-2');
    expect(server2?.nominal).toBe(50000);
    expect(server2?.pending_correction).toBeUndefined();

    // Overlay tidak boleh menyembunyikan fakta bahwa server-1 sudah tidak
    // tertunda lagi setelah dequeue manual.
    correctionQueue.dequeue([first(correctionQueue.getQueue()).correction_id]);
    const afterDequeue = mergeCollectionsWithQueues([makeServerCollection()]);
    expect(afterDequeue.find(c => c.id === 'server-1')?.pending_correction).toBeUndefined();
  });
});

describe('koreksi visit historis (target_kind visit)', () => {
  beforeEach(() => {
    mmkvMock.__resetMock();
    initializeOfflineStorage('test-corrections-visit-key');
    getOfflineStorage().clearAll();
    jest.clearAllMocks();
  });

  it('flush mengirim koreksi visit lewat correctVisitKosong dengan operation_id stabil', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValue({isConnected: true, isInternetReachable: true});
    correctionQueue.enqueue({
      correction_id: 'visit-correction-op-1',
      target_kind: 'visit',
      visit_id: 'visit-1',
      collection_id: 'visit-1',
      nominal_lama: 0,
      nominal_baru: 120000,
      alasan_resubmit: 'nominal hasil kosong tertukar',
    });
    const visitSpy = jest.spyOn(collectionService, 'correctVisitKosong').mockResolvedValue({
      success: true,
      data: {id: 'coll-1', submit_sequence: 2, message: 'ok'},
    } as any);

    await syncService.flushCorrections();

    expect(visitSpy).toHaveBeenCalledTimes(1);
    expect(visitSpy).toHaveBeenCalledWith('visit-1', {
      nominal: 120000,
      alasan_resubmit: 'nominal hasil kosong tertukar',
      operation_id: 'visit-correction-op-1',
    });
    expect(correctionQueue.getQueueCount()).toBe(0);
  });

  it('collapse per visit: entri koreksi visit kedua menimpa yang pertama', () => {
    correctionQueue.enqueue({
      correction_id: 'op-visit-1',
      target_kind: 'visit',
      visit_id: 'visit-1',
      collection_id: 'visit-1',
      nominal_lama: 0,
      nominal_baru: 100000,
      alasan_resubmit: 'koreksi pertama yang cukup panjang',
    });
    const second = correctionQueue.enqueue({
      correction_id: 'op-visit-2',
      target_kind: 'visit',
      visit_id: 'visit-1',
      collection_id: 'visit-1',
      nominal_lama: 0,
      nominal_baru: 200000,
      alasan_resubmit: 'koreksi kedua yang cukup panjang',
    });

    expect(second.collapsed).toBe(true);
    const latest = correctionQueue.getLatestByVisitId('visit-1');
    expect(latest?.nominal_baru).toBe(200000);
    expect(latest?.correction_id).toBe('op-visit-2');
    // Target koleksi dan target visit dipisah — tidak saling menimpa.
    correctionQueue.enqueue(makeCorrection('server-1'));
    expect(correctionQueue.getLatestByVisitId('visit-1')?.nominal_baru).toBe(200000);
  });

  it('submitVisitCorrection: offline menahan niat, online mengirim dengan id yang sama', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });

    const offlineResult = await useCollectionsStore
      .getState()
      .submitVisitCorrection('visit-offline-1', {
        nominal: 60000,
        alasan_resubmit: 'nominal tertukar pada kunjungan ini',
      });

    expect(offlineResult).toEqual({success: true, queued: true});
    const pending = correctionQueue.getLatestByVisitId('visit-offline-1');
    expect(pending).toBeTruthy();
    const pendingId = pending?.correction_id;

    // Perangkat boleh online kembali; niat yang sama dikirim dengan id sama.
    (NetInfo.fetch as jest.Mock).mockResolvedValue({isConnected: true, isInternetReachable: true});
    const visitSpy = jest.spyOn(collectionService, 'correctVisitKosong').mockResolvedValue({
      success: true,
      data: {id: 'coll-9', submit_sequence: 2, message: 'ok'},
    } as any);

    const onlineResult = await useCollectionsStore
      .getState()
      .submitVisitCorrection('visit-offline-1', {
        nominal: 60000,
        alasan_resubmit: 'nominal tertukar pada kunjungan ini',
      });

    expect(onlineResult.success).toBe(true);
    expect(onlineResult.queued).toBeFalsy();
    expect(visitSpy).toHaveBeenCalledWith(
      'visit-offline-1',
      expect.objectContaining({
        operation_id: pendingId,
      }),
    );
    expect(correctionQueue.getLatestByVisitId('visit-offline-1')).toBeUndefined();
  });

  it('menolak nominal di atas Rp10.000.000 dengan pesan batas seragam', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValue({isConnected: true, isInternetReachable: true});

    const result = await useCollectionsStore.getState().submitVisitCorrection('visit-x', {
      nominal: 10000001,
      alasan_resubmit: 'nominal terlalu besar, koreksi ini',
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      'Maksimal nominal per penjemputan adalah Rp10.000.000. Hubungi admin untuk penjemputan khusus.',
    );
    expect(correctionQueue.getQueueCount()).toBe(0);
  });
});
