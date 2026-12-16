import type { sendFCMToDevice } from '../fcm';

const params = { fcmToken: 'fixture-token', title: 'Uji', body: 'Fixture', data: { template: 'fixture' } };
const fixtureConfig = {
  FIREBASE_PROJECT_ID: 'fixture-project',
  FIREBASE_CLIENT_EMAIL: 'sender@example.invalid',
  FIREBASE_PRIVATE_KEY: 'fixture-first\\nfixture-last',
};
const mockConfig = { ...fixtureConfig };
const mockCert = jest.fn();
const mockGetApps = jest.fn();
const mockInitializeApp = jest.fn();
const mockGetMessaging = jest.fn();
const mockSend = jest.fn();

jest.mock('../../config/env', () => ({ config: mockConfig }));
jest.mock('firebase-admin/app', () => ({
  cert: (...args: unknown[]) => mockCert(...args),
  getApps: (...args: unknown[]) => mockGetApps(...args),
  initializeApp: (...args: unknown[]) => mockInitializeApp(...args),
}));
jest.mock('firebase-admin/messaging', () => ({
  getMessaging: (...args: unknown[]) => mockGetMessaging(...args),
}));

let send: typeof sendFCMToDevice;
const app = { name: 'lazisnu-fcm' };
const credential = { fixture: true };

beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(mockConfig, fixtureConfig);
  mockGetApps.mockReturnValue([{ name: '[DEFAULT]' }]);
  mockCert.mockReturnValue(credential);
  mockInitializeApp.mockReturnValue(app);
  mockGetMessaging.mockReturnValue({ send: mockSend });
  mockSend.mockResolvedValue('fixture-message-id');
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.isolateModules(() => {
    send = require('../fcm').sendFCMToDevice;
  });
});

afterEach(() => jest.restoreAllMocks());

test('initializes a dedicated modular FCM app once, even when a default app exists', async () => {
  await expect(send(params)).resolves.toEqual({ success: true, messageId: 'fixture-message-id' });
  await expect(send(params)).resolves.toEqual({ success: true, messageId: 'fixture-message-id' });

  expect(mockCert).toHaveBeenCalledWith({
    projectId: fixtureConfig.FIREBASE_PROJECT_ID,
    clientEmail: fixtureConfig.FIREBASE_CLIENT_EMAIL,
    privateKey: 'fixture-first\nfixture-last',
  });
  expect(mockInitializeApp).toHaveBeenCalledTimes(1);
  expect(mockInitializeApp).toHaveBeenCalledWith({ credential }, app.name);
  expect(mockGetMessaging).toHaveBeenCalledWith(app);
  expect(mockSend).toHaveBeenCalledWith({
    token: params.fcmToken,
    notification: { title: params.title, body: params.body },
    data: params.data,
    android: { priority: 'high', notification: { channelId: 'lazisnu_default', sound: 'default' } },
  });
  expect(mockSend).toHaveBeenCalledTimes(2);
});

test('reuses the already initialized named app without replacing it', async () => {
  mockGetApps.mockReturnValue([{ name: '[DEFAULT]' }, app]);
  await expect(send(params)).resolves.toMatchObject({ success: true });
  expect(mockCert).not.toHaveBeenCalled();
  expect(mockInitializeApp).not.toHaveBeenCalled();
  expect(mockGetMessaging).toHaveBeenCalledWith(app);
});

test('missing credentials disable push without initializing Firebase', async () => {
  mockConfig.FIREBASE_PRIVATE_KEY = '';
  await expect(send(params)).resolves.toMatchObject({ success: false });
  expect(mockCert).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});

test('an initialization error does not log credential details or send', async () => {
  mockCert.mockImplementation(() => { throw new Error('credential-fixture-sensitive'); });
  await expect(send(params)).resolves.toEqual({ success: false, error: 'FCM tidak dikonfigurasi' });
  expect(console.error).toHaveBeenCalledWith('❌ [FCM] Gagal inisialisasi Firebase.');
  expect(mockSend).not.toHaveBeenCalled();
});
