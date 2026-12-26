import { api } from './api.ts';
import type { PushConfig, PushSubscriptionPayload } from './api.ts';
import type { PwaRole } from './domain.ts';
import { pageForRole } from './navigation.ts';
import type { PwaPage } from './navigation.ts';

export const notifTemplates = [
  'TUGAS_DIGENERATE',
  'APPROVE_DIMINTA',
  'APPROVE_ESKALASI',
  'PENGINGAT_H3',
  'MENDEKATI_KUNCI',
  'PPK_FINAL',
  'REOPEN',
  'SELISIH_BESAR',
  'BA_SIAP',
] as const;
export type NotifTemplateName = (typeof notifTemplates)[number];

export interface NotificationPayload {
  template: NotifTemplateName;
  entity?: string;
  recipient_user_id?: string;
}

function isNotifTemplate(value: unknown): value is NotifTemplateName {
  return typeof value === 'string' && (notifTemplates as readonly string[]).includes(value);
}

function shortString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : undefined;
}

export function notificationPayloadFrom(value: unknown): NotificationPayload | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const nested = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
    ? raw.data as Record<string, unknown> : raw;
  if (!isNotifTemplate(nested.template)) return null;
  const payload: NotificationPayload = { template: nested.template };
  const entity = shortString(nested.entity);
  const recipient = shortString(nested.recipient_user_id);
  if (entity) payload.entity = entity;
  if (recipient) payload.recipient_user_id = recipient;
  return payload;
}

export function notificationLaunchFromUrl(href: string): {
  payload: NotificationPayload | null;
  cleanUrl: string | null;
} {
  const url = new URL(href);
  const template = url.searchParams.get('notif_template');
  if (!template) return { payload: null, cleanUrl: null };
  const payload = notificationPayloadFrom({
    template,
    entity: url.searchParams.get('notif_entity') ?? undefined,
    recipient_user_id: url.searchParams.get('notif_recipient') ?? undefined,
  });
  url.searchParams.delete('notif_template');
  url.searchParams.delete('notif_entity');
  url.searchParams.delete('notif_recipient');
  return { payload, cleanUrl: url.pathname + url.search + url.hash };
}

export function consumeNotificationLaunch(): NotificationPayload | null {
  if (typeof window === 'undefined') return null;
  const result = notificationLaunchFromUrl(window.location.href);
  if (result.cleanUrl && typeof window.history?.replaceState === 'function') {
    window.history.replaceState(null, '', result.cleanUrl);
  }
  return result.payload;
}

export function notificationDestination(
  payload: NotificationPayload | null,
  role: PwaRole,
  activeUserId: string,
): PwaPage | null {
  if (!payload || !payload.recipient_user_id || payload.recipient_user_id !== activeUserId) return null;
  switch (payload.template) {
    case 'BA_SIAP':
    case 'PPK_FINAL': {
      const requested: PwaPage = role === 'PETUGAS'
        ? 'setoran'
        : role === 'STAF_KEUANGAN' ? 'laporan' : 'rekap';
      return pageForRole(role, requested);
    }
    case 'PENGINGAT_H3':
    case 'MENDEKATI_KUNCI':
      return pageForRole(role, 'setoran');
    case 'APPROVE_DIMINTA':
    case 'APPROVE_ESKALASI':
    case 'TUGAS_DIGENERATE':
      return pageForRole(role, 'persetujuan');
    case 'REOPEN':
      return pageForRole(role, role === 'PETUGAS' ? 'setoran' : 'rekap');
    case 'SELISIH_BESAR':
      return pageForRole(role, 'rekap');
    default:
      return null;
  }
}

export type PushSupport = 'ready' | 'unsupported' | 'ios-install-required';

export interface PushEnvironment {
  userAgent: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  displayModeStandalone?: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
}

export function isIosEnvironment(env: Pick<PushEnvironment, 'userAgent' | 'maxTouchPoints'>): boolean {
  const userAgent = env.userAgent || '';
  return /iPhone|iPad|iPod/i.test(userAgent)
    || (/Macintosh/i.test(userAgent) && (env.maxTouchPoints ?? 0) > 1);
}

export function pushSupport(env: PushEnvironment): PushSupport {
  if (isIosEnvironment(env) && !(env.standalone || env.displayModeStandalone)) {
    return 'ios-install-required';
  }
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return 'unsupported';
  return 'ready';
}

export function browserPushEnvironment(): PushEnvironment {
  if (typeof navigator === 'undefined') {
    return { userAgent: '', hasServiceWorker: false, hasPushManager: false, hasNotification: false };
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  const displayModeStandalone = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(display-mode: standalone)').matches
    : false;
  return {
    userAgent: typeof nav.userAgent === 'string' ? nav.userAgent : '',
    maxTouchPoints: typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0,
    standalone: nav.standalone === true,
    displayModeStandalone,
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: typeof globalThis !== 'undefined' && 'PushManager' in globalThis,
    hasNotification: typeof Notification !== 'undefined',
  };
}

export function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

export interface PushSubscriptionLike {
  endpoint: string;
  toJSON(): { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  unsubscribe(): Promise<boolean>;
}

export interface PushRegistrationLike {
  pushManager: {
    getSubscription(): Promise<PushSubscriptionLike | null>;
    subscribe(options: {
      userVisibleOnly: true;
      applicationServerKey: Uint8Array;
    }): Promise<PushSubscriptionLike>;
  };
}

export function subscriptionPayload(subscription: PushSubscriptionLike): PushSubscriptionPayload | null {
  try {
    const json = subscription.toJSON();
    const endpoint = typeof json?.endpoint === 'string' ? json.endpoint : subscription.endpoint;
    const p256dh = json?.keys?.p256dh;
    const auth = json?.keys?.auth;
    if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return null;
    if (typeof p256dh !== 'string' || !p256dh || typeof auth !== 'string' || !auth) return null;
    return { endpoint, keys: { p256dh, auth } };
  } catch {
    return null;
  }
}

export interface PushFlowDeps {
  environment: PushEnvironment;
  getRegistration: () => Promise<PushRegistrationLike | null>;
  getPermission: () => NotificationPermission;
  requestPermission: () => Promise<NotificationPermission>;
  saveSubscription: (account: string, payload: PushSubscriptionPayload) => Promise<unknown>;
  deleteSubscription: (account: string, endpoint: string) => Promise<unknown>;
}

export function defaultPushFlowDeps(): PushFlowDeps {
  const notification = typeof Notification !== 'undefined' ? Notification : undefined;
  return {
    environment: browserPushEnvironment(),
    getRegistration: async () => {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
      const registration = await navigator.serviceWorker.getRegistration();
      return (registration as unknown as PushRegistrationLike) ?? null;
    },
    getPermission: () => notification?.permission ?? 'default',
    requestPermission: async () => (notification ? notification.requestPermission() : 'denied'),
    saveSubscription: (account, payload) => api.savePushSubscription(account, payload),
    deleteSubscription: (account, endpoint) => api.deletePushSubscription(account, endpoint),
  };
}

export interface PushDeviceState {
  support: PushSupport;
  permission: NotificationPermission;
  subscribed: boolean;
}

export async function readPushDeviceState(deps: PushFlowDeps = defaultPushFlowDeps()): Promise<PushDeviceState> {
  const support = pushSupport(deps.environment);
  const permission = deps.getPermission();
  let subscribed = false;
  if (support === 'ready' && permission === 'granted') {
    try {
      const registration = await deps.getRegistration();
      subscribed = Boolean(await registration?.pushManager.getSubscription());
    } catch {
      subscribed = false;
    }
  }
  return { support, permission, subscribed };
}

export type PushActionResult =
  | { status: 'subscribed' }
  | { status: 'denied' }
  | { status: 'unsupported' }
  | { status: 'ios-install-required' }
  | { status: 'server-disabled' };

export async function enablePush(
  account: string,
  config: PushConfig,
  deps: PushFlowDeps = defaultPushFlowDeps(),
): Promise<PushActionResult> {
  if (!config.enabled || !config.public_key) return { status: 'server-disabled' };
  const support = pushSupport(deps.environment);
  if (support !== 'ready') return { status: support };
  let permission = deps.getPermission();
  if (permission === 'denied') return { status: 'denied' };
  if (permission !== 'granted') {
    permission = await deps.requestPermission();
    if (permission !== 'granted') return { status: 'denied' };
  }
  const registration = await deps.getRegistration();
  if (!registration) throw new Error('Layanan latar aplikasi belum siap. Muat ulang lalu coba lagi.');
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(config.public_key),
  });
  const payload = subscriptionPayload(subscription);
  if (!payload) {
    await subscription.unsubscribe().catch(() => false);
    throw new Error('Langganan notifikasi dari browser tidak lengkap.');
  }
  try {
    await deps.saveSubscription(account, payload);
  } catch (error) {
    await subscription.unsubscribe().catch(() => false);
    throw error;
  }
  return { status: 'subscribed' };
}

export async function disablePush(
  account: string,
  deps: PushFlowDeps = defaultPushFlowDeps(),
): Promise<{ removed: boolean; serverSynced: boolean }> {
  const registration = await deps.getRegistration();
  const subscription = await registration?.pushManager.getSubscription() ?? null;
  if (!subscription) return { removed: false, serverSynced: true };
  const payload = subscriptionPayload(subscription);
  let serverSynced = Boolean(payload);
  if (payload) {
    try {
      await deps.deleteSubscription(account, payload.endpoint);
    } catch {
      serverSynced = false;
    }
  }
  await subscription.unsubscribe();
  return { removed: true, serverSynced };
}

export async function releasePushSubscription(
  account: string,
  deps: PushFlowDeps = defaultPushFlowDeps(),
): Promise<void> {
  try {
    const registration = await deps.getRegistration();
    const subscription = await registration?.pushManager.getSubscription() ?? null;
    if (!subscription) return;
    const payload = subscriptionPayload(subscription);
    if (payload) {
      try {
        await deps.deleteSubscription(account, payload.endpoint);
      } catch {
        // Server masih bisa memangkas langganan mati saat pengiriman gagal 410.
      }
    }
    await subscription.unsubscribe().catch(() => false);
  } catch {
    // Pelepasan saat logout best-effort agar sesi tetap bisa keluar.
  }
}

export async function syncPushSubscription(
  account: string,
  deps: PushFlowDeps = defaultPushFlowDeps(),
): Promise<void> {
  try {
    if (pushSupport(deps.environment) !== 'ready') return;
    if (deps.getPermission() !== 'granted') return;
    const registration = await deps.getRegistration();
    const subscription = await registration?.pushManager.getSubscription() ?? null;
    if (!subscription) return;
    const payload = subscriptionPayload(subscription);
    if (!payload) return;
    await deps.saveSubscription(account, payload);
  } catch {
    // Sinkronisasi kepemilikan langganan best-effort.
  }
}
