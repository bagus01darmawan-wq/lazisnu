import type {
  attachPushNavigation,
  registerPushToken,
  stopPushRegistration,
  unregisterPushToken,
} from '../pushNotifications';

const mockCheck = jest.fn();
const mockRequest = jest.fn();
const mockGetApps = jest.fn();
const mockGetToken = jest.fn();
const mockFirebaseRequestPermission = jest.fn();
const mockOnTokenRefresh = jest.fn();
const mockSaveDeviceToken = jest.fn();
const mockRemoveDeviceToken = jest.fn();
const mockAccessToken = jest.fn();
const mockOpened = jest.fn();
const mockUnsubscribe = jest.fn();
let mockAndroidVersion = 33;

jest.mock('react-native', () => ({
  Platform: {
    OS: 'android',
    get Version() {
      return mockAndroidVersion;
    },
  },
  PermissionsAndroid: {
    PERMISSIONS: {POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS'},
    RESULTS: {GRANTED: 'granted'},
    check: (...args: unknown[]) => mockCheck(...args),
    request: (...args: unknown[]) => mockRequest(...args),
  },
}));

jest.mock('@react-native-firebase/app', () => ({getApps: () => mockGetApps()}));
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: () => 'fixture-messaging',
  getToken: (...args: unknown[]) => mockGetToken(...args),
  requestPermission: (...args: unknown[]) => mockFirebaseRequestPermission(...args),
  onTokenRefresh: (...args: unknown[]) => mockOnTokenRefresh(...args),
  onNotificationOpenedApp: (...args: unknown[]) => mockOpened(...args),
  getInitialNotification: () => Promise.resolve(null),
  onMessage: () => mockUnsubscribe,
}));
jest.mock('../../api', () => ({
  getToken: () => mockAccessToken(),
  c1Service: {
    saveDeviceToken: (...args: unknown[]) => mockSaveDeviceToken(...args),
    removeDeviceToken: (...args: unknown[]) => mockRemoveDeviceToken(...args),
  },
}));

let register: typeof registerPushToken;
let unregister: typeof unregisterPushToken;
let stop: typeof stopPushRegistration;
let attach: typeof attachPushNavigation;
const permission = 'android.permission.POST_NOTIFICATIONS';

beforeEach(() => {
  jest.resetAllMocks();
  mockAndroidVersion = 33;
  mockCheck.mockResolvedValue(false);
  mockGetApps.mockReturnValue([{name: '[DEFAULT]'}]);
  mockGetToken.mockResolvedValue('fixture-token');
  mockRequest.mockResolvedValue('granted');
  mockOnTokenRefresh.mockReturnValue(mockUnsubscribe);
  mockOpened.mockReturnValue(mockUnsubscribe);
  mockAccessToken.mockResolvedValue('fixture-access-a');
  jest.isolateModules(() => {
    const service = require('../pushNotifications');
    register = service.registerPushToken;
    unregister = service.unregisterPushToken;
    stop = service.stopPushRegistration;
    attach = service.attachPushNavigation;
  });
});

test('Android 13+ requests system permission before registering an FCM token', async () => {
  await register();

  expect(mockCheck).toHaveBeenCalledWith(permission);
  expect(mockRequest).toHaveBeenCalledWith(permission);
  expect(mockFirebaseRequestPermission).not.toHaveBeenCalled();
  expect(mockGetToken).toHaveBeenCalledWith('fixture-messaging');
  expect(mockRequest.mock.invocationCallOrder[0]).toBeLessThan(
    mockGetToken.mock.invocationCallOrder[0] ?? 0,
  );
  expect(mockSaveDeviceToken).toHaveBeenCalledWith('fixture-token', 'fixture-access-a');
  expect(mockOnTokenRefresh).toHaveBeenCalledTimes(1);
});

test.each(['denied', 'never_ask_again'])(
  'Android permission %s does not register a token',
  async result => {
    mockRequest.mockResolvedValue(result);

    await register();

    expect(mockGetToken).not.toHaveBeenCalled();
    expect(mockSaveDeviceToken).not.toHaveBeenCalled();
    expect(mockOnTokenRefresh).not.toHaveBeenCalled();
  },
);

test('an already granted permission does not reopen the prompt or add another listener', async () => {
  mockCheck.mockResolvedValue(true);

  await register();
  await register();

  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockSaveDeviceToken).toHaveBeenCalledTimes(2);
  expect(mockOnTokenRefresh).toHaveBeenCalledTimes(1);
});

test('permission denial on a later registration detaches the previous refresh listener', async () => {
  await register();
  mockRequest.mockResolvedValue('denied');

  await register();

  expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  expect(mockRemoveDeviceToken).toHaveBeenCalledWith('fixture-token', 'fixture-access-a');
  expect(mockSaveDeviceToken).toHaveBeenCalledTimes(1);
});

test('Android 12 registers normally without an unsupported runtime request', async () => {
  mockAndroidVersion = 32;

  await register();

  expect(mockCheck).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockSaveDeviceToken).toHaveBeenCalledWith('fixture-token', 'fixture-access-a');
});

test('a build without Firebase does not prompt or register a token', async () => {
  mockGetApps.mockReturnValue([]);

  await register();

  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockGetToken).not.toHaveBeenCalled();
  expect(mockSaveDeviceToken).not.toHaveBeenCalled();
});

test('logout releases after the in-flight registration and ignores old refresh callbacks', async () => {
  let finishSave!: () => void;
  let startedSave!: () => void;
  const started = new Promise<void>(resolve => {
    startedSave = resolve;
  });
  mockSaveDeviceToken.mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        finishSave = resolve;
        startedSave();
      }),
  );

  const registration = register();
  await started;
  const logout = unregister();
  expect(mockRemoveDeviceToken).not.toHaveBeenCalled();
  finishSave();
  await Promise.all([registration, logout]);
  expect(mockRemoveDeviceToken).toHaveBeenCalledWith('fixture-token', 'fixture-access-a');
  expect(mockOnTokenRefresh).not.toHaveBeenCalled();

  await register();
  const previousRefresh = mockOnTokenRefresh.mock.calls[0]?.[1];
  mockRemoveDeviceToken.mockResolvedValue(false); // offline / cannot attest to release
  await unregister();
  mockAccessToken.mockResolvedValue('fixture-access-b');
  await register();
  previousRefresh('stale-token');

  expect(mockSaveDeviceToken).toHaveBeenLastCalledWith('fixture-token', 'fixture-access-b');
  expect(mockSaveDeviceToken).toHaveBeenCalledTimes(3);
});

test('logout during the Android permission prompt never writes for the old account', async () => {
  let grant!: (result: string) => void;
  let prompted!: () => void;
  const waiting = new Promise<void>(resolve => {
    prompted = resolve;
  });
  mockRequest.mockImplementationOnce(
    () =>
      new Promise<string>(resolve => {
        grant = resolve;
        prompted();
      }),
  );

  const registration = register();
  await waiting;
  stop();
  mockAccessToken.mockResolvedValue('fixture-access-b');
  grant('granted');
  await registration;

  expect(mockGetToken).not.toHaveBeenCalled();
  expect(mockSaveDeviceToken).not.toHaveBeenCalled();
  expect(mockOnTokenRefresh).not.toHaveBeenCalled();
});

test('a tap only opens Setoran for the intended account while its handler is active', () => {
  const open = jest.fn();
  const detach = attach(open, 'fixture-account-b');
  const onTap = mockOpened.mock.calls[0]?.[1];

  onTap({data: {template: 'BA_SIAP', recipient_user_id: 'fixture-account-a'}});
  onTap({data: {template: 'BA_SIAP'}});
  expect(open).not.toHaveBeenCalled();

  onTap({data: {template: 'BA_SIAP', recipient_user_id: 'fixture-account-b'}});
  expect(open).toHaveBeenCalledTimes(1);
  detach();
  onTap({data: {template: 'BA_SIAP', recipient_user_id: 'fixture-account-b'}});
  expect(open).toHaveBeenCalledTimes(1);
});
