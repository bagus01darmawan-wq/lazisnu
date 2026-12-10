/**
 * Notifikasi push (FCM) — fondasi T11.
 *
 * Semua akses ke modul messaging lewat `require` di dalam try/catch, meniru
 * `config/crashlytics.ts`: build staging bisa berjalan tanpa konfigurasi
 * Firebase default, dan meng-import modul di level atas akan menginisialisasi
 * Firebase lebih awal sehingga penanganan error aplikasi tidak sempat jalan.
 */
import {getApps} from '@react-native-firebase/app';
import {PermissionsAndroid, Platform} from 'react-native';
import {c1Service, getToken as getAccessToken} from '../api';

type RemoteMessageLike = {data?: Record<string, string>};

/**
 * Hanya bagian API yang dipakai, dideklarasikan sendiri — supaya berkas ini
 * tidak bergantung pada tipe internal paket messaging.
 */
type MessagingSdk = {
  getMessaging: () => unknown;
  requestPermission: (messaging: unknown) => Promise<number>;
  getToken: (messaging: unknown) => Promise<string>;
  onTokenRefresh: (messaging: unknown, cb: (token: string) => void) => () => void;
  onNotificationOpenedApp: (
    messaging: unknown,
    cb: (message: RemoteMessageLike) => void,
  ) => () => void;
  getInitialNotification: (messaging: unknown) => Promise<RemoteMessageLike | null>;
  onMessage: (messaging: unknown, cb: (message: RemoteMessageLike) => void) => () => void;
  AuthorizationStatus: {AUTHORIZED: number; PROVISIONAL: number};
};

function loadSdk(): {sdk: MessagingSdk; messaging: unknown} | null {
  if (!getApps().some(app => app.name === '[DEFAULT]')) {
    return null;
  }
  const sdk = require('@react-native-firebase/messaging') as MessagingSdk;
  return {sdk, messaging: sdk.getMessaging()};
}

async function canRegisterPush({
  sdk,
  messaging,
}: NonNullable<ReturnType<typeof loadSdk>>): Promise<boolean> {
  if (Platform.OS === 'android') {
    if (Number(Platform.Version) < 33) {
      return true;
    }
    // Firebase requestPermission() tidak meminta izin runtime di Android.
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    return (
      (await PermissionsAndroid.check(permission)) ||
      (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED
    );
  }
  const status = await sdk.requestPermission(messaging);
  return (
    status === sdk.AuthorizationStatus.AUTHORIZED || status === sdk.AuthorizationStatus.PROVISIONAL
  );
}

let tokenRefreshUnsubscribe: (() => void) | null = null;
let lastAttemptedToken: string | null = null;
let registrationEpoch = 0;
let writes: Promise<void> = Promise.resolve();

function enqueueWrite(work: () => Promise<unknown>): Promise<void> {
  const next = writes.then(work).then(() => undefined);
  writes = next.catch(() => undefined);
  return next;
}

export function stopPushRegistration(): void {
  registrationEpoch += 1;
  tokenRefreshUnsubscribe?.();
  tokenRefreshUnsubscribe = null;
  lastAttemptedToken = null;
}

async function bindToken(token: string, epoch: number): Promise<void> {
  const accessToken = await getAccessToken();
  if (!token || !accessToken || registrationEpoch !== epoch) {
    return;
  }
  await enqueueWrite(async () => {
    if (registrationEpoch !== epoch) {
      return;
    }
    // Track an attempted write too: a timeout cannot prove the server did
    // not receive the request. Revocation is constrained by token and user.
    lastAttemptedToken = token;
    await c1Service.saveDeviceToken(token, accessToken);
  });
}

/** Stop future writes immediately, then release the known binding best effort. */
export async function unregisterPushToken(): Promise<void> {
  const token = lastAttemptedToken;
  stopPushRegistration();
  if (!token) {
    return;
  }
  const accessToken = await getAccessToken();
  if (accessToken) {
    await enqueueWrite(() => c1Service.removeDeviceToken(token, accessToken));
  }
}

/**
 * Minta izin notifikasi, ambil token FCM, lalu kirim ke server
 * (`POST /mobile/device-token`). Notifikasi staf tidak beralih ke WhatsApp.
 *
 * Aman dipanggil berulang: token didaftarkan ulang, listener hanya sekali.
 */
export async function registerPushToken(): Promise<void> {
  const epoch = registrationEpoch;
  try {
    const ctx = loadSdk();
    if (!ctx) {
      return;
    }
    const authorized = await canRegisterPush(ctx);
    if (registrationEpoch !== epoch) {
      return;
    }
    if (!authorized) {
      await unregisterPushToken();
      return;
    }
    const {sdk, messaging} = ctx;
    const token = await sdk.getToken(messaging);
    if (token && registrationEpoch === epoch) {
      await bindToken(token, epoch);
    }
    if (registrationEpoch === epoch && !tokenRefreshUnsubscribe) {
      tokenRefreshUnsubscribe = sdk.onTokenRefresh(messaging, next => {
        if (registrationEpoch === epoch) {
          bindToken(next, epoch).catch(() => undefined);
        }
      });
    }
  } catch {
    console.warn('[Push] Registrasi token gagal.');
  }
}

/** Template backend yang berarti "berita acara siap" (lihat notifications.ts). */
const BA_READY_TEMPLATES = ['BA_SIAP', 'PPK_FINAL'];

function isBaReadyForUser(message: RemoteMessageLike | null, userId: string): boolean {
  const template = message?.data?.template;
  return (
    message?.data?.recipient_user_id === userId &&
    !!template &&
    BA_READY_TEMPLATES.includes(template)
  );
}

/**
 * Ketukan notifikasi → buka halaman Setoran. Menangani dua keadaan: aplikasi
 * di latar belakang (`onNotificationOpenedApp`) dan aplikasi benar-benar mati
 * (`getInitialNotification`, dipanggil sekali saat start).
 */
export function attachPushNavigation(onOpenSetoran: () => void, userId: string): () => void {
  try {
    const ctx = loadSdk();
    if (!ctx) {
      return () => undefined;
    }
    const {sdk, messaging} = ctx;
    let active = true;
    const offOpened = sdk.onNotificationOpenedApp(messaging, message => {
      if (active && isBaReadyForUser(message, userId)) {
        onOpenSetoran();
      }
    });
    sdk
      .getInitialNotification(messaging)
      .then(message => {
        if (active && isBaReadyForUser(message, userId)) {
          onOpenSetoran();
        }
      })
      .catch(() => undefined);
    // Foreground: aplikasi sedang terbuka, sistem tidak menampilkan notifikasi.
    const offMessage = sdk.onMessage(messaging, () => undefined);
    return () => {
      active = false;
      offOpened();
      offMessage();
    };
  } catch (error) {
    console.warn('[Push] Pemasangan handler gagal:', error);
    return () => undefined;
  }
}
