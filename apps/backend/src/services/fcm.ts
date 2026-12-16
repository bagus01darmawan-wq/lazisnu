// Firebase Cloud Messaging (FCM) Service
// Mengirim push notification ke device petugas

import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { config } from '../config/env';
import { getErrorMessage } from '../utils/error-guards';

const FCM_APP_NAME = 'lazisnu-fcm';
let firebaseMessaging: Messaging | null = null;

/** Use Firebase Admin's modular API; initialization is still lazy. */
function getFirebaseMessaging(): Messaging | null {
  if (firebaseMessaging) return firebaseMessaging;

  if (!config.FIREBASE_PROJECT_ID || !config.FIREBASE_PRIVATE_KEY || !config.FIREBASE_CLIENT_EMAIL) {
    console.warn('⚠️ [FCM] Firebase credentials tidak dikonfigurasi. Push notification dinonaktifkan.');
    return null;
  }

  try {
    const app = getApps().find((entry) => entry.name === FCM_APP_NAME) ?? initializeApp({
      credential: cert({
        projectId: config.FIREBASE_PROJECT_ID,
        privateKey: config.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        clientEmail: config.FIREBASE_CLIENT_EMAIL,
      }),
    }, FCM_APP_NAME);
    firebaseMessaging = getMessaging(app);
    console.log('✅ [FCM] Firebase Admin SDK berhasil diinisialisasi.');
    return firebaseMessaging;
  } catch {
    console.error('❌ [FCM] Gagal inisialisasi Firebase.');
    return null;
  }
}

/**
 * Kirim notifikasi ke satu device via FCM token
 */
export async function sendFCMToDevice(params: {
  fcmToken: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const messaging = getFirebaseMessaging();
  if (!messaging) {
    return { success: false, error: 'FCM tidak dikonfigurasi' };
  }

  try {
    const message = {
      token: params.fcmToken,
      notification: {
        title: params.title,
        body: params.body,
      },
      data: params.data || {},
      android: {
        priority: 'high' as const,
        notification: {
          channelId: 'lazisnu_default',
          sound: 'default',
        },
      },
    };

    const messageId = await messaging.send(message);
    return { success: true, messageId };
  } catch (err: unknown) {
    const message = getErrorMessage(err, 'Gagal kirim notifikasi');
    console.error('[FCM] Gagal kirim notifikasi:', message);
    return { success: false, error: message };
  }
}

/**
 * Kirim notifikasi penugasan baru ke petugas
 */
export async function sendAssignmentNotification(params: {
  fcmToken: string;
  officerName: string;
  canCount: number;
  month: number;
  year: number;
}): Promise<{ success: boolean; error?: string }> {
  const monthNames = [
    '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  return sendFCMToDevice({
    fcmToken: params.fcmToken,
    title: '📋 Penugasan Baru',
    body: `${params.officerName}, Anda memiliki ${params.canCount} tugas baru untuk bulan ${monthNames[params.month]} ${params.year}.`,
    data: {
      type: 'NEW_ASSIGNMENT',
      month: params.month.toString(),
      year: params.year.toString(),
    },
  });
}
