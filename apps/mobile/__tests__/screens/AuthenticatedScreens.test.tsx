import React from 'react';
import renderer, {act} from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockFetchDashboard = jest.fn();
const mockCheckStatus = jest.fn();
const mockFetchTasks = jest.fn();
const mockFetchStats = jest.fn();
const mockFetchCollections = jest.fn();
const mockCheckUpdates = jest.fn();
const mockRefreshPeriod = jest.fn().mockResolvedValue(undefined);

const mockPeriodState = {
  context: {
    current_period: {year: 2026, month: 11},
    display_period: {year: 2026, month: 10},
    display_reason: 'PPK_DRAFT',
    unsettled: [],
  },
  isLoading: false,
  refresh: mockRefreshPeriod,
  reset: jest.fn(),
};

const mockTask = {
  id: 'assignment-1',
  can_id: 'can-1',
  qr_code: 'LAZ-PNG-25-00001',
  owner_name: 'Ibu Siti Aminah',
  owner_whatsapp: '081234567890',
  owner_address: 'Dukuh Krajan, Paninggaran',
  address: 'Dukuh Krajan, Paninggaran',
  period: 'Juli 2026',
  status: 'ACTIVE',
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: mockGoBack}),
  // Layar kini memakai useIsFocused (kamera) dan useFocusEffect (refetch tab).
  // useFocusEffect ditiru dengan semantik mount lama (useEffect sekali) agar
  // perilaku tes sama seperti sebelum perbaikan refetch-on-focus.
  useIsFocused: () => true,
  useFocusEffect: (mockCallback: () => void) => {
    const mockUseEffect = require('react').useEffect;
    mockUseEffect(mockCallback, []);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, right: 0, bottom: 0, left: 0}),
}));

jest.mock('react-native-linear-gradient', () => {
  const {View} = require('react-native');
  return View;
});

// Mock react-native-reanimated disediakan global di jest.setup.js (Proxy
// fallback, lengkap untuk RNGH GestureDetector + draggable-flatlist).

jest.mock('../../src/stores', () => ({
  useAuthStore: Object.assign(
    (selector?: (state: any) => unknown) => {
      const state = {
        user: {
          id: 'user-1',
          full_name: 'Ahmad Petugas',
          phone: '081234567892',
          role: 'PETUGAS',
          is_active: true,
        },
        logout: jest.fn(),
      };
      return selector ? selector(state) : state;
    },
    {getState: () => ({user: {id: 'user-1'}})},
  ),
  useDashboardStore: () => ({
    todayStats: {collected: 4, remaining: 6, total_nominal: 450000},
    pendingTasks: [mockTask],
    fetchDashboard: mockFetchDashboard,
    isLoading: false,
    error: null,
  }),
  useSyncStore: () => ({
    pendingCount: 0,
    permanentFailedCount: 0,
    pendingCorrectionsCount: 0,
    failedCorrectionsCount: 0,
    pendingActionsCount: 0,
    failedActionsCount: 0,
    checkStatus: mockCheckStatus,
    clearFailed: jest.fn(),
  }),
  useTasksStore: () => ({
    tasks: [mockTask],
    fetchTasks: mockFetchTasks,
    fetchStats: mockFetchStats,
    loadMore: jest.fn(),
    isLoading: false,
    error: null,
    page: 1,
    totalPages: 1,
    activeCount: 6,
    completedCount: 4,
    totalCount: 10,
    setStats: jest.fn(),
  }),
  useUpdateStore: () => ({
    checkManually: mockCheckUpdates,
  }),
  usePeriodStore: Object.assign(
    (selector?: (state: any) => unknown) =>
      selector ? selector(mockPeriodState) : mockPeriodState,
    {getState: () => mockPeriodState},
  ),
  useCollectionsStore: Object.assign(
    () => ({
      collections: [
        {
          id: 'collection-1',
          nominal: 125000,
          collected_at: '2026-07-05T10:00:00.000Z',
          period: '2026-10',
          sync_status: 'COMPLETED',
          can: {
            qr_code: mockTask.qr_code,
            owner_name: mockTask.owner_name,
            owner_address: mockTask.owner_address,
          },
        },
      ],
      fetchCollections: mockFetchCollections,
      loadMore: jest.fn(),
      isLoading: false,
      error: null,
      page: 1,
      totalPages: 1,
      total: 1,
    }),
    {
      getState: () => ({
        collections: [
          {
            id: 'collection-1',
            nominal: 125000,
            collected_at: '2026-07-05T10:00:00.000Z',
            period: '2026-10',
            sync_status: 'COMPLETED',
          },
        ],
      }),
    },
  ),
  useCollectionStore: () => ({
    submitCollection: jest.fn(),
    isSubmitting: false,
    reset: jest.fn(),
  }),
}));

jest.mock('../../src/services/api', () => ({
  __esModule: true,
  tasksService: {
    getTasks: jest.fn(() =>
      Promise.resolve({
        success: true,
        data: {pagination: {total: 1}},
      }),
    ),
  },
  default: {
    collection: {resubmitCollection: jest.fn()},
  },
  collectionService: {
    getVisits: jest.fn().mockResolvedValue({success: true, data: {items: []}}),
  },
  // C1-T9: Dashboard memuat info periode (chip toleransi + countdown).
  c1Service: {
    getPeriodInfo: jest.fn().mockResolvedValue({success: true, data: null}),
    // Halaman Profil hanya memanggil ini untuk peran manager; mock ini menjaga
    // tes tetap utuh bila perannya kelak diubah dari PETUGAS.
    getBranchSubmissions: jest.fn().mockResolvedValue({success: true, data: []}),
  },
}));

import {GestureHandlerRootView} from 'react-native-gesture-handler';
import DashboardScreen from '../../src/screens/DashboardScreen';
import TasksScreen from '../../src/screens/TasksScreen';
import HistoryScreen from '../../src/screens/HistoryScreen';
import ProfileScreen from '../../src/screens/ProfileScreen';
import CollectionScreen from '../../src/screens/CollectionScreen';
import {initializeOfflineStorage, getOfflineStorage} from '../../src/services/offline/mmkv';

const mountedTrees = new Set<renderer.ReactTestRenderer>();

const render = async (element: React.ReactElement) => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    // RNGH 3.x menegakkan GestureDetector wajib di dalam
    // GestureHandlerRootView (TasksScreen memakai draggable-flatlist) —
    // bungkus seperti yang dilakukan App.tsx.
    tree = renderer.create(
      // eslint-disable-next-line react-native/no-inline-styles
      <GestureHandlerRootView style={{flex: 1}}>{element}</GestureHandlerRootView>,
    );
    await Promise.resolve();
  });
  mountedTrees.add(tree);
  return tree;
};

describe('authenticated screen render smoke tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    initializeOfflineStorage('authenticated-screen-test-key');
    getOfflineStorage().clearAll();
  });

  afterEach(() => {
    act(() => {
      mountedTrees.forEach(tree => tree.unmount());
    });
    mountedTrees.clear();
  });

  it('renders DashboardScreen with representative data', async () => {
    const tree = await render(<DashboardScreen />);
    expect(tree.toJSON()).not.toBeNull();
    expect(mockFetchDashboard).toHaveBeenCalled();
  });

  it('renders TasksScreen with an active task', async () => {
    const tree = await render(<TasksScreen />);
    expect(tree.toJSON()).not.toBeNull();
    expect(mockFetchTasks).toHaveBeenCalled();
  });

  it('renders HistoryScreen with a completed collection', async () => {
    const tree = await render(<HistoryScreen />);
    expect(tree.toJSON()).not.toBeNull();
    expect(mockFetchCollections).toHaveBeenCalled();
  });

  it('renders ProfileScreen using authenticated user data', async () => {
    const tree = await render(<ProfileScreen />);
    expect(tree.toJSON()).not.toBeNull();
  });

  it('renders CollectionScreen with a scanned task', async () => {
    const navigation = {navigate: mockNavigate, goBack: mockGoBack} as any;
    const route = {params: {task: mockTask}} as any;
    expect(
      (await render(<CollectionScreen navigation={navigation} route={route} />)).toJSON(),
    ).not.toBeNull();
  });
});
