import 'react-native-get-random-values';
import {getOfflineStorage} from './mmkv';
import {CanCondition, CanPhysicalConditionValue} from '@lazisnu/shared-types';

/**
 * Menghasilkan ID unik transaksi offline menggunakan generator acak kriptografis.
 * Memenuhi standar OWASP MASVS-CRYPTO.
 */
export function generateOfflineId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    // Idempotency key transaksi finansial TIDAK boleh diam-diam mundur ke RNG
    // yang bisa diprediksi (standar Bab 2.2) — gagal keras lebih aman daripada salah.
    throw new Error('crypto.getRandomValues tidak tersedia untuk generateOfflineId');
  }
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `local-${Date.now().toString(36)}-${hex}`;
}

export const getOfficerSuffix = (): string => {
  try {
    const {useAuthStore} = require('../../stores/useAuthStore');
    const userId = useAuthStore.getState().user?.id;
    return userId ? `_${userId}` : '';
  } catch {
    return '';
  }
};

const getQueueKey = () => `collection_queue${getOfficerSuffix()}`;
const getFailedQueueKey = () => `collection_queue_failed${getOfficerSuffix()}`;
const getSchemaVersionKey = () => `offline_queue_schema_version${getOfficerSuffix()}`;
/** v6 (2026-11-19): identitas payload yang dibekukan tepat sebelum request. */
const CURRENT_SCHEMA_VERSION = 6;

type QueueChangeListener = () => void;
const queueChangeListeners = new Set<QueueChangeListener>();

function notifyQueueChanged(): void {
  for (const listener of queueChangeListeners) {
    listener();
  }
}

export interface QueuedCollection {
  offline_id: string;
  assignment_id: string;
  can_id: string;
  nominal: number;
  collected_at: string;
  /** Periode assignment ("YYYY-MM") — durabel walau cache tugas hilang. */
  period?: string;
  latitude?: number;
  longitude?: number;
  /** Kondisi fisik eksplisit — sumber kebenaran antrean skema v3. */
  physical_condition: CanPhysicalConditionValue;
  /** @deprecated Alias legacy; selalu konsisten dengan physical_condition. */
  condition: CanCondition.AKTIF | CanCondition.RUSAK | CanCondition.HILANG;
  /** ISI menandai jalur kunjungan NON_AKTIF, bukan submit ordinary. */
  visit_outcome?: 'ISI';
  /** Hasil eksplisit; Kosong selalu bernominal 0. */
  result_outcome?: 'BERISI' | 'KOSONG';
  /** False = bentuk payload legacy tidak membawa result_outcome. */
  payload_has_result_outcome?: boolean;
  /**
   * Waktu payload ini pertama kali benar-benar dimasukkan ke request.
   * Setelah terisi, payload TIDAK boleh diubah lagi; koreksi harus menunggu
   * ACK/replay atau ditandai perlu diperiksa.
   */
  send_attempted_at?: string;
  device_info?: object;
  submit_sequence?: number;
  is_latest?: boolean;
  error_type?: 'VALIDATION' | 'SERVER';
  can_retry?: boolean;
  error_message?: string;
  retry_attempts?: number; // P2: counter persisten per-item, bertahan antar panggilan autoSync
  next_retry_at?: string; // Waktu earliest retry untuk exponential backoff
  /**
   * Identitas versi payload yang benar-benar masuk request terakhir.
   * ACK/retry hanya boleh menghapus versi dengan frozen_id yang sama.
   */
  frozen_id?: string;
  frozen_at?: string;
  /** Niat koreksi setelah identitas hasil server terkonfirmasi. */
  pending_correction_nominal?: number;
  pending_correction_reason?: string;
  pending_correction_id?: string;
}

type LegacyQueuedCollection = Omit<QueuedCollection, 'condition' | 'physical_condition'> & {
  condition?: string;
  physical_condition?: string;
  payment_method?: unknown;
  transfer_receipt_url?: unknown;
};

function normalizePhysicalCondition(
  physical: string | undefined,
  legacy: string | undefined,
): CanPhysicalConditionValue {
  if (physical === 'BAIK' || physical === 'RUSAK' || physical === 'HILANG') {
    return physical;
  }
  if (legacy === 'RUSAK' || legacy === 'HILANG') {
    return legacy;
  }
  return 'BAIK';
}

function legacyConditionFor(
  physical: CanPhysicalConditionValue,
): CanCondition.AKTIF | CanCondition.RUSAK | CanCondition.HILANG {
  if (physical === 'RUSAK') return CanCondition.RUSAK;
  if (physical === 'HILANG') return CanCondition.HILANG;
  return CanCondition.AKTIF;
}

function sanitizeQueue(items: LegacyQueuedCollection[]): QueuedCollection[] {
  return items.map(
    ({
      payment_method: _paymentMethod,
      transfer_receipt_url: _transferReceiptUrl,
      physical_condition,
      ...item
    }) => {
      const normalizedPhysical = normalizePhysicalCondition(physical_condition, item.condition);
      const payloadHadResultOutcome =
        item.payload_has_result_outcome ?? item.result_outcome !== undefined;
      const resultOutcome =
        item.result_outcome === 'BERISI' || item.result_outcome === 'KOSONG'
          ? item.result_outcome
          : item.nominal > 0
            ? 'BERISI'
            : 'KOSONG';
      return {
        ...item,
        physical_condition: normalizedPhysical,
        condition: legacyConditionFor(normalizedPhysical),
        result_outcome: resultOutcome,
        payload_has_result_outcome: payloadHadResultOutcome,
        // Item lama dengan retry/error sudah mungkin pernah dikirim. Tandai
        // konservatif agar koreksi lokal tidak menulis ulang payload asal.
        send_attempted_at:
          item.send_attempted_at ??
          (item.retry_attempts || item.error_message
            ? (item.next_retry_at ?? item.collected_at)
            : undefined),
      };
    },
  );
}

export const offlineQueue = {
  subscribe: (listener: QueueChangeListener): (() => void) => {
    queueChangeListeners.add(listener);
    return () => queueChangeListeners.delete(listener);
  },

  getQueue: (): QueuedCollection[] => {
    const storage = getOfflineStorage();
    const key = getQueueKey();
    const data = storage.getString(key);
    if (!data) {
      return [];
    }

    const queue = sanitizeQueue(JSON.parse(data) as LegacyQueuedCollection[]);
    const sanitizedData = JSON.stringify(queue);
    if (sanitizedData !== data) {
      storage.set(key, sanitizedData);
    }
    return queue;
  },

  enqueue: (item: QueuedCollection): void => {
    if (!item.offline_id) {
      item.offline_id = generateOfflineId();
    }
    if (item.payload_has_result_outcome === undefined) {
      item.payload_has_result_outcome = item.result_outcome !== undefined;
    }
    const queue = offlineQueue.getQueue();
    if (queue.some(existing => existing.offline_id === item.offline_id)) {
      return;
    }
    queue.push(item);
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
  },

  dequeue: (offline_ids: string[]): void => {
    let queue = offlineQueue.getQueue();
    const previousLength = queue.length;
    queue = queue.filter((item: QueuedCollection) => !offline_ids.includes(item.offline_id));
    if (queue.length === previousLength) {
      return;
    }
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
  },

  getQueueCount: (): number => {
    return offlineQueue.getQueue().length;
  },

  /**
   * Koreksi lokal sebelum item pernah masuk request. Nominal dan hasil efektif
   * diubah atomik: Kosong + positif menjadi Berisi (tidak sebaliknya).
   */
  updateNominalBeforeSend: (
    offline_id: string,
    newNominal: number,
  ): 'updated' | 'needs-review' | 'not-found' | 'invalid' => {
    if (!Number.isSafeInteger(newNominal) || newNominal < 0) {
      return 'invalid';
    }
    const queue = offlineQueue.getQueue();
    const idx = queue.findIndex(item => item.offline_id === offline_id);
    const item = queue[idx];
    if (idx === -1 || !item) {
      return 'not-found';
    }
    if (item.send_attempted_at || item.frozen_id) {
      return 'needs-review';
    }
    if (item.result_outcome === 'BERISI' && newNominal === 0) {
      // Berisi → Kosong bukan perilaku yang diminta; tolak diam-diam.
      return 'invalid';
    }
    item.nominal = newNominal;
    item.result_outcome = newNominal > 0 ? 'BERISI' : 'KOSONG';
    // Payload baru hasil koreksi lokal selalu memakai kontrak eksplisit.
    item.payload_has_result_outcome = true;
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
    return 'updated';
  },

  /**
   * Pembekuan atomik: baca item terkini, simpan frozen_id, percobaan kirim,
   * dan niat koreksi yang masih pending sebelum request dibuat. Mengembalikan
   * payload persis yang harus dikirim, bukan snapshot sebelum operasi async.
   */
  freezeForSubmission: (
    offline_ids: string[],
  ): {payload_id: string; items: QueuedCollection[]; frozenAt: string} => {
    if (offline_ids.length === 0) {
      return {payload_id: '', items: [], frozenAt: new Date().toISOString()};
    }
    const payloadId = `batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const frozenAt = new Date().toISOString();
    const queue = offlineQueue.getQueue();
    const ids = new Set(offline_ids);
    const frozenItems: QueuedCollection[] = [];
    for (const item of queue) {
      if (!ids.has(item.offline_id)) continue;
      if (!item.frozen_id) {
        item.frozen_id = payloadId;
        item.frozen_at = frozenAt;
        item.send_attempted_at = item.send_attempted_at ?? frozenAt;
      }
      frozenItems.push({...item});
    }
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
    return {payload_id: payloadId, items: frozenItems, frozenAt};
  },

  /**
   * Koreksi untuk item yang payload-nya sudah (mungkin) terkirim: nominal baru
   * disimpan sebagai niat terpisah, tidak menimpa payload asal. UI boleh
   * menyatakan koreksi "tersimpan" hanya setelah fungsi ini mengembalikan true.
   */
  requestCorrectionAfterAck: (
    offline_id: string,
    nominal: number,
    reason: string,
  ): boolean => {
    if (!Number.isSafeInteger(nominal) || nominal < 0) return false;
    // Nominal 0 pada hasil Berisi berarti Berisi → Kosong: bukan yang diminta.
    const prospectiveOutcome = nominal > 0 ? 'BERISI' : 'KOSONG';
    {
      const prospective = offlineQueue.getQueue().find(q => q.offline_id === offline_id);
      if (prospective?.result_outcome === 'BERISI' && prospectiveOutcome === 'KOSONG') {
        return false;
      }
    }
    const correctionId = `correction-${offline_id}`;
    const queue = offlineQueue.getQueue();
    const idx = queue.findIndex(item => item.offline_id === offline_id);
    const item = queue[idx];
    if (idx === -1 || !item) return false;
    if (!item.send_attempted_at && !item.frozen_id && !item.retry_attempts) {
      // Item jelas belum pernah masuk request: gunakan jalur koreksi lokal biasa.
      const status = offlineQueue.updateNominalBeforeSend(offline_id, nominal);
      return status === 'updated';
    }
    item.pending_correction_nominal = nominal;
    item.pending_correction_reason = reason.trim() || 'Koreksi petugas';
    item.pending_correction_id = correctionId;
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
    return true;
  },

  /** Ambil dan hapus niat koreksi setelah server mengonfirmasi identitas hasil. */
  takePendingCorrection: (
    offline_id: string,
  ): {nominal: number; reason: string; correctionId: string} | null => {
    const queue = offlineQueue.getQueue();
    const idx = queue.findIndex(item => item.offline_id === offline_id);
    const item = queue[idx];
    if (idx === -1 || !item || item.pending_correction_nominal === undefined) {
      return null;
    }
    const pending = {
      nominal: item.pending_correction_nominal,
      reason: item.pending_correction_reason ?? 'Koreksi petugas',
      correctionId: item.pending_correction_id ?? `correction-${offline_id}`,
    };
    delete item.pending_correction_nominal;
    delete item.pending_correction_reason;
    delete item.pending_correction_id;
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
    return pending;
  },

  /** Ambil daftar niat koreksi yang masih menunggu identitas hasil server. */
  getPendingCorrections: (): Array<{
    offline_id: string;
    nominal: number;
    reason: string;
    correction_id: string;
  }> => {
    return offlineQueue
      .getQueue()
      .filter(item => item.pending_correction_nominal !== undefined)
      .map(item => ({
        offline_id: item.offline_id,
        nominal: item.pending_correction_nominal as number,
        reason: item.pending_correction_reason ?? 'Koreksi petugas',
        correction_id: item.pending_correction_id ?? `correction-${item.offline_id}`,
      }));
  },

  /**
   * Finalisasi hanya terhadap versi yang dibekukan. Item yang berubah sejak
   * request (mis. koreksi lokal) tidak boleh dihapus oleh ACK versi lama.
   */
  finalizeFrozen: (
    offline_ids: string[],
    outcome: 'synced' | 'retry' | 'failed',
    error?: {type: 'VALIDATION' | 'SERVER'; message: string},
  ): void => {
    const ids = new Set(offline_ids);
    if (outcome === 'synced') {
      offlineQueue.dequeue(offline_ids);
      return;
    }
    const queue = offlineQueue.getQueue();
    for (const item of queue) {
      if (!ids.has(item.offline_id)) continue;
      if (outcome === 'failed') {
        item.error_type = error?.type ?? 'SERVER';
        item.can_retry = false;
        item.error_message = error?.message ?? 'Item ditolak server.';
      } else {
        item.retry_attempts = (item.retry_attempts || 0) + 1;
        item.next_retry_at = new Date(
          Date.now() + Math.pow(2, item.retry_attempts - 1) * 1000,
        ).toISOString();
      }
    }
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
  },

  /** Simpan bukti percobaan kirim SEBELUM request batch dikirim. */
  markSendAttempted: (offline_ids: string[]): void => {
    if (offline_ids.length === 0) return;
    const ids = new Set(offline_ids);
    const queue = offlineQueue.getQueue();
    const now = new Date().toISOString();
    let changed = false;
    for (const item of queue) {
      if (ids.has(item.offline_id) && !item.send_attempted_at) {
        item.send_attempted_at = now;
        changed = true;
      }
    }
    if (changed) {
      getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
      notifyQueueChanged();
    }
  },

  /**
   * B2: lengkapi assignment_id item yang masih sintetis ("visit-<can_id>")
   * dengan assignment_id asli. Visit-task (kaleng NON_AKTIF) bisa dibuat saat
   * offline; assignment aslinya baru didapat saat online. Mengembalikan true
   * bila item ditemukan dan diperbarui.
   */
  patchAssignmentId: (offline_id: string, assignmentId: string): boolean => {
    if (!assignmentId || assignmentId.startsWith('visit-')) {
      return false;
    }
    const queue = offlineQueue.getQueue();
    const idx = queue.findIndex(item => item.offline_id === offline_id);
    const item = queue[idx];
    if (idx === -1 || !item) {
      return false;
    }
    item.assignment_id = assignmentId;
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
    return true;
  },

  getRetryableQueue: (): QueuedCollection[] => {
    const queue = offlineQueue.getQueue();
    const now = Date.now();
    return queue.filter(
      item =>
        item.can_retry !== false && (!item.next_retry_at || Date.parse(item.next_retry_at) <= now),
    );
  },

  // P2: Increment retry_attempts pada item-item tertentu (dipanggil saat batchSubmit gagal).
  // Counter ini persisten di MMKV — bertahan antar panggilan autoSync.
  incrementRetryAttempts: (items: QueuedCollection[]): void => {
    const queue = offlineQueue.getQueue();
    const idsToUpdate = new Set(items.map(i => i.offline_id));
    for (const item of queue) {
      if (idsToUpdate.has(item.offline_id)) {
        item.retry_attempts = (item.retry_attempts || 0) + 1;
        const delayMs = Math.pow(2, item.retry_attempts - 1) * 1000;
        item.next_retry_at = new Date(Date.now() + delayMs).toISOString();
      }
    }
    getOfflineStorage().set(getQueueKey(), JSON.stringify(queue));
    notifyQueueChanged();
  },

  getFailedPermanent: (): QueuedCollection[] => {
    const storage = getOfflineStorage();
    const key = getFailedQueueKey();
    const data = storage.getString(key);
    if (!data) {
      return [];
    }

    const queue = sanitizeQueue(JSON.parse(data) as LegacyQueuedCollection[]);
    const sanitizedData = JSON.stringify(queue);
    if (sanitizedData !== data) {
      storage.set(key, sanitizedData);
    }
    return queue;
  },

  moveToFailedPermanent: (items: QueuedCollection[]): void => {
    const failed = offlineQueue.getFailedPermanent();
    const allFailed = Array.from(
      new Map([...failed, ...items].map(item => [item.offline_id, item])).values(),
    );
    getOfflineStorage().set(getFailedQueueKey(), JSON.stringify(allFailed));

    const queue = offlineQueue.getQueue();
    const failedIds = items.map(i => i.offline_id);
    const remaining = queue.filter(item => !failedIds.includes(item.offline_id));
    getOfflineStorage().set(getQueueKey(), JSON.stringify(remaining));
    notifyQueueChanged();
  },

  getFailedPermanentCount: (): number => {
    return offlineQueue.getFailedPermanent().length;
  },

  removeFromFailedPermanent: (offline_ids: string[]): void => {
    let failed = offlineQueue.getFailedPermanent();
    const previousLength = failed.length;
    failed = failed.filter(item => !offline_ids.includes(item.offline_id));
    if (failed.length === previousLength) {
      return;
    }
    getOfflineStorage().set(getFailedQueueKey(), JSON.stringify(failed));
    notifyQueueChanged();
  },

  runMigration: (): void => {
    try {
      const storage = getOfflineStorage();
      const version = storage.getNumber(getSchemaVersionKey()) || 1;
      if (version >= CURRENT_SCHEMA_VERSION) {
        return;
      }

      // Skema v3: item lama yang hanya punya `condition` dinormalisasi menjadi
      // physical_condition + alias legacy. Semua metadata (offline_id, retry,
      // period, visit_outcome) dipertahankan.
      const migrateStoredQueue = (key: string) => {
        const raw = storage.getString(key);
        if (!raw) return;
        const sanitized = sanitizeQueue(JSON.parse(raw) as LegacyQueuedCollection[]);
        const next = JSON.stringify(sanitized);
        if (next !== raw) {
          storage.set(key, next);
        }
      };
      migrateStoredQueue(getQueueKey());
      migrateStoredQueue(getFailedQueueKey());

      // 1. Baca semua record failedPermanent dari key lama (tanpa suffix)
      const data = storage.getString('collection_queue_failed');
      if (!data) {
        storage.set(getSchemaVersionKey(), CURRENT_SCHEMA_VERSION);
        return;
      }

      const failed = sanitizeQueue(JSON.parse(data) as LegacyQueuedCollection[]);
      if (failed.length === 0) {
        storage.set(getSchemaVersionKey(), CURRENT_SCHEMA_VERSION);
        return;
      }

      // 2. Validasi field transaksi utamanya
      const validToRecover: QueuedCollection[] = [];
      const stillFailed: QueuedCollection[] = [];

      for (const item of failed) {
        const isValid =
          typeof item.offline_id === 'string' &&
          item.offline_id.length > 0 &&
          typeof item.assignment_id === 'string' &&
          item.assignment_id.length > 0 &&
          typeof item.can_id === 'string' &&
          item.can_id.length > 0 &&
          typeof item.nominal === 'number' &&
          item.nominal >= 0 &&
          typeof item.collected_at === 'string' &&
          !isNaN(Date.parse(item.collected_at));

        if (isValid) {
          // 3. Reset metadata kegagalan kontrak
          const recoveredItem: QueuedCollection = {
            offline_id: item.offline_id,
            assignment_id: item.assignment_id,
            can_id: item.can_id,
            nominal: item.nominal,
            collected_at: item.collected_at,
            period: item.period,
            latitude: item.latitude,
            longitude: item.longitude,
            physical_condition: item.physical_condition,
            condition: item.condition,
            visit_outcome: item.visit_outcome,
            result_outcome: item.result_outcome,
            payload_has_result_outcome: item.payload_has_result_outcome,
            send_attempted_at: item.send_attempted_at,
            device_info: item.device_info,
            submit_sequence: item.submit_sequence,
            is_latest: item.is_latest,
            retry_attempts: 0,
          };
          validToRecover.push(recoveredItem);
        } else {
          stillFailed.push(item);
        }
      }

      if (validToRecover.length > 0) {
        // 4. Pindahkan kembali ke active queue baru (dengan suffix)
        const currentQueueKey = getQueueKey();
        const activeData = storage.getString(currentQueueKey);
        const activeQueue = activeData
          ? sanitizeQueue(JSON.parse(activeData) as LegacyQueuedCollection[])
          : [];
        const mergedActive = [...activeQueue, ...validToRecover];

        // 5. Tulis active queue baru, baru bersihkan / update key lama
        storage.set(currentQueueKey, JSON.stringify(mergedActive));
        storage.remove('collection_queue_failed');
      }

      if (stillFailed.length > 0) {
        const existingFailed = offlineQueue.getFailedPermanent();
        storage.set(getFailedQueueKey(), JSON.stringify([...existingFailed, ...stillFailed]));
      }
      storage.remove('collection_queue_failed');

      // 6. Set version key
      storage.set(getSchemaVersionKey(), CURRENT_SCHEMA_VERSION);
      notifyQueueChanged();
      if (__DEV__) {
        console.log(
          `[Migration] Recovered ${validToRecover.length} failed collections back to active queue.`,
        );
      }
    } catch (err) {
      if (__DEV__) {
        console.error('[Migration] Failed to run MMKV migration:', err);
      }
    }
  },
};
