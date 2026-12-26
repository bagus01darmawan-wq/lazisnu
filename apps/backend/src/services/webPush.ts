/**
 * Batch 12 — pengirim Web Push (VAPID) untuk PWA.
 *
 * - Endpoint divalidasi ketat (HTTPS, host publik, tanpa IP literal/privat)
 *   agar tidak bisa disalahgunakan sebagai SSRF.
 * - Kunci p256dh (65 byte) dan auth (16 byte) dinormalisasi ke base64url.
 * - Pengiriman tidak pernah melempar; status 404/410 dikembalikan sebagai
 *   `gone` agar pemanggil dapat menghapus langganan mati.
 */
import * as webPush from 'web-push';
import { config } from '../config/env';
import { Errors } from '../utils/errorCatalog';
import { getErrorMessage } from '../utils/error-guards';

const VAPID_DEFAULT_SUBJECT = 'mailto:admin@lazisnu.local';
const MAX_ENDPOINT_LENGTH = 2048;
const P256DH_BYTES = 65;
const AUTH_BYTES = 16;
const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];

export interface WebPushConfigResponse {
  enabled: boolean;
  public_key: string | null;
}

export interface NormalizedWebPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  data: Record<string, string>;
}

export interface WebPushSendResult {
  success: boolean;
  statusCode?: number;
  gone?: boolean;
  error?: string;
}

function vapidCredentials(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = config.VAPID_PUBLIC_KEY?.trim();
  const privateKey = config.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    subject: config.VAPID_SUBJECT?.trim() || VAPID_DEFAULT_SUBJECT,
  };
}

export function getWebPushConfig(): WebPushConfigResponse {
  const credentials = vapidCredentials();
  return credentials
    ? { enabled: true, public_key: credentials.publicKey }
    : { enabled: false, public_key: null };
}

function isIpLiteral(hostname: string): boolean {
  if (hostname.startsWith('[') || hostname.includes(':')) return true;
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname);
}

export function normalizePushEndpoint(value: string): string {
  const endpoint = (value ?? '').trim();
  if (!endpoint || endpoint.length > MAX_ENDPOINT_LENGTH) {
    throw Errors.VALIDATION_ERROR('endpoint langganan push tidak valid.');
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw Errors.VALIDATION_ERROR('endpoint langganan push tidak valid.');
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw Errors.VALIDATION_ERROR('endpoint langganan push harus HTTPS.');
  }
  if (url.port && url.port !== '443') {
    throw Errors.VALIDATION_ERROR('port endpoint langganan push tidak diizinkan.');
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || !hostname.includes('.') || hostname === 'localhost'
    || PRIVATE_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
    || isIpLiteral(hostname)) {
    throw Errors.VALIDATION_ERROR('host endpoint langganan push tidak diizinkan.');
  }
  return endpoint;
}

function normalizeKey(value: string, expectedBytes: number, label: string): string {
  const raw = (value ?? '').trim();
  if (!raw || raw.length > 255 || !/^[A-Za-z0-9_-]+={0,2}$/.test(raw)) {
    throw Errors.VALIDATION_ERROR(`Kunci ${label} langganan push tidak valid.`);
  }
  const unpadded = raw.replace(/=+$/, '');
  if (Buffer.from(unpadded, 'base64url').length !== expectedBytes) {
    throw Errors.VALIDATION_ERROR(`Kunci ${label} langganan push tidak valid.`);
  }
  return unpadded;
}

export function normalizeWebPushSubscription(input: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): NormalizedWebPushSubscription {
  return {
    endpoint: normalizePushEndpoint(input.endpoint),
    p256dh: normalizeKey(input.keys.p256dh, P256DH_BYTES, 'p256dh'),
    auth: normalizeKey(input.keys.auth, AUTH_BYTES, 'auth'),
  };
}

function statusCodeOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object' || !('statusCode' in error)) return undefined;
  const value = (error as { statusCode?: unknown }).statusCode;
  return typeof value === 'number' ? value : undefined;
}

export async function sendWebPushToSubscription(
  subscription: { endpoint: string; p256dh: string; auth: string },
  payload: WebPushPayload,
): Promise<WebPushSendResult> {
  const credentials = vapidCredentials();
  if (!credentials) {
    return { success: false, error: 'Web Push tidak dikonfigurasi' };
  }
  try {
    webPush.setVapidDetails(credentials.subject, credentials.publicKey, credentials.privateKey);
    await webPush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify(payload),
      { TTL: 86_400, urgency: 'high' },
    );
    return { success: true };
  } catch (error: unknown) {
    const statusCode = statusCodeOf(error);
    return {
      success: false,
      statusCode,
      gone: statusCode === 404 || statusCode === 410,
      error: getErrorMessage(error, 'Gagal kirim Web Push'),
    };
  }
}
