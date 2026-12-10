import type {registerPushToken} from '../pushNotifications';

const mockCheck = jest.fn();
const mockRequest = jest.fn();
const mockGetApps = jest.fn();
const mockGetToken = jest.fn();
const mockFirebaseRequestPermission = jest.fn();
const mockOnTokenRefresh = jest.fn();
const mockSaveDeviceToken = jest.fn();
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
}));
jest.mock('../../api', () => ({
  c1Service: {saveDeviceToken: (...args: unknown[]) => mockSaveDeviceToken(...args)},
}));

let register: typeof registerPushToken;
const permission = 'android.permission.POST_NOTIFICATIONS';

beforeEach(() => {
  jest.resetAllMocks();
  mockAndroidVersion = 33;
  mockCheck.mockResolvedValue(false);
  mockGetApps.mockReturnValue([{name: '[DEFAULT]'}]);
  mockGetToken.mockResolvedValue('fixture-token');
  mockRequest.mockResolvedValue('granted');
  mockOnTokenRefresh.mockReturnValue(mockUnsubscribe);
  jest.isolateModules(() => {
    register = require('../pushNotifications').registerPushToken;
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
  expect(mockSaveDeviceToken).toHaveBeenCalledWith('fixture-token');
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
  expect(mockSaveDeviceToken).toHaveBeenCalledTimes(1);
});

test('Android 12 registers normally without an unsupported runtime request', async () => {
  mockAndroidVersion = 32;

  await register();

  expect(mockCheck).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockSaveDeviceToken).toHaveBeenCalledWith('fixture-token');
});

test('a build without Firebase does not prompt or register a token', async () => {
  mockGetApps.mockReturnValue([]);

  await register();

  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockGetToken).not.toHaveBeenCalled();
  expect(mockSaveDeviceToken).not.toHaveBeenCalled();
});
