import NetInfo from '@react-native-community/netinfo';
import {offlineQueue, QueuedCollection} from './queue';
import {actionQueue, QueuedAction} from './actionQueue';
import {correctionQueue} from './corrections';
import {collectionService} from '../api';
import {BatchCollectionRequestItem, CanCondition, DeviceInfo} from '@lazisnu/shared-types';

function toBatchPayload(item: QueuedCollection): BatchCollectionRequestItem {
  // Dual-contract: kirim dimensi fisik eksplisit + alias legacy yang konsisten.
  const physical =
    item.physical_condition ??
    (item.condition === 'RUSAK' || item.condition === 'HILANG' ? item.condition : 'BAIK');
  const legacy =
    physical === 'RUSAK'
      ? CanCondition.RUSAK
      : physical === 'HILANG'
        ? CanCondition.HILANG
        : CanCondition.AKTIF;
  return {
    offline_id: item.offline_id,
    assignment_id: item.assignment_id,
    can_id: item.can_id,
    nominal: item.nominal,
    collected_at: item.collected_at,
    latitude: item.latitude,
    longitude: item.longitude,
    condition: legacy,
    physical_condition: physical,
    visit_outcome: item.visit_outcome,
    ...(item.payload_has_result_outcome === false ? {} : {result_outcome: item.result_outcome}),
    device_info: item.device_info as DeviceInfo | undefined,
  };
}

// Console.log hanya aktif di dev — mencegah log detail transaksi
// bocor ke logcat di production build.
const devLog = (message: string) => {
  if (__DEV__) {
    console.log(message);
  }
};

// Module-level lock — accessible to all callers (network listener, submitCollection, triggerSync).
// Without this, multiple concurrent autoSync() calls could race and send duplicate requests.
let syncInProgress = false;

// Per-item retry cap. Item yang sudah melebihi ini akan dipindahkan ke failedPermanent.
// Counter persisten di `retry_attempts` field pada QueuedCollection — bertahan antar
// panggilan autoSync. (P2: Poison pill fix)
const MAX_RETRIES = 3;

export interface SyncOutcome {
  success: boolean;
  synced: number;
  failed: number;
  remaining: number;
  error?: unknown;
}

export interface AutoSyncResult extends SyncOutcome {
  corrections_synced?: number;
  corrections_failed?: number;
  actions_synced?: number;
  actions_failed?: number;
}

// Kode error server yang TIDAK akan sembuh dengan retry — koreksi langsung
// dipindah ke gagal permanen agar user bertindak (mis. NOT_LATEST: record sudah
// dikoreksi lewat jalur lain, harus koreksi ulang dari data terbaru).
// Sisanya (NETWORK_ERROR / INTERNAL_ERROR / dll.) tetap di antrean dengan backoff.
const PERMANENT_CORRECTION_ERROR_CODES = new Set([
  'NOT_LATEST',
  'COLLECTION_NOT_FOUND',
  'ASSIGNMENT_INVALID',
  'ASSIGNMENT_REQUIRED',
  'ASSIGNMENT_AMBIGUOUS',
  'FORBIDDEN',
  'VALIDATION_ERROR',
  'CORRECTION_WINDOW_EXPIRED',
  'QR_ALREADY_SUBMITTED',
  'NOT_FOUND',
  'NOT_KOSONG',
  'RECONCILIATION_REQUIRED',
  'CONFLICT',
]);

// Penolakan nyata memerlukan pemeriksaan petugas/admin. Tidak ada kode penolakan
// yang boleh dianggap ACK; hanya response.success yang mengonfirmasi terkirim.
const PERMANENT_ACTION_ERROR_CODES = new Set([
  'ASSIGNMENT_INVALID',
  'ASSIGNMENT_REQUIRED',
  'ASSIGNMENT_AMBIGUOUS',
  'CAN_NOT_NON_ACTIVE',
  'CAN_NOT_FOUND',
  'FORBIDDEN',
  'QR_ALREADY_SUBMITTED',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
]);

/**
 * Kirim semua koreksi offline yang layak retry, satu per satu.
 * PEMANGGIL WAJIB memegang lock syncInProgress / memastikan perangkat online.
 */
const flushCorrectionsInternal = async (): Promise<{synced: number; failed: number}> => {
  let syncedCount = 0;
  let failedCount = 0;

  // Quarantine koreksi yang melebihi batas retry sebelum kirim (pola collection queue).
  const queued = correctionQueue.getQueue();
  const expiredItems = queued.filter(item => correctionQueue.hasExceededRetries(item));
  if (expiredItems.length > 0) {
    correctionQueue.moveToFailedPermanent(
      expiredItems.map(item => ({
        ...item,
        error_type: 'SERVER' as const,
        can_retry: false,
        error_message: `Melebihi batas retry (${MAX_RETRIES}x)`,
      })),
    );
    failedCount += expiredItems.length;
    devLog(`[Sync] ${expiredItems.length} koreksi expired → failedPermanent.`);
  }

  const retryable = correctionQueue.getRetryableCorrections();
  for (const item of retryable) {
    if (!correctionQueue.markSending(item.correction_id)) continue;
    try {
      const response =
        item.target_kind === 'visit'
          ? await collectionService.correctVisitKosong(item.visit_id ?? '', {
              nominal: item.nominal_baru,
              alasan_resubmit: item.alasan_resubmit,
              operation_id: item.correction_id,
            })
          : await collectionService.resubmitCollection(item.collection_id, {
              nominal: item.nominal_baru,
              alasan_resubmit: item.alasan_resubmit,
              operation_id: item.correction_id,
              corrected_at: item.created_at,
            });

      if (response.success) {
        // ACK hanya menghapus operasi yang dikirim, bukan koreksi baru.
        correctionQueue.dequeue([item.correction_id]);
        syncedCount++;
        continue;
      }

      const errorCode = response.error?.code;
      if (errorCode && PERMANENT_CORRECTION_ERROR_CODES.has(errorCode)) {
        correctionQueue.moveToFailedPermanent([
          {
            ...item,
            error_type: errorCode === 'NOT_LATEST' ? 'NOT_LATEST' : 'VALIDATION',
            can_retry: false,
            error_message: response.error?.message || 'Koreksi ditolak server.',
          },
        ]);
        failedCount++;
        continue;
      }

      correctionQueue.incrementRetryAttempts([item.correction_id]);
    } catch {
      correctionQueue.incrementRetryAttempts([item.correction_id]);
    }
  }

  if (syncedCount > 0 || failedCount > 0) {
    devLog(`[Sync] Koreksi: ${syncedCount} terkirim, ${failedCount} gagal permanen.`);
  }
  return {synced: syncedCount, failed: failedCount};
};

export const syncService = {
  // Aksi offline (skip tugas aktif + kunjungan kaleng NON_AKTIF): direplay
  // satu per satu ke endpoint masing-masing. Kode yang berarti "sudah
  // diproses server" dibuang sebagai selesai — replay ganda tidak boleh
  // menggantung di antrean; sisanya backoff, penolakan bisnis (mis. periode
  // FINAL) masuk gagal permanen agar terlihat di sheet isu sinkron.
  autoSyncActions: async (): Promise<{synced: number; failed: number}> => {
    let syncedCount = 0;
    let failedCount = 0;

    const queued = actionQueue.getQueue();
    const expiredItems = queued.filter(item => (item.retry_attempts || 0) >= MAX_RETRIES);
    if (expiredItems.length > 0) {
      actionQueue.moveToFailedPermanent(
        expiredItems.map(item => ({
          ...item,
          error_message: `Melebihi batas retry (${MAX_RETRIES}x)`,
        })),
      );
      failedCount += expiredItems.length;
      devLog(`[Sync] ${expiredItems.length} aksi expired → failedPermanent.`);
    }

    const replayOne = async (action: QueuedAction) => {
      try {
        const response =
          action.kind === 'SKIP'
            ? await collectionService.skipAssignment(
                action.assignment_id,
                action.reason_code,
                action.notes,
              )
            : await collectionService.recordCanVisit(
                action.can_id,
                action.outcome,
                action.notes,
                action.assignment_id,
                {offline_id: action.offline_id, visited_at: action.created_at},
                action.reason_code,
              );

        if (response.success) {
          const acknowledgedOperationId =
            action.kind === 'VISIT' && response.data && 'offline_id' in response.data
              ? response.data.offline_id
              : undefined;
          if (action.kind === 'VISIT' && acknowledgedOperationId !== action.offline_id) {
            actionQueue.incrementRetryAttempts([action.offline_id]);
            return;
          }
          if (action.kind === 'VISIT') {
            if (!actionQueue.acknowledgeVisit(action.offline_id)) return;
          } else {
            actionQueue.dequeue([action.offline_id]);
          }
          syncedCount++;
          return;
        }

        const errorCode = response.error?.code || '';
        if (PERMANENT_ACTION_ERROR_CODES.has(errorCode)) {
          actionQueue.moveToFailedPermanent([
            {
              ...action,
              error_message: response.error?.message || 'Aksi ditolak server.',
            },
          ]);
          failedCount++;
          return;
        }
        actionQueue.incrementRetryAttempts([action.offline_id]);
      } catch {
        actionQueue.incrementRetryAttempts([action.offline_id]);
      }
    };

    for (const action of actionQueue.getRetryableActions()) {
      await replayOne(action);
    }

    if (syncedCount > 0 || failedCount > 0) {
      devLog(`[Sync] Aksi: ${syncedCount} selesai, ${failedCount} gagal permanen.`);
    }
    return {synced: syncedCount, failed: failedCount};
  },

  // Batch penjemputan saja — tanpa flush koreksi. Internal: dipanggil autoSync()
  // yang sudah memegang lock syncInProgress dan memvalidasi konektivitas.
  autoSyncCollections: async (): Promise<SyncOutcome> => {
    let totalSynced = 0;
    let totalFailed = 0;
    // Batch-level iteration cap — mencegah infinite loop jika ada item yg selalu gagal 5xx
    // tanpa melebihi retry_attempts per-item.
    // Batch-level retry dinonaktifkan (MAX_BATCH_ITERATIONS=1). Per-item backoff via next_retry_at sudah cukup.
    const MAX_BATCH_ITERATIONS = 1;
    let batchIteration = 0;

    while (batchIteration < MAX_BATCH_ITERATIONS) {
      batchIteration++;

      // P2: Sebelum kirim batch, pindahkan item yang retry_attempts-nya sudah habis.
      const queue = offlineQueue.getRetryableQueue();
      const expiredItems = queue.filter(item => (item.retry_attempts || 0) >= MAX_RETRIES);
      if (expiredItems.length > 0) {
        offlineQueue.moveToFailedPermanent(
          expiredItems.map(item => ({
            ...item,
            error_type: 'SERVER',
            can_retry: false,
            error_message: `Melebihi batas retry (${MAX_RETRIES}x)`,
          })),
        );
        totalFailed += expiredItems.length;
        devLog(`[Sync] ${expiredItems.length} item expired → failedPermanent.`);
      }

      // Ambil queue fresh setelah moveToFailedPermanent
      let remaining = offlineQueue.getRetryableQueue();
      // Validasi payload secara lokal per item: satu item rusak tidak boleh
      // menjatuhkan item valid lain di batch.
      const invalidLocal = remaining.filter(item => {
        const outcome = item.result_outcome ?? (item.nominal > 0 ? 'BERISI' : 'KOSONG');
        if (!Number.isSafeInteger(item.nominal) || item.nominal < 0) return true;
        return outcome === 'KOSONG' ? item.nominal !== 0 : item.nominal <= 0;
      });
      if (invalidLocal.length > 0) {
        offlineQueue.moveToFailedPermanent(
          invalidLocal.map(item => ({
            ...item,
            error_type: 'VALIDATION',
            can_retry: false,
            error_message: 'Payload Kosong/Berisi tidak konsisten; perlu diperiksa.',
          })),
        );
        totalFailed += invalidLocal.length;
        const invalidIds = new Set(invalidLocal.map(item => item.offline_id));
        remaining = remaining.filter(item => !invalidIds.has(item.offline_id));
      }
      if (remaining.length === 0) {
        const queuedCount = offlineQueue.getQueueCount();
        return {
          success: queuedCount === 0,
          synced: totalSynced,
          failed: totalFailed,
          remaining: queuedCount,
        };
      }

      let frozenForAttempt: QueuedCollection[] = [];
      try {
        // B2: item dari visit-task (kaleng NON_AKTIF) mungkin masih membawa
        // assignment_id sintetis "visit-<can_id>" bila dibuat saat offline.
        // Sebelum mengirim batch, lengkapi assignment_id asli on-demand.
        // Tiga kemungkinan, dibedakan supaya antrean tidak menggantung:
        //  - berhasil  → kirim dengan UUID asli;
        //  - offline   → tahan (coba lagi nanti, jangan dikirim → pasti 400);
        //  - ditolak   → gagal permanen (mis. periode ini sudah dijemput),
        //                biar tidak jadi item zombi yang menunggu selamanya.
        const ready: QueuedCollection[] = [];
        const held: QueuedCollection[] = [];
        const permanentlyRejected: QueuedCollection[] = [];
        for (const item of remaining) {
          if (!item.assignment_id.startsWith('visit-')) {
            ready.push(item);
            continue;
          }

          const res = await collectionService.ensureAssignment(item.can_id);
          if (res.success && res.data?.assignment_id) {
            offlineQueue.patchAssignmentId(item.offline_id, res.data.assignment_id);
            ready.push({...item, assignment_id: res.data.assignment_id});
            continue;
          }

          const code = res.error?.code;
          const networkish = !code || code === 'NETWORK_ERROR' || code === 'SESSION_EXPIRED';
          if (networkish) {
            held.push(item);
          } else {
            permanentlyRejected.push({
              ...item,
              error_type: 'VALIDATION',
              can_retry: false,
              error_message: res.error?.message || 'Assignment kaleng tidak bisa disiapkan.',
            });
          }
        }

        if (permanentlyRejected.length > 0) {
          offlineQueue.moveToFailedPermanent(permanentlyRejected);
          totalFailed += permanentlyRejected.length;
          devLog(
            `[Sync] ${permanentlyRejected.length} item ditolak permanen (assignment tidak tersedia).`,
          );
        }

        if (ready.length === 0) {
          devLog(`[Sync] ${held.length} item ditahan (assignment_id belum tersedia).`);
          return {
            success: held.length === 0,
            synced: totalSynced,
            failed: totalFailed,
            remaining: offlineQueue.getQueueCount(),
          };
        }

        // Pembekuan atomik: item diambil terkini dari storage DI SINI, bukan
        // snapshot sebelum operasi async (ensureAssignment). Tidak ada celah
        // koreksi lokal yang berhasil di antara pembacaan payload dan kirim.
        const {items: frozenItems} = offlineQueue.freezeForSubmission(
          ready.map(item => item.offline_id),
        );
        frozenForAttempt = frozenItems;
        const payload = frozenItems.map(toBatchPayload);
        const response = await collectionService.batchSubmit(payload);

        if (response.success && response.data) {
          // response.data bertipe BatchSyncResponse — akses langsung
          const results = response.data.results || [];

          const syncedIds: string[] = [];
          const permanentFailures: QueuedCollection[] = [];
          const retryableFailures: QueuedCollection[] = [];

          // ACK hanya berlaku untuk versi yang dibekukan. Item yang berubah
          // sejak request tidak dihapus oleh ACK versi lama.
          const syncedFrozenIds: string[] = [];
          const syncedServerIds = new Map<string, string>();

          for (const item of frozenItems) {
            const result = results.find(r => r.offline_id === item.offline_id);
            if (!result) {
              // Tidak ada posisi hasil = tidak ada ACK. Biarkan di antrean.
              continue;
            }

            if (result.status === 'COMPLETED' || result.status === 'ALREADY_SYNCED') {
              syncedIds.push(item.offline_id);
              syncedFrozenIds.push(item.offline_id);
              if (result.server_id) {
                syncedServerIds.set(item.offline_id, result.server_id);
              }
            } else if (result.can_retry === false) {
              permanentFailures.push({
                ...item,
                error_type: 'VALIDATION',
                can_retry: false,
                error_message: result.error,
              });
            } else {
              retryableFailures.push(item);
            }
            // item yg tidak masuk kedua kategori = server error (5xx) —
            // tetap di queue, retry_attempts sudah di-increment oleh caller
            // (incrementRetryAttempts dipanggil di catch handler)
          }

          // Niat koreksi yang dicatat selama menunggu identitas server:
          // pindahkan ke antrean koreksi tertarget setelah ACK hadir.
          for (const pending of offlineQueue.getPendingCorrections()) {
            const serverId = syncedServerIds.get(pending.offline_id);
            if (!serverId) continue; // hasil belum diakui — tahan niat, jangan hilang.
            correctionQueue.enqueue({
              collection_id: serverId,
              nominal_lama:
                frozenItems.find(item => item.offline_id === pending.offline_id)?.nominal ?? 0,
              nominal_baru: pending.nominal,
              alasan_resubmit: pending.reason,
              correction_id: pending.correction_id,
            });
            offlineQueue.takePendingCorrection(pending.offline_id);
          }

          if (syncedFrozenIds.length > 0) {
            offlineQueue.dequeue(syncedFrozenIds);
          }

          if (permanentFailures.length > 0) {
            offlineQueue.moveToFailedPermanent(permanentFailures);
          }
          if (retryableFailures.length > 0) {
            offlineQueue.incrementRetryAttempts(retryableFailures);
          }

          totalSynced += syncedIds.length;
          totalFailed += permanentFailures.length;
          devLog(`[Sync] Sukses: ${syncedIds.length} data disinkronkan.`);

          // Jika batch ini sukses dan tidak ada item yg gagal-5xx (semua clear),
          // kita bisa langsung return — tidak perlu loop lagi.
          const stillQueued = offlineQueue.getRetryableQueue();
          if (stillQueued.length === 0) {
            const queuedCount = offlineQueue.getQueueCount();
            return {
              success: queuedCount === 0,
              synced: totalSynced,
              failed: totalFailed,
              remaining: queuedCount,
            };
          }

          // Masih ada item di queue (kemungkinan 5xx dari batch ini) —
          // lanjut iterasi berikutnya.
        } else {
          // Batch gagal total (response.success = false) — retry hanya
          // untuk versi yang dibekukan, bukan snapshot lama.
          if (frozenForAttempt.length > 0) {
            offlineQueue.incrementRetryAttempts(frozenForAttempt);
          }
          devLog(
            `[Sync] Batch gagal, retry_attempts di-increment untuk ${frozenForAttempt.length} item.`,
          );
        }
      } catch {
        // Network error (5xx, timeout, dll) — tahan semua item beku untuk
        // percobaan berikutnya tanpa memajukan payload.
        if (frozenForAttempt.length > 0) {
          offlineQueue.incrementRetryAttempts(frozenForAttempt);
        }
        devLog('[Sync] Network error, payload beku menunggu retry.');
      }
    }

    // Batch-level cap tercapai — ada item yang belum terselesaikan.
    const finalRemaining = offlineQueue.getQueueCount();
    return {
      success: finalRemaining === 0,
      synced: totalSynced,
      failed: totalFailed,
      remaining: finalRemaining,
      error: finalRemaining > 0 ? 'BATCH_ITERATION_CAP_REACHED' : undefined,
    };
  },

  // Orkestrator utama: batch penjemputan dulu, koreksi belakangan — koreksi
  // hanya dikirim setelah antrean koleksi selesai ditangani.
  autoSync: async (): Promise<AutoSyncResult> => {
    if (syncInProgress) {
      return {
        success: false,
        synced: 0,
        failed: 0,
        remaining: offlineQueue.getRetryableQueue().length,
        error: 'SYNC_IN_PROGRESS',
      };
    }

    syncInProgress = true;
    try {
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected || !netInfo.isInternetReachable) {
        return {
          success: false,
          synced: 0,
          failed: 0,
          remaining: offlineQueue.getRetryableQueue().length,
          error: 'NO_NETWORK',
        };
      }

      const collectionsResult = await syncService.autoSyncCollections();
      const correctionsResult = await flushCorrectionsInternal();
      const actionsResult = await syncService.autoSyncActions();
      return {
        ...collectionsResult,
        corrections_synced: correctionsResult.synced,
        corrections_failed: correctionsResult.failed,
        actions_synced: actionsResult.synced,
        actions_failed: actionsResult.failed,
      };
    } finally {
      syncInProgress = false;
    }
  },

  // Flush koreksi mandiri — dipakai saat antrean koleksi kosong tetapi ada
  // koreksi tertunda (mis. dipicu listener reconnect).
  flushCorrections: async (): Promise<{synced: number; failed: number}> => {
    if (syncInProgress) {
      return {synced: 0, failed: 0};
    }
    syncInProgress = true;
    try {
      const netInfo = await NetInfo.fetch();
      if (!netInfo.isConnected || !netInfo.isInternetReachable) {
        return {synced: 0, failed: 0};
      }
      return await flushCorrectionsInternal();
    } finally {
      syncInProgress = false;
    }
  },

  startNetworkListener: () => {
    // Tidak perlu syncInProgress lokal — guard ada di autoSync().
    return NetInfo.addEventListener(async state => {
      if (state.isConnected && state.isInternetReachable) {
        try {
          // Dynamic import useSyncStore to prevent circular dependency
          const {useSyncStore} = require('../../stores/useSyncStore');
          await useSyncStore.getState().triggerSync();
        } catch {
          await syncService.autoSync();
        }
      }
    });
  },
};
