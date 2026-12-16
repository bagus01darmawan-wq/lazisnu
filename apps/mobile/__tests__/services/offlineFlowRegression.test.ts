import NetInfo from '@react-native-community/netinfo';
import {AssignmentStatus, CanCondition, Collection, SyncStatus, Task} from '@lazisnu/shared-types';
import {getOfflineStorage, initializeOfflineStorage} from '../../src/services/offline/mmkv';
import {offlineQueue, QueuedCollection} from '../../src/services/offline/queue';
import {correctionQueue} from '../../src/services/offline/corrections';
import {taskCache} from '../../src/services/offline/tasks';
import {actionQueue} from '../../src/services/offline/actionQueue';
import {dashboardCache, visitHistoryCache} from '../../src/services/offline/cache';
import {collectionService, dashboardService, tasksService} from '../../src/services/api';
import {syncService} from '../../src/services/offline/sync';
import {useSyncStore, getTotalSyncIssueCount} from '../../src/stores/useSyncStore';
import {mergeCollectionsWithQueues, useCollectionsStore} from '../../src/stores/useCollectionStore';
import {reconcileTasks, useTasksStore} from '../../src/stores/useTasksStore';
import {useDashboardStore} from '../../src/stores/useDashboardStore';
import {useAuthStore} from '../../src/stores/useAuthStore';
import api from '../../src/services/api';

const updatePendingCollectionNominal = (offlineId: string, nominal: number) =>
  useCollectionsStore.getState().updatePendingNominal(offlineId, nominal);

const mmkvMock = require('react-native-mmkv');

const createDeferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(promiseResolve => {
    resolve = promiseResolve;
  });
  return {promise, resolve};
};

const waitForMockCalls = async (mock: {mock: {calls: readonly unknown[]}}, count: number) => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (mock.mock.calls.length >= count) {
      return;
    }
    await Promise.resolve();
  }
  throw new Error('Mock hanya dipanggil ' + mock.mock.calls.length + '/' + count + ' kali');
};

const makeTask = (id: string, status: AssignmentStatus = AssignmentStatus.ACTIVE): Task => ({
  id,
  can_id: `can-${id}`,
  qr_code: `QR-${id}`,
  owner_name: `Donatur ${id}`,
  owner_whatsapp: '081234567890',
  owner_address: `Alamat ${id}`,
  status,
  assigned_at: '2026-07-01T00:00:00.000Z',
  period: '2026-07',
});

const makeQueueItem = (
  offlineId: string,
  assignmentId: string,
  canId = `can-${assignmentId}`,
): QueuedCollection => ({
  offline_id: offlineId,
  assignment_id: assignmentId,
  can_id: canId,
  nominal: 50000,
  condition: CanCondition.AKTIF,
  physical_condition: 'BAIK',
  collected_at: '2026-07-15T02:00:00.000Z',
});

const makeServerCollection = (overrides: Partial<Collection> = {}): Collection => ({
  id: 'server-1',
  offline_id: 'server-offline-1',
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

describe('offline collection regression', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mmkvMock.__resetMock();
    initializeOfflineStorage('test-key');
    useSyncStore.setState({
      pendingCount: 0,
      permanentFailedCount: 0,
      isSyncing: false,
      progress: 0,
      lastSyncAt: null,
      oldestPending: null,
      error: null,
    });
    useTasksStore.setState({
      tasks: [],
      currentTask: null,
      isLoading: false,
      error: null,
      page: 1,
      totalPages: 1,
      activeCount: 0,
      completedCount: 0,
      totalCount: 0,
      completedNominal: 0,
    });
    useDashboardStore.setState({
      todayStats: null,
      weekStats: null,
      pendingTasks: [],
      recentCollections: [],
      isLoading: false,
      error: null,
    });
    useCollectionsStore.setState({
      collections: [],
      isLoading: false,
      error: null,
      page: 1,
      totalPages: 1,
      total: 0,
    });
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
  });

  it('Rp9 dikoreksi Rp8 sebelum sync lalu Rp7 sesudah sync tanpa gagal palsu', async () => {
    const item = {...makeQueueItem('offline-repro', 'assignment-repro'), nominal: 9};
    offlineQueue.enqueue(item);
    expect(updatePendingCollectionNominal(item.offline_id, 8)).toBe('updated');
    const batch = jest.spyOn(collectionService, 'batchSubmit').mockResolvedValueOnce({
      success: true,
      data: {results: [{offline_id: item.offline_id, status: 'COMPLETED'}]},
    } as any);
    await syncService.autoSync();
    expect(batch).toHaveBeenCalledWith([expect.objectContaining({nominal: 8})]);
    expect(offlineQueue.getQueueCount()).toBe(0);

    correctionQueue.enqueue({
      collection_id: 'server-rp8',
      nominal_lama: 8,
      nominal_baru: 7,
      alasan_resubmit: 'salah nominal',
    });
    const resubmit = jest.spyOn(collectionService, 'resubmitCollection').mockResolvedValue({
      success: true,
      data: {id: 'server-rp7'},
    } as any);
    await Promise.all([syncService.autoSync(), syncService.autoSync()]);
    expect(resubmit).toHaveBeenCalledTimes(1);
    expect(resubmit).toHaveBeenCalledWith('server-rp8', {
      nominal: 7,
      alasan_resubmit: 'salah nominal',
      operation_id: expect.any(String),
      corrected_at: expect.any(String),
    });
    expect(correctionQueue.getQueueCount()).toBe(0);
    expect(correctionQueue.getFailedPermanentCount()).toBe(0);
  });

  it.each(['COMPLETED', 'ALREADY_SYNCED'] as const)(
    'GW-19: nomor cache tidak ikut batch dan antrean menunggu ACK %s',
    async status => {
      const task = makeTask('gw19-assignment');
      const item = makeQueueItem('gw19-offline', task.id);
      taskCache.saveTasks([task], 'ACTIVE');
      offlineQueue.enqueue(item);
      const ack = createDeferred<Awaited<ReturnType<typeof collectionService.batchSubmit>>>();
      const batch = jest.spyOn(collectionService, 'batchSubmit').mockReturnValue(ack.promise);

      (NetInfo.fetch as jest.Mock).mockResolvedValue({
        isConnected: false,
        isInternetReachable: false,
      });
      await useTasksStore.getState().fetchTasks('ACTIVE');
      expect(taskCache.getTasks('ACTIVE')[0]?.owner_whatsapp).toBe(task.owner_whatsapp);
      await syncService.autoSync();
      expect(batch).not.toHaveBeenCalled();
      expect(offlineQueue.getQueue()).toHaveLength(1);

      (NetInfo.fetch as jest.Mock).mockResolvedValue({
        isConnected: true,
        isInternetReachable: true,
      });
      const sync = syncService.autoSync();
      try {
        await waitForMockCalls(batch, 1);
        const [payload] = batch.mock.calls[0]!;
        expect(payload).toHaveLength(1);
        expect(payload[0]).toMatchObject({
          offline_id: item.offline_id,
          assignment_id: item.assignment_id,
          can_id: item.can_id,
          nominal: item.nominal,
          collected_at: item.collected_at,
        });
        expect(payload[0]).not.toHaveProperty('owner_phone');
        expect(payload[0]).not.toHaveProperty('owner_whatsapp');
        expect(JSON.stringify(payload)).not.toContain(task.owner_whatsapp);
        expect(offlineQueue.getQueue()).toHaveLength(1);
      } finally {
        ack.resolve({
          success: true,
          data: {
            total: 1,
            succeeded: 1,
            failed: 0,
            results: [{offline_id: item.offline_id, status, server_id: 'gw19-server'}],
          },
        });
        await sync;
      }
      expect(offlineQueue.getQueue()).toHaveLength(0);
    },
  );

  it('memisahkan cache ACTIVE/COMPLETED dan memindahkan task secara lokal', () => {
    const activeTasks = Array.from({length: 30}, (_, index) => makeTask(`assignment-${index + 1}`));
    const completed = makeTask('completed-1', AssignmentStatus.COMPLETED);

    taskCache.saveTasks(activeTasks, 'ACTIVE');
    taskCache.saveTasks([completed], 'COMPLETED');

    expect(taskCache.getTasks('ACTIVE')).toHaveLength(30);
    expect(taskCache.getTasks('COMPLETED')).toEqual([completed]);
    expect(taskCache.markCompleted('assignment-1')).toBe(true);
    expect(taskCache.getTasks('ACTIVE')).toHaveLength(29);
    expect(taskCache.getTasks('COMPLETED').map(task => task.id)).toEqual(
      expect.arrayContaining(['assignment-1', 'completed-1']),
    );
  });

  it('menyembunyikan tugas VISIT pending hanya untuk assignment dan periode yang sama', () => {
    const samePeriod = makeTask('11111111-1111-4111-8111-111111111111');
    const otherPeriod = {...samePeriod, id: 'other-period', period: '2026-08'};
    const otherCanAssignment = {...samePeriod, id: 'same-can-other-assignment'};
    actionQueue.enqueueVisit({
      can_id: samePeriod.can_id,
      qr_code: samePeriod.qr_code,
      owner_name: samePeriod.owner_name,
      assignment_id: samePeriod.id,
      period: samePeriod.period,
      outcome: 'KOSONG',
      created_at: '2026-07-15T02:00:00.000Z',
    });

    expect(
      reconcileTasks([samePeriod, otherPeriod, otherCanAssignment], 'ACTIVE').map(t => t.id),
    ).toEqual(['other-period', 'same-can-other-assignment']);
  });

  it('fetch online menyimpan semua task dan mempertahankan task queue dari overwrite', async () => {
    const queuedTask = makeTask('assignment-queued');
    const remainingTasks = Array.from({length: 29}, (_, index) =>
      makeTask(`assignment-active-${index + 1}`),
    );
    const serverActiveTasks = [queuedTask, ...remainingTasks];
    taskCache.saveTasks([queuedTask], 'ACTIVE');
    offlineQueue.enqueue(makeQueueItem('offline-queued', queuedTask.id));

    jest.spyOn(tasksService, 'getTasks').mockImplementation(async params => {
      if (params?.status === 'ACTIVE') {
        return {
          success: true,
          data: {
            tasks: serverActiveTasks,
            pagination: {page: 1, limit: 1000, total: 30, total_pages: 1},
          },
        };
      }
      return {
        success: true,
        data: {
          tasks: [],
          total_nominal: 0,
          pagination: {page: 1, limit: 1000, total: 0, total_pages: 1},
        },
      };
    });

    await useTasksStore.getState().fetchTasks('ACTIVE');

    expect(taskCache.getTasks('ACTIVE')).toHaveLength(29);
    expect(taskCache.getTasks('ACTIVE').map(task => task.id)).toEqual(
      remainingTasks.map(task => task.id),
    );
    expect(taskCache.getTasks('COMPLETED').map(task => task.id)).toContain(queuedTask.id);

    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });
    await useTasksStore.getState().fetchTasks('COMPLETED');
    expect(useTasksStore.getState().tasks.map(task => task.id)).toContain(queuedTask.id);
  });

  it('tidak menghapus queue dari cache PENDING atau kecocokan can_id/QR', () => {
    const local = makeQueueItem('offline-new', 'assignment-new', 'can-reused');
    offlineQueue.enqueue(local);

    const cachedPending = makeServerCollection({
      id: local.offline_id,
      offline_id: local.offline_id,
      assignment_id: local.assignment_id,
      can_id: local.can_id,
      nominal: 10000,
      sync_status: SyncStatus.PENDING,
    });
    const fromCache = mergeCollectionsWithQueues([cachedPending], false);
    expect(offlineQueue.getQueue()).toHaveLength(1);
    expect(fromCache.find(item => item.id === local.offline_id)?.nominal).toBe(local.nominal);

    const oldTransaction = makeServerCollection({
      id: 'server-old',
      offline_id: 'offline-old',
      assignment_id: 'assignment-old',
      can_id: local.can_id,
      can: {
        qr_code: 'QR-assignment-new',
        owner_name: 'Transaksi Lama',
        owner_address: 'Alamat Lama',
      },
    });
    mergeCollectionsWithQueues([oldTransaction], true);
    expect(offlineQueue.getQueue()).toHaveLength(1);
  });

  it('menghapus queue hanya setelah ACK offline_id atau assignment_id yang sama', () => {
    offlineQueue.enqueue(makeQueueItem('offline-exact', 'assignment-1'));
    mergeCollectionsWithQueues(
      [
        makeServerCollection({
          offline_id: 'offline-exact',
          assignment_id: 'assignment-server',
        }),
      ],
      true,
    );
    expect(offlineQueue.getQueue()).toHaveLength(0);

    offlineQueue.enqueue(makeQueueItem('offline-local-2', 'assignment-exact'));
    mergeCollectionsWithQueues(
      [
        makeServerCollection({
          offline_id: 'offline-server-2',
          assignment_id: 'assignment-exact',
        }),
      ],
      true,
    );
    expect(offlineQueue.getQueue()).toHaveLength(0);
  });

  it('badge selalu menghitung active queue ditambah failed quarantine', () => {
    const first = makeQueueItem('offline-1', 'assignment-1');
    const second = makeQueueItem('offline-2', 'assignment-2');

    offlineQueue.enqueue(first);
    offlineQueue.enqueue(second);
    const visit = actionQueue.enqueueVisit({
      can_id: 'can-visit-badge',
      outcome: 'KOSONG',
      period: '2026-07',
      created_at: '2026-07-15T02:00:00.000Z',
    });
    expect(useSyncStore.getState().pendingCount).toBe(2);
    expect(useSyncStore.getState().pendingActionsCount).toBe(1);
    expect(getTotalSyncIssueCount()).toBe(3);

    offlineQueue.moveToFailedPermanent([second]);
    expect(useSyncStore.getState().pendingCount).toBe(1);
    expect(useSyncStore.getState().permanentFailedCount).toBe(1);
    expect(getTotalSyncIssueCount()).toBe(3);

    offlineQueue.dequeue([first.offline_id]);
    expect(useSyncStore.getState().pendingCount).toBe(0);
    expect(getTotalSyncIssueCount()).toBe(2);

    if (visit.status !== 'queued') throw new Error('Aksi kunjungan tidak tersimpan');
    actionQueue.moveToFailedPermanent([actionQueue.getQueue()[0]!]);
    expect(useSyncStore.getState().pendingActionsCount).toBe(0);
    expect(useSyncStore.getState().failedActionsCount).toBe(1);
    expect(getTotalSyncIssueCount()).toBe(2);

    offlineQueue.removeFromFailedPermanent([second.offline_id]);
    expect(useSyncStore.getState().permanentFailedCount).toBe(0);
    actionQueue.removeFromFailedPermanent([visit.offline_id]);
    expect(useSyncStore.getState().failedActionsCount).toBe(0);
    expect(getTotalSyncIssueCount()).toBe(0);
  });

  it('koreksi PENDING hanya mengubah nominal queue MMKV tanpa resubmit server', () => {
    const item = makeQueueItem('offline-correction', 'assignment-correction');
    offlineQueue.enqueue(item);
    const resubmitSpy = jest.spyOn(api.collection, 'resubmitCollection');

    expect(updatePendingCollectionNominal(item.offline_id, 75000)).toBe('updated');
    expect(offlineQueue.getQueue()[0]!.nominal).toBe(75000);
    expect(resubmitSpy).not.toHaveBeenCalled();
    // Kontrak baru: setelah 75.000, hasil jadi BERISI. 0 tidak mengubah
    // Berisi menjadi Kosong secara diam-diam — transisi itu bukan perilaku
    // yang diminta (§1 butir 4–5 rencana tindak lanjut 2026-11-19).
    expect(updatePendingCollectionNominal(item.offline_id, 0)).toBe('invalid');
    expect(offlineQueue.getQueue()[0]!.nominal).toBe(75000);
    // Item legacy tanpa hasil eksplisit ikut menjadi BERISI saat dinormalkan
    // dari nominal — begitu pula ditolak bila dinolkan diam-diam.
    const legacyItem = makeQueueItem('offline-correction-legacy', 'assignment-legacy');
    offlineQueue.enqueue(legacyItem);
    expect(updatePendingCollectionNominal(legacyItem.offline_id, 0)).toBe('invalid');
    // Item KOSONG eksplisit menerima 0 (tetap KOSONG) — tidak dikonversi ke mana pun.
    offlineQueue.enqueue({
      ...makeQueueItem('offline-correction-kosong', 'assignment-kosong'),
      nominal: 0,
      result_outcome: 'KOSONG',
      payload_has_result_outcome: true,
    });
    expect(updatePendingCollectionNominal('offline-correction-kosong', 0)).toBe('updated');
    expect(offlineQueue.getQueue()[2]!.result_outcome).toBe('KOSONG');
    // Nominal negatif tetap ditolak
    expect(updatePendingCollectionNominal(item.offline_id, -1)).toBe('invalid');
  });

  it('refresh offline tidak menghitung ulang transaksi optimistis yang sama', async () => {
    const baseline = {collected: 0, total_nominal: 0, remaining: 30};
    dashboardCache.setTodayStats(baseline);
    dashboardCache.setWeekStats({collected: 0, total_nominal: 0});
    useDashboardStore.setState({todayStats: baseline});

    const collectedAt = new Date().toISOString();
    offlineQueue.enqueue({
      ...makeQueueItem('offline-dashboard-1', 'assignment-dashboard-1'),
      collected_at: collectedAt,
    });
    useDashboardStore.getState().optimisticUpdateStats(50000);
    offlineQueue.enqueue({
      ...makeQueueItem('offline-dashboard-2', 'assignment-dashboard-2'),
      collected_at: collectedAt,
    });
    useDashboardStore.getState().optimisticUpdateStats(50000);

    expect(useDashboardStore.getState().todayStats?.collected).toBe(2);
    expect(dashboardCache.getTodayStats()).toEqual(baseline);

    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });
    await useDashboardStore.getState().fetchDashboard();

    expect(useDashboardStore.getState().todayStats).toEqual({
      collected: 2,
      total_nominal: 100000,
      remaining: 28,
    });

    useDashboardStore.setState({todayStats: null});
    await useDashboardStore.getState().fetchDashboard();
    expect(useDashboardStore.getState().todayStats?.collected).toBe(2);
  });

  it('menyimpan snapshot riwayat kunjungan terpisah per periode beserta kelengkapannya', () => {
    const snapshot = {
      items: [
        {
          id: 'visit-history-1',
          can_id: 'can-1',
          qr_code: 'QR-1',
          owner_name: 'Donatur 1',
          purpose: 'VERIFIKASI' as const,
          outcome: 'KOSONG' as const,
          condition: CanCondition.NON_AKTIF,
          visited_at: '2026-07-15T02:00:00.000Z',
        },
      ],
      total: 3,
      fetchedAt: '2026-07-15T03:00:00.000Z',
      complete: false,
    };
    visitHistoryCache.set('2026-07', snapshot);

    expect(visitHistoryCache.get('2026-07')).toEqual(snapshot);
    expect(visitHistoryCache.get('2026-08')).toBeNull();
    expect(visitHistoryCache.get('2026-07')?.complete).toBe(false);
  });

  it('memisahkan cache riwayat kunjungan per akun', () => {
    const originalUser = useAuthStore.getState().user;
    const snapshot = {
      items: [],
      total: 0,
      fetchedAt: '2026-07-15T03:00:00.000Z',
      complete: true,
    };
    useAuthStore.setState({user: {id: 'officer-cache-a'} as any});
    visitHistoryCache.set('2026-07', snapshot);
    useAuthStore.setState({user: {id: 'officer-cache-b'} as any});
    expect(visitHistoryCache.get('2026-07')).toBeNull();
    useAuthStore.setState({user: {id: 'officer-cache-a'} as any});
    expect(visitHistoryCache.get('2026-07')).toEqual(snapshot);
    useAuthStore.setState({user: originalUser});
  });

  it('mengabaikan cache dashboard lama yang mungkin sudah tercampur queue', async () => {
    const collectedAt = new Date().toISOString();
    getOfflineStorage().set(
      'cache:dashboard:todayStats',
      JSON.stringify({collected: 1, total_nominal: 50000, remaining: 29}),
    );
    offlineQueue.enqueue({
      ...makeQueueItem('offline-legacy-dashboard', 'assignment-legacy-dashboard'),
      collected_at: collectedAt,
    });
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });

    await useDashboardStore.getState().fetchDashboard();

    expect(useDashboardStore.getState().todayStats).toMatchObject({
      collected: 1,
      total_nominal: 50000,
    });
  });

  it('mengabaikan respons dashboard lama yang selesai setelah respons terbaru', async () => {
    const stale = createDeferred<any>();
    const fresh = createDeferred<any>();
    const dashboardSpy = jest
      .spyOn(dashboardService, 'getDashboard')
      .mockImplementationOnce(() => stale.promise)
      .mockImplementationOnce(() => fresh.promise);

    const staleRequest = useDashboardStore.getState().fetchDashboard();
    await waitForMockCalls(dashboardSpy as jest.Mock, 1);
    const freshRequest = useDashboardStore.getState().fetchDashboard();
    await waitForMockCalls(dashboardSpy as jest.Mock, 2);

    fresh.resolve({
      success: true,
      data: {
        today_stats: {collected: 1, total_nominal: 50000, remaining: 29},
        week_stats: {collected: 1, total_nominal: 50000},
        pending_tasks: [],
        recent_collections: [],
      },
    });
    await freshRequest;
    stale.resolve({
      success: true,
      data: {
        today_stats: {collected: 0, total_nominal: 0, remaining: 30},
        week_stats: {collected: 0, total_nominal: 0},
        pending_tasks: [],
        recent_collections: [],
      },
    });
    await staleRequest;

    expect(useDashboardStore.getState().todayStats?.collected).toBe(1);
    expect(dashboardCache.getTodayStats()?.collected).toBe(1);
  });

  it('mengabaikan respons riwayat lama setelah rekonsiliasi server terbaru', async () => {
    const stale = createDeferred<any>();
    const fresh = createDeferred<any>();
    const historySpy = jest
      .spyOn(collectionService, 'getHistory')
      .mockImplementationOnce(() => stale.promise)
      .mockImplementationOnce(() => fresh.promise);

    const staleRequest = useCollectionsStore.getState().fetchCollections();
    await waitForMockCalls(historySpy as jest.Mock, 1);
    const freshRequest = useCollectionsStore.getState().fetchCollections();
    await waitForMockCalls(historySpy as jest.Mock, 2);

    fresh.resolve({
      success: true,
      data: {
        items: [
          {
            id: 'server-fresh',
            offline_id: 'offline-fresh',
            assignment_id: 'assignment-fresh',
            can_id: 'can-fresh',
            qr_code: 'QR-FRESH',
            owner_name: 'Donatur Fresh',
            owner_address: 'Alamat Fresh',
            nominal: 50000,
            collected_at: new Date().toISOString(),
            sync_status: SyncStatus.COMPLETED,
          },
        ],
        pagination: {page: 1, limit: 1000, total: 1, total_pages: 1},
      },
    });
    await freshRequest;
    stale.resolve({
      success: true,
      data: {
        items: [],
        pagination: {page: 1, limit: 1000, total: 0, total_pages: 1},
      },
    });
    await staleRequest;

    expect(useCollectionsStore.getState().collections.map(item => item.id)).toEqual([
      'server-fresh',
    ]);
  });

  it('mengabaikan respons tugas lama yang selesai setelah sync', async () => {
    const staleActive = createDeferred<any>();
    const staleCompleted = createDeferred<any>();
    const freshActive = createDeferred<any>();
    const freshCompleted = createDeferred<any>();
    const tasksSpy = jest
      .spyOn(tasksService, 'getTasks')
      .mockImplementationOnce(() => staleActive.promise)
      .mockImplementationOnce(() => staleCompleted.promise)
      .mockImplementationOnce(() => freshActive.promise)
      .mockImplementationOnce(() => freshCompleted.promise);
    const task = makeTask('assignment-startup-race');
    const response = (tasks: Task[], totalNominal = 0) => ({
      success: true,
      data: {
        tasks,
        total_nominal: totalNominal,
        pagination: {page: 1, limit: 1000, total: tasks.length, total_pages: 1},
      },
    });

    const staleRequest = useTasksStore.getState().fetchTasks('ACTIVE');
    await waitForMockCalls(tasksSpy as jest.Mock, 2);
    const freshRequest = useTasksStore.getState().fetchTasks('ACTIVE');
    await waitForMockCalls(tasksSpy as jest.Mock, 4);

    freshActive.resolve(response([]));
    freshCompleted.resolve(response([{...task, status: AssignmentStatus.COMPLETED}], 50000));
    await freshRequest;
    staleActive.resolve(response([task]));
    staleCompleted.resolve(response([]));
    await staleRequest;

    expect(taskCache.getTasks('ACTIVE')).toEqual([]);
    expect(taskCache.getTasks('COMPLETED').map(item => item.id)).toContain(task.id);
    expect(useTasksStore.getState().tasks).toEqual([]);
  });

  it('triggerSync menunggu seluruh rekonsiliasi sebelum dinyatakan selesai', async () => {
    jest.spyOn(syncService, 'autoSync').mockResolvedValue({
      success: true,
      synced: 1,
      failed: 0,
      remaining: 0,
    });
    const dashboardRefresh = createDeferred<void>();
    const tasksRefresh = createDeferred<void>();
    const statsRefresh = createDeferred<void>();
    const historyRefresh = createDeferred<void>();
    const dashboardSpy = jest
      .spyOn(useDashboardStore.getState(), 'fetchDashboard')
      .mockReturnValue(dashboardRefresh.promise);
    const tasksSpy = jest
      .spyOn(useTasksStore.getState(), 'fetchTasks')
      .mockReturnValue(tasksRefresh.promise);
    const statsSpy = jest
      .spyOn(useTasksStore.getState(), 'fetchStats')
      .mockReturnValue(statsRefresh.promise);
    const historySpy = jest
      .spyOn(useCollectionsStore.getState(), 'fetchCollections')
      .mockReturnValue(historyRefresh.promise);

    let completed = false;
    const syncPromise = useSyncStore
      .getState()
      .triggerSync()
      .then(() => {
        completed = true;
      });
    await waitForMockCalls(dashboardSpy as jest.Mock, 1);
    await waitForMockCalls(tasksSpy as jest.Mock, 1);
    await waitForMockCalls(statsSpy as jest.Mock, 1);
    await waitForMockCalls(historySpy as jest.Mock, 1);

    expect(completed).toBe(false);
    expect(useSyncStore.getState().isSyncing).toBe(true);

    dashboardRefresh.resolve();
    tasksRefresh.resolve();
    statsRefresh.resolve();
    historyRefresh.resolve();
    await syncPromise;

    expect(completed).toBe(true);
    expect(useSyncStore.getState().isSyncing).toBe(false);
  });
});
