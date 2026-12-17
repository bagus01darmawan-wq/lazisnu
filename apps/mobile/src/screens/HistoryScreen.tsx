import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {GestureDetector} from 'react-native-gesture-handler';
import NetInfo from '@react-native-community/netinfo';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  MAX_OFFICER_CORRECTION_NOMINAL,
  OFFICER_CORRECTION_NOMINAL_MESSAGE,
} from '@lazisnu/shared-types';
import type {Collection} from '@lazisnu/shared-types';
import type {CanVisitHistoryItem, Task} from '@lazisnu/shared-types';
import {collectionService, tasksService} from '../services/api';
import {correctionQueue, QueuedCorrection} from '../services/offline/corrections';
import {actionQueue, QueuedVisitAction} from '../services/offline/actionQueue';
import {visitHistoryCache} from '../services/offline/cache';
import {composeUncollectedOffline} from '../services/offline/uncollected';
import {
  useAuthStore,
  useCollectionsStore,
  usePeriodStore,
  useSyncStore,
  useTasksStore,
} from '../stores';
import {useFocusEffect} from '@react-navigation/native';
import {Colors, ComponentSizes, Layout, Radius, Shadows, Spacing, Typography} from '../theme';
import {formatPeriod, periodKeyOf} from '../utils/format';
import {AppButton} from '../components/ui';
import {SKIP_REASON_OPTIONS} from '../components/ui/SkipReasonSheet';
import {useTabSwipeSwitch} from '../hooks/useTabSwipeSwitch';
import {
  HistoryCorrectionData,
  HistoryCorrectionFailureModal,
  HistoryCorrectionModal,
  HistoryFailureModal,
  HistoryItem,
} from './history';
import {CollectionHistoryDetailScreen} from './history/CollectionHistoryDetailScreen';

type HistoryFilter = 'terjemput' | 'tidak' | 'kunjungan';

type VisitDisplayItem = {
  id: string;
  offline_id?: string | null;
  assignment_id?: string | null;
  can_id: string;
  qr_code: string;
  owner_name: string;
  outcome: CanVisitHistoryItem['outcome'];
  visited_at: string;
  purpose?: CanVisitHistoryItem['purpose'];
  period?: string;
  localStatus?: 'MENUNGGU DIKIRIM' | 'PERLU DIPERIKSA' | 'TERKIRIM';
  error_message?: string;
};

const visitCacheKey = (period: string | null) => period ?? 'semua';

function mapQueuedVisit(action: QueuedVisitAction, failed: boolean): VisitDisplayItem {
  const needsReview = failed || !action.period || !action.assignment_id;
  return {
    id: action.offline_id,
    assignment_id: action.assignment_id ?? null,
    can_id: action.can_id,
    qr_code: action.qr_code || 'QR tidak tersedia',
    owner_name: action.owner_name || 'Nama tidak tersedia',
    outcome: action.outcome,
    visited_at: action.created_at,
    period: action.period,
    localStatus: needsReview ? 'PERLU DIPERIKSA' : 'MENUNGGU DIKIRIM',
    error_message:
      action.error_message ??
      (needsReview
        ? 'Periode atau tugas asal tidak tersedia; periksa sebelum mengirim ulang.'
        : undefined),
  };
}

const HISTORY_FILTERS_HEIGHT = 54;

const VISIT_PURPOSE_LABELS: Record<CanVisitHistoryItem['purpose'], string> = {
  VERIFIKASI: 'Verifikasi kondisi',
  PENGGANTIAN: 'Penggantian unit',
};

const getVisitOutcomeLabel = (outcome: CanVisitHistoryItem['outcome']): string => {
  switch (outcome) {
    case 'KOSONG':
      return 'Kaleng kosong';
    case 'DIKEMBALIKAN':
      return 'Dikembalikan';
    case 'TIDAK_DIKUNJUNGI':
      return 'Tidak Dikunjungi';
    case 'ISI':
      return 'Pengambilan tersimpan';
  }
  return 'Tindakan selesai';
};

const getVisitOutcomeStyle = (outcome: CanVisitHistoryItem['outcome']) => {
  switch (outcome) {
    case 'KOSONG':
      return styles.visitOutcomeEmpty;
    case 'DIKEMBALIKAN':
      return styles.visitOutcomeReturned;
    case 'TIDAK_DIKUNJUNGI':
      return styles.visitOutcomeUnvisited;
    case 'ISI':
      return styles.visitOutcomeCollected;
  }
  return styles.visitOutcomeCollected;
};

const HistoryScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {collections, fetchCollections, loadMore, isLoading, error, page, totalPages} =
    useCollectionsStore();
  const displayYear = usePeriodStore(state => state.context?.display_period.year);
  const displayMonth = usePeriodStore(state => state.context?.display_period.month);
  const refreshPeriod = usePeriodStore(state => state.refresh);
  const displayKey =
    displayYear && displayMonth ? periodKeyOf({year: displayYear, month: displayMonth}) : null;
  const periodLabel = displayKey ? formatPeriod(displayKey) : 'periode berjalan';
  const collectionsThisMonth = useMemo(() => {
    if (!displayKey) return collections;
    return collections.filter(c => c.period === displayKey);
  }, [collections, displayKey]);
  const {checkStatus, failedCorrectionsCount} = useSyncStore();
  const currentUserId = useAuthStore(state => state.user?.id);
  const [visits, setVisits] = useState<VisitDisplayItem[]>([]);
  const [visitCacheFetchedAt, setVisitCacheFetchedAt] = useState<string | null>(null);
  const [visitCacheComplete, setVisitCacheComplete] = useState(false);
  const [, setActionQueueVersion] = useState(0);
  const [visitCount, setVisitCount] = useState(0);
  const [visitsPeriodKey, setVisitsPeriodKey] = useState<string | null | undefined>(undefined);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [visitsError, setVisitsError] = useState<string | null>(null);
  const visitRequestSequence = useRef(0);
  // Masing-masing tab menampung satu jenis aktivitas: koleksi, tidak dijemput,
  // atau catatan kunjungan tanpa pengambilan.
  const [historyTab, setHistoryTab] = useState<HistoryFilter>('terjemput');
  const moveHistoryTab = useCallback((direction: -1 | 1) => {
    setHistoryTab(current => {
      const tabs: HistoryFilter[] = ['terjemput', 'tidak', 'kunjungan'];
      const index = tabs.indexOf(current);
      const nextIndex = Math.max(0, Math.min(tabs.length - 1, index + direction));
      return tabs[nextIndex] ?? current;
    });
  }, []);
  // Geser samping berpindah satu filter tanpa melingkar dari ujung ke ujung.
  const tabSwipeGesture = useTabSwipeSwitch({
    onNext: () => moveHistoryTab(1),
    onPrevious: () => moveHistoryTab(-1),
  });
  const [uncollected, setUncollected] = useState<Task[]>([]);
  // Sumber baca saat offline menyusun daftar — sinkron tiap render.
  const uncollectedRef = useRef<Task[]>([]);
  uncollectedRef.current = uncollected;
  const [uncollectedLoading, setUncollectedLoading] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [refreshingCollectionsByPull, setRefreshingCollectionsByPull] = useState(false);
  const refreshing =
    historyTab === 'terjemput'
      ? refreshingCollectionsByPull || (isLoading && page === 1)
      : historyTab === 'tidak'
        ? uncollectedLoading
        : visitsLoading;
  const [reopeningId, setReopeningId] = useState<string | null>(null);
  const [uncollectedCount, setUncollectedCount] = useState(0);
  const [correction, setCorrection] = useState<HistoryCorrectionData | null>(null);
  const [reason, setReason] = useState('');
  const [visitCorrection, setVisitCorrection] = useState<VisitDisplayItem | null>(null);
  const [visitCorrectionNominal, setVisitCorrectionNominal] = useState('');
  const [visitCorrectionReason, setVisitCorrectionReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failureItem, setFailureItem] = useState<Collection | null>(null);
  const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
  const [showFailedCorrections, setShowFailedCorrections] = useState(false);
  const [failedCorrectionItems, setFailedCorrectionItems] = useState<QueuedCorrection[]>([]);
  const visitsLoadedForDisplayPeriod =
    visitsPeriodKey !== undefined && visitsPeriodKey === displayKey;
  const queuedVisits = actionQueue
    .getQueue()
    .filter((item): item is QueuedVisitAction => item.kind === 'VISIT');
  const failedVisits = actionQueue
    .getFailedPermanent()
    .filter((item): item is QueuedVisitAction => item.kind === 'VISIT');
  const localVisitItems: VisitDisplayItem[] = [
    ...queuedVisits.map(item => mapQueuedVisit(item, false)),
    ...failedVisits.map(item => mapQueuedVisit(item, true)),
    ...actionQueue.getAcknowledgedVisits().map(item => ({
      ...mapQueuedVisit(item, false),
      localStatus: 'TERKIRIM' as const,
      error_message: undefined,
    })),
  ].filter(item => !item.period || !displayKey || item.period === displayKey);
  const pendingVisitItems = visitsLoadedForDisplayPeriod
    ? localVisitItems.filter(local => !visits.some(server => server.offline_id === local.id))
    : localVisitItems;
  const visitsThisPeriod = visitsLoadedForDisplayPeriod
    ? [...visits, ...pendingVisitItems]
    : localVisitItems;
  const visitCountThisPeriod = visitsLoadedForDisplayPeriod
    ? visitCount + pendingVisitItems.length
    : localVisitItems.length > 0
      ? localVisitItems.length
      : null;
  const collectionCountThisPeriod = collectionsThisMonth.length;
  const listBottomPadding =
    ComponentSizes.bottomTabHeight + Math.max(insets.bottom, Spacing.md) + Spacing.md;
  const periodActivityCount =
    visitCountThisPeriod === null
      ? null
      : collectionCountThisPeriod + uncollectedCount + visitCountThisPeriod;

  const openFailedCorrections = useCallback(() => {
    setFailedCorrectionItems(correctionQueue.getFailedPermanent());
    setShowFailedCorrections(true);
  }, []);

  // ── Tab "Tidak Dijemput" + hitungan filter ──────────────────────────────
  // Angka dihitung server (pagination.total) agar filter & kartu statistik
  // akurat — bukan hitungan client dari daftar yang terpotong paginasi.
  const fetchUncollected = useCallback(async () => {
    setUncollectedLoading(true);
    try {
      // Offline: server tak bisa ditanya — gabungkan daftar terakhir yang
      // masih tampil dengan aksi skip yang menunggu replay di perangkat,
      // agar tindakan yang barusan dilakukan tetap terhitung di sini.
      const netInfo = await NetInfo.fetch();
      if (!(netInfo.isConnected && netInfo.isInternetReachable)) {
        const composed = composeUncollectedOffline(uncollectedRef.current, actionQueue.getQueue(), {
          displayPeriod: displayKey ?? undefined,
        });
        setUncollected(composed);
        setUncollectedCount(composed.length);
        return;
      }
      const res = await tasksService.getTasks({
        status: 'UNCOLLECTED',
        page: 1,
        limit: 50,
        ...(displayYear ? {year: displayYear} : {}),
        ...(displayMonth ? {month: displayMonth} : {}),
      });
      if (res.success && res.data) {
        setUncollected(res.data.tasks || []);
        setUncollectedCount(res.data.pagination?.total || 0);
      }
    } catch {
      // Senyap: daftar lama tetap tampil; tarik-untuk-refresh bisa mengulang.
    } finally {
      setUncollectedLoading(false);
    }
  }, [displayKey, displayMonth, displayYear]);

  const restoreCachedVisits = useCallback((): boolean => {
    if (useAuthStore.getState().user?.id !== currentUserId) return false;
    const cached = visitHistoryCache.get(visitCacheKey(displayKey));
    if (!cached) return false;
    setVisits(
      cached.items.map(item => ({...item, period: item.period ?? displayKey ?? undefined})),
    );
    setVisitCount(cached.total);
    setVisitsPeriodKey(displayKey);
    setVisitCacheFetchedAt(cached.fetchedAt);
    setVisitCacheComplete(cached.complete);
    setVisitsError(
      cached.complete
        ? null
        : 'Cache riwayat kunjungan belum lengkap; sebagian riwayat lama mungkin tidak tersedia offline.',
    );
    return true;
  }, [currentUserId, displayKey]);

  const fetchVisits = useCallback(async () => {
    const requestedUserId = currentUserId;
    const requestId = ++visitRequestSequence.current;
    const isLatestRequest = () =>
      requestId === visitRequestSequence.current &&
      useAuthStore.getState().user?.id === requestedUserId;
    setVisitsLoading(true);
    setVisitsError(null);
    const key = visitCacheKey(displayKey);
    try {
      const netInfo = await NetInfo.fetch();
      if (!isLatestRequest()) return;
      if (!netInfo.isConnected || !netInfo.isInternetReachable) {
        if (!restoreCachedVisits()) {
          setVisits([]);
          setVisitCount(0);
          setVisitsPeriodKey(displayKey);
          setVisitCacheFetchedAt(null);
          setVisitCacheComplete(false);
          setVisitsError('Riwayat lama belum tersedia offline.');
        }
        return;
      }
      const response = await collectionService.getVisits({
        limit: 500,
        ...(displayYear && displayMonth ? {year: displayYear, month: displayMonth} : {}),
        excludeCollected: true,
      });
      if (!isLatestRequest()) return;
      if (response.success && response.data) {
        const items = response.data.items || [];
        const total = response.data.pagination?.total ?? items.length;
        const fetchedAt = new Date().toISOString();
        const complete = items.length >= total;
        setVisits(items.map(item => ({...item, period: item.period ?? displayKey ?? undefined})));
        setVisitCount(total);
        setVisitsPeriodKey(displayKey);
        setVisitCacheFetchedAt(fetchedAt);
        setVisitCacheComplete(complete);
        visitHistoryCache.set(key, {items, total, fetchedAt, complete});
      } else if (!restoreCachedVisits()) {
        setVisitsError(response.error?.message || 'Riwayat kunjungan gagal dimuat. Coba lagi.');
      }
    } catch {
      if (!isLatestRequest()) return;
      if (!restoreCachedVisits()) {
        // Jangan menyamarkan kegagalan jaringan sebagai daftar riwayat yang lengkap.
        setVisitsError('Koneksi gagal dan riwayat kunjungan belum tersedia offline.');
      }
    } finally {
      if (isLatestRequest()) setVisitsLoading(false);
    }
  }, [currentUserId, displayKey, displayMonth, displayYear, restoreCachedVisits]);

  useEffect(() => actionQueue.subscribe(() => setActionQueueVersion(version => version + 1)), []);

  // Refetch setiap kali tab kembali fokus: layar tab tidak pernah di-unmount,
  // dan aksi di Scan (tandai tidak dijemput) atau penjemputan baru mengubah
  // angka filter dan daftar di sini — tanpa ini tampil basi sampai di-swipe.
  useFocusEffect(
    useCallback(() => {
      refreshPeriod();
      fetchUncollected();
      fetchVisits();
      fetchCollections();
      checkStatus();
    }, [checkStatus, fetchCollections, fetchUncollected, fetchVisits, refreshPeriod]),
  );

  // Meninggalkan tab Riwayat menutup detail penjemputan yang terbuka —
  // kembali ke tab selalu di daftar, bukan sisa layar detail sebelumnya.
  useFocusEffect(useCallback(() => () => setSelectedCollection(null), []));

  const handleReopen = useCallback(
    (task: Task) => {
      Alert.alert(
        'Jemput Sekarang',
        `Aktifkan kembali tugas kaleng ${task.qr_code} untuk ${periodLabel}?`,
        [
          {text: 'Batal', style: 'cancel'},
          {
            text: 'Ya, Jemput',
            onPress: async () => {
              setReopeningId(task.id);
              try {
                const res = await tasksService.reopenTask(task.id);
                if (res.success) {
                  await fetchUncollected();
                  Alert.alert(
                    'Tugas Aktif Kembali',
                    'Tugas sudah muncul kembali di layar Tugas dan bisa dijalani.',
                  );
                } else {
                  Alert.alert(
                    'Gagal',
                    res.error?.message || 'Tugas tidak dapat diaktifkan kembali.',
                  );
                }
              } catch {
                Alert.alert('Gagal', 'Periksa koneksi internet lalu coba lagi.');
              } finally {
                setReopeningId(null);
              }
            },
          },
        ],
      );
    },
    [fetchUncollected, periodLabel],
  );

  const dismissFailedCorrection = useCallback((correctionId: string) => {
    correctionQueue.removeFromFailedPermanent([correctionId]);
    setFailedCorrectionItems(correctionQueue.getFailedPermanent());
  }, []);

  const openFailureDetail = useCallback((item: Collection) => {
    setFailureItem(item);
  }, []);

  const openCorrection = useCallback((item: Collection) => {
    // Item dengan koreksi offline tertunda menampilkan nominal optimistis;
    // baseline audit harus nominal server asli, bukan hasil overlay.
    const baselineNominal = item.pending_correction
      ? (correctionQueue.getLatestByCollectionId(item.id)?.nominal_lama ?? item.nominal)
      : item.nominal;
    setCorrection({
      id: item.sync_status === 'PENDING' ? item.offline_id || item.id : item.id,
      nominal: String(item.nominal),
      originalNominal: baselineNominal,
      isPending: item.sync_status === 'PENDING',
    });
    setReason('');
  }, []);

  const closeCorrection = () => {
    if (!isSubmitting) {
      setCorrection(null);
      setReason('');
    }
  };

  const submitCorrection = async () => {
    if (!correction) {
      return;
    }
    const nominal = Number(correction.nominal.replace(/\D/g, ''));
    if (!nominal) {
      Alert.alert('Nominal Tidak Valid', 'Masukkan nominal koreksi yang benar.');
      return;
    }

    // PENDING items: koreksi lokal di offlineQueue bila belum pernah dibekukan;
    // bila payload sudah (mungkin) terkirim, simpan niat koreksi persisten.
    if (correction.isPending) {
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        Alert.alert('Alasan Terlalu Singkat', 'Jelaskan alasan koreksi minimal 5 karakter.');
        return;
      }
      const intentStatus = useCollectionsStore
        .getState()
        .requestPendingCorrection(correction.id, nominal, trimmedReason);
      if (intentStatus === 'updated' || intentStatus === 'queued') {
        useTasksStore.getState().adjustCompletedNominal(nominal - correction.originalNominal);
        setCorrection(null);
        setReason('');
        await fetchCollections();
        Alert.alert(
          'Koreksi Tersimpan',
          intentStatus === 'queued'
            ? 'Niat koreksi tersimpan. Berlaku begitu server mengonfirmasi identitas hasil (nominal server = versi asal).'
            : 'Nominal diperbarui. Data akan dikirim saat koneksi tersedia.',
        );
        return;
      }
      if (intentStatus === 'not-found') {
        Alert.alert('Koreksi Gagal', 'Item tidak ditemukan di antrean.');
        return;
      }
      Alert.alert('Koreksi Gagal', 'Nominal tidak valid atau melebihi Rp10.000.000.');
      return;
    }

    // Synced items: koreksi via API resubmit lewat Store
    if (reason.trim().length < 5) {
      Alert.alert('Alasan Terlalu Singkat', 'Jelaskan alasan koreksi minimal 5 karakter.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await useCollectionsStore.getState().resubmitCollection(correction.id, {
        nominal,
        alasan_resubmit: reason.trim(),
        nominal_lama: correction.originalNominal,
      });
      if (!response.success) {
        Alert.alert('Koreksi Gagal', response.error || 'Data belum dapat dikoreksi.');
        return;
      }
      setCorrection(null);
      setReason('');
      if (response.queued) {
        Alert.alert(
          'Koreksi Tersimpan',
          'Perubahan dikirim otomatis saat koneksi internet tersedia.',
        );
      } else {
        Alert.alert('Koreksi Tersimpan', 'Riwayat telah diperbarui.');
      }
    } catch {
      Alert.alert('Koreksi Gagal', 'Terjadi kesalahan saat mengirim koreksi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryFailure = async (id: string) => {
    setIsSubmitting(true);
    try {
      const success = await useCollectionsStore.getState().retryFailedCollection(id);
      if (success) {
        setFailureItem(null);
        Alert.alert('Proses Sinkronisasi', 'Mencoba mengirim kembali data penjemputan...');
      } else {
        Alert.alert('Gagal', 'Item tidak ditemukan di daftar gagal permanen.');
      }
    } catch {
      Alert.alert('Gagal', 'Terjadi kesalahan saat memproses pengiriman ulang.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderItem = useCallback(
    ({item, index}: {item: Collection; index: number}) => (
      <HistoryItem
        item={item}
        index={index}
        onPress={setSelectedCollection}
        onViewFailureDetail={openFailureDetail}
      />
    ),
    [openFailureDetail],
  );

  const submitVisitCorrection = async () => {
    if (!visitCorrection || isSubmitting) return;
    const digits = visitCorrectionNominal.replace(/\D/g, '');
    const nominal = Number(digits);
    if (
      !digits ||
      !Number.isSafeInteger(nominal) ||
      nominal < 1 ||
      nominal > MAX_OFFICER_CORRECTION_NOMINAL
    ) {
      Alert.alert(
        'Nominal Tidak Valid',
        nominal > MAX_OFFICER_CORRECTION_NOMINAL
          ? OFFICER_CORRECTION_NOMINAL_MESSAGE
          : 'Masukkan nominal koreksi yang benar.',
      );
      return;
    }
    if (visitCorrectionReason.trim().length < 5) {
      Alert.alert('Alasan Terlalu Singkat', 'Jelaskan alasan koreksi minimal 5 karakter.');
      return;
    }
    setIsSubmitting(true);
    try {
      // Niat koreksi disimpan persisten di antrean — restart/ACK hilang
      // tidak menghilangkannya; syncService memkirim saat online.
      const response = await useCollectionsStore
        .getState()
        .submitVisitCorrection(visitCorrection.id, {
          nominal,
          alasan_resubmit: visitCorrectionReason.trim(),
        });
      if (!response.success) {
        Alert.alert('Koreksi Gagal', response.error || 'Data belum dapat dikoreksi.');
        return;
      }
      setVisitCorrection(null);
      setVisitCorrectionNominal('');
      setVisitCorrectionReason('');
      await Promise.all([fetchVisits(), fetchCollections()]);
      Alert.alert(
        'Koreksi Tersimpan',
        response.queued
          ? 'Niat koreksi tersimpan. Berlaku begitu koneksi tersedia dan server mengonfirmasi.'
          : 'Hasil Kosong historis telah dikoreksi menjadi Berisi.',
      );
    } catch {
      Alert.alert('Koreksi Gagal', 'Terjadi kesalahan saat mengirim koreksi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderVisitItem = useCallback(({item}: {item: VisitDisplayItem}) => {
    const visitedDate = new Date(item.visited_at).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    return (
      <View style={styles.visitRowCard}>
        <View style={styles.visitTextWrap}>
          <View style={styles.visitTopRow}>
            <Text style={styles.visitOwner} numberOfLines={1}>
              {item.owner_name || item.qr_code || 'Kaleng'}
            </Text>
            <Text style={[styles.visitOutcome, getVisitOutcomeStyle(item.outcome)]}>
              {getVisitOutcomeLabel(item.outcome)}
            </Text>
          </View>
          <Text style={styles.visitDescription} numberOfLines={1}>
            {item.localStatus
              ? `Periode ${item.period || 'tidak tersedia'} · ${item.localStatus}`
              : `Masa jeda · ${item.purpose ? VISIT_PURPOSE_LABELS[item.purpose] : 'Tindakan'}`}
          </Text>
          {item.error_message ? (
            <Text style={styles.visitDescription} numberOfLines={2}>
              {item.error_message}
            </Text>
          ) : null}
          <View style={styles.visitFooter}>
            <Text style={styles.visitSub}>{visitedDate}</Text>
            <Text style={styles.visitNoAmount}>
              {item.localStatus || (item.outcome === 'ISI' ? 'Nominal tercatat' : 'Tanpa nominal')}
            </Text>
          </View>
          {item.outcome === 'KOSONG' && item.assignment_id && !item.localStatus ? (
            <TouchableOpacity
              accessibilityRole={'button'}
              accessibilityLabel={'Koreksi hasil Kosong historis'}
              onPress={() => {
                setVisitCorrection(item);
                setVisitCorrectionNominal('');
                setVisitCorrectionReason('');
              }}
              style={styles.visitCorrectionButton}>
              <Icon name={'pencil-outline'} size={16} color={Colors.brand.deepGreen} />
              <Text style={styles.visitCorrectionText}>Koreksi ke Berisi</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  }, []);

  const correctionModal = (
    <HistoryCorrectionModal
      correction={correction}
      reason={reason}
      isSubmitting={isSubmitting}
      onNominalChange={text =>
        setCorrection(previous =>
          previous ? {...previous, nominal: text.replace(/\D/g, '')} : null,
        )
      }
      onReasonChange={setReason}
      onClose={closeCorrection}
      onSubmit={submitCorrection}
    />
  );

  const visitCorrectionModal = (
    <HistoryCorrectionModal
      correction={
        visitCorrection
          ? {
              id: visitCorrection.id,
              nominal: visitCorrectionNominal,
              originalNominal: 0,
              isPending: false,
            }
          : null
      }
      reason={visitCorrectionReason}
      isSubmitting={isSubmitting}
      onNominalChange={text => setVisitCorrectionNominal(text.replace(/\D/g, ''))}
      onReasonChange={setVisitCorrectionReason}
      onClose={() => {
        setVisitCorrection(null);
        setVisitCorrectionNominal('');
        setVisitCorrectionReason('');
      }}
      onSubmit={submitVisitCorrection}
    />
  );

  if (selectedCollection) {
    return (
      <>
        <CollectionHistoryDetailScreen
          item={selectedCollection}
          onBack={() => setSelectedCollection(null)}
          onCorrect={openCorrection}
        />
        {correctionModal}
      </>
    );
  }

  const filters = (
    <View style={styles.filterWrap}>
      <View style={styles.historyFilters}>
        {[
          {label: 'Dijemput', count: collectionCountThisPeriod, value: 'terjemput' as const},
          {label: 'Gagal', count: uncollectedCount, value: 'tidak' as const},
          {
            label: 'Tindakan',
            count: visitsError ? '!' : (visitCountThisPeriod ?? (visitsLoading ? '…' : '—')),
            value: 'kunjungan' as const,
          },
        ].map(option => {
          const selected = historyTab === option.value;
          return (
            <TouchableOpacity
              key={option.value}
              accessibilityRole="tab"
              accessibilityState={{selected}}
              onPress={() => setHistoryTab(option.value)}
              activeOpacity={0.8}
              style={[styles.historyFilter, selected && styles.historyFilterSelected]}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                style={[styles.historyFilterLabel, selected && styles.historyFilterLabelSelected]}>
                {option.label}
              </Text>
              <Text
                style={[styles.historyFilterCount, selected && styles.historyFilterCountSelected]}>
                {option.count}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
  const visitHeader = (
    <View style={styles.visitListHeader}>
      <Text style={styles.visitListTitle}>Daftar tindakan</Text>
      <Text style={styles.visitListSubtitle}>
        {visitsLoadedForDisplayPeriod && visitCacheFetchedAt
          ? `Riwayat tersimpan · diperbarui ${new Date(visitCacheFetchedAt).toLocaleString('id-ID')} · ${visitCacheComplete ? 'lengkap' : 'belum lengkap'}`
          : 'Catatan tindakan tanpa penjemputan'}
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={[Colors.brand.heroStart, Colors.brand.deepGreen, Colors.brand.heroEnd]}
        style={[styles.header, {paddingTop: insets.top + Spacing.lg}]}>
        <Text style={styles.headerTitle}>Riwayat Tugas</Text>
        <Text style={styles.headerSubtitle}>Data tugas yang sudah tersimpan</Text>
        {(refreshing || pulling) && (
          <ActivityIndicator
            accessibilityLabel="Memuat ulang riwayat"
            color={Colors.text.white}
            style={[styles.heroRefresh, {top: insets.top + Spacing.lg}]}
          />
        )}
        <View style={styles.headerSummary}>
          <Icon
            name={'history'}
            size={ComponentSizes.fieldIconSize}
            color={Colors.brand.deepGreen}
          />
          <View style={styles.summaryRow}>
            <Text style={styles.summaryValue}>{periodActivityCount ?? '—'}</Text>
            <Text style={styles.summaryLabel}>Aktivitas {periodLabel}</Text>
          </View>
        </View>
      </LinearGradient>

      {error && !isLoading && (
        <View style={styles.errorBanner}>
          <Icon name={'alert-circle-outline'} size={20} color={Colors.text.white} />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={() => fetchCollections()}>
            <Text style={styles.retryText}>Coba lagi</Text>
          </TouchableOpacity>
        </View>
      )}

      {historyTab === 'kunjungan' && visitsError && (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Icon name={'alert-circle-outline'} size={20} color={Colors.text.white} />
          <Text style={styles.errorText}>{visitsError}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Coba muat ulang riwayat kunjungan"
            onPress={fetchVisits}
            style={styles.retryAction}>
            <Text style={styles.retryText}>Coba lagi</Text>
          </TouchableOpacity>
        </View>
      )}

      <GestureDetector gesture={tabSwipeGesture}>
        <View style={styles.listWrap}>
          {Platform.OS !== 'android' && filters}
          {historyTab === 'terjemput' ? (
            <FlatList
              data={collectionsThisMonth}
              renderItem={renderItem}
              keyExtractor={item => item.id}
              contentContainerStyle={[
                styles.listContent,
                Platform.OS === 'android' && styles.androidListContent,
                {paddingBottom: listBottomPadding},
              ]}
              ListHeaderComponent={Platform.OS === 'android' ? filters : undefined}
              stickyHeaderIndices={Platform.OS === 'android' ? [0] : undefined}
              alwaysBounceVertical
              onScroll={
                Platform.OS === 'ios'
                  ? event => setPulling(event.nativeEvent.contentOffset.y < 0)
                  : undefined
              }
              onScrollEndDrag={() => setPulling(false)}
              scrollEventThrottle={16}
              ListEmptyComponent={
                !isLoading ? (
                  <View style={styles.emptyContainer}>
                    <View style={styles.emptyIcon}>
                      <Icon name={'history'} size={44} color={Colors.brand.deepGreen} />
                    </View>
                    <Text style={styles.emptyTitle}>Belum ada riwayat</Text>
                    <Text style={styles.emptyText}>
                      Penjemputan yang selesai akan muncul di halaman ini.
                    </Text>
                  </View>
                ) : undefined
              }
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={async () => {
                    setRefreshingCollectionsByPull(true);
                    try {
                      const request = fetchCollections();
                      checkStatus();
                      await request;
                    } finally {
                      setRefreshingCollectionsByPull(false);
                    }
                  }}
                  colors={[refreshing ? 'transparent' : Colors.brand.emerald]}
                  progressBackgroundColor={refreshing ? 'transparent' : undefined}
                  tintColor="transparent"
                />
              }
              onEndReached={() => {
                if (!isLoading && page < totalPages) {
                  loadMore();
                }
              }}
              onEndReachedThreshold={0.5}
              ListFooterComponent={
                isLoading && page > 1 ? (
                  <ActivityIndicator style={styles.loadingFooter} color={Colors.brand.emerald} />
                ) : undefined
              }
              showsVerticalScrollIndicator={false}
            />
          ) : historyTab === 'tidak' ? (
            <FlatList
              data={uncollected}
              keyExtractor={item => item.id}
              contentContainerStyle={[
                styles.listContent,
                Platform.OS === 'android' && styles.androidListContent,
                {paddingBottom: listBottomPadding},
              ]}
              ListHeaderComponent={Platform.OS === 'android' ? filters : undefined}
              stickyHeaderIndices={Platform.OS === 'android' ? [0] : undefined}
              alwaysBounceVertical
              onScroll={
                Platform.OS === 'ios'
                  ? event => setPulling(event.nativeEvent.contentOffset.y < 0)
                  : undefined
              }
              onScrollEndDrag={() => setPulling(false)}
              scrollEventThrottle={16}
              renderItem={({item}) => {
                const reasonLabel = item.skip_reason_code
                  ? (SKIP_REASON_OPTIONS.find(o => o.value === item.skip_reason_code)?.label ??
                    item.skip_reason_code)
                  : 'Ditutup otomatis saat penutupan periode';
                return (
                  <View style={styles.uncollectedCard}>
                    <Text style={styles.uncollectedOwner}>{item.owner_name}</Text>
                    <Text style={styles.uncollectedQr}>{item.qr_code}</Text>
                    <Text style={styles.uncollectedReason}>{`Alasan: ${reasonLabel}`}</Text>
                    <AppButton
                      label="Jemput Sekarang"
                      icon="restore"
                      onPress={() => handleReopen(item)}
                      loading={reopeningId === item.id}
                      fullWidth
                    />
                  </View>
                );
              }}
              ListEmptyComponent={
                !uncollectedLoading ? (
                  <View style={styles.emptyContainer}>
                    <View style={styles.emptyIcon}>
                      <Icon
                        name={'clipboard-check-outline'}
                        size={44}
                        color={Colors.brand.deepGreen}
                      />
                    </View>
                    <Text style={styles.emptyTitle}>Tidak ada tugas tertunda</Text>
                    <Text style={styles.emptyText}>
                      Tugas yang Anda tandai tidak dijemput pada {periodLabel} akan muncul di sini.
                    </Text>
                  </View>
                ) : undefined
              }
              refreshControl={
                <RefreshControl
                  refreshing={uncollectedLoading}
                  onRefresh={fetchUncollected}
                  colors={[refreshing ? 'transparent' : Colors.brand.emerald]}
                  progressBackgroundColor={refreshing ? 'transparent' : undefined}
                  tintColor="transparent"
                />
              }
              showsVerticalScrollIndicator={false}
            />
          ) : (
            <FlatList
              data={visitsThisPeriod}
              keyExtractor={item => item.id}
              contentContainerStyle={[
                styles.listContent,
                Platform.OS === 'android' && styles.androidListContent,
                {paddingBottom: listBottomPadding},
              ]}
              ListHeaderComponent={Platform.OS === 'android' ? filters : undefined}
              stickyHeaderIndices={Platform.OS === 'android' ? [0] : undefined}
              alwaysBounceVertical
              onScroll={
                Platform.OS === 'ios'
                  ? event => setPulling(event.nativeEvent.contentOffset.y < 0)
                  : undefined
              }
              onScrollEndDrag={() => setPulling(false)}
              scrollEventThrottle={16}
              renderItem={info => (
                <>
                  {info.index === 0 && visitHeader}
                  {renderVisitItem(info)}
                </>
              )}
              ListEmptyComponent={
                <>
                  {visitHeader}
                  {!visitsLoading && !visitsError && (
                    <View style={styles.emptyContainer}>
                      <View style={styles.emptyIcon}>
                        <Icon name="eye-check-outline" size={42} color={Colors.brand.deepGreen} />
                      </View>
                      <Text style={styles.emptyTitle}>Belum ada tindakan</Text>
                      <Text style={styles.emptyText}>
                        Catatan tindakan Dikembalikan atau Tidak Dikunjungi pada {periodLabel} akan
                        muncul di sini.
                      </Text>
                    </View>
                  )}
                </>
              }
              refreshControl={
                <RefreshControl
                  refreshing={visitsLoading}
                  onRefresh={fetchVisits}
                  colors={[refreshing ? 'transparent' : Colors.brand.emerald]}
                  progressBackgroundColor={refreshing ? 'transparent' : undefined}
                  tintColor="transparent"
                />
              }
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>
      </GestureDetector>

      {failedCorrectionsCount > 0 && !showFailedCorrections && (
        <TouchableOpacity
          accessibilityRole={'button'}
          accessibilityLabel={'Buka daftar koreksi yang ditolak server'}
          onPress={openFailedCorrections}
          style={styles.failedCorrectionBanner}>
          <Icon name={'pencil-off'} size={18} color={Colors.status.error} />
          <Text style={styles.failedCorrectionText}>
            {failedCorrectionsCount} koreksi ditolak server — ketuk untuk detail
          </Text>
          <Icon name={'chevron-right'} size={20} color={Colors.status.error} />
        </TouchableOpacity>
      )}

      <HistoryCorrectionFailureModal
        visible={showFailedCorrections}
        items={failedCorrectionItems}
        onClose={() => setShowFailedCorrections(false)}
        onDismiss={dismissFailedCorrection}
      />

      {correctionModal}
      {visitCorrectionModal}

      <HistoryFailureModal
        failureItem={failureItem}
        isSubmitting={isSubmitting}
        onClose={() => setFailureItem(null)}
        onRetry={handleRetryFailure}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: Colors.surface.page},
  listWrap: {flex: 1, position: 'relative'},
  header: {
    paddingHorizontal: Layout.screenPadding,
    paddingBottom: Spacing.md,
    borderBottomLeftRadius: Radius.hero,
    borderBottomRightRadius: Radius.hero,
  },
  heroRefresh: {
    position: 'absolute',
    right: Layout.screenPadding,
  },
  headerTitle: {
    ...Typography.heading1,
    color: Colors.text.white,
    fontSize: 23,
    lineHeight: 29,
  },
  headerSubtitle: {
    ...Typography.body,
    color: Colors.text.white,
    opacity: 0.86,
    marginTop: Spacing.xs,
  },
  headerSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface.card,
    borderRadius: Radius.lg,
    padding: Spacing.sm,
    paddingHorizontal: Spacing.md,
    minHeight: ComponentSizes.fieldHeight,
    gap: ComponentSizes.fieldIconGap,
    marginTop: Spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryValue: {...Typography.heading2, color: Colors.brand.deepGreen},
  summaryLabel: {...Typography.caption, color: Colors.brand.deepGreen, marginLeft: Spacing.sm},
  filterWrap: {
    ...(Platform.OS === 'android'
      ? {
          height: HISTORY_FILTERS_HEIGHT + Spacing.xl,
          paddingTop: Spacing.sm,
        }
      : {
          position: 'absolute' as const,
          top: Spacing.sm,
          left: 0,
          right: 0,
          zIndex: 10,
          paddingHorizontal: Layout.screenPadding,
        }),
  },
  historyFilters: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  historyFilter: {
    flex: 1,
    minWidth: 0,
    minHeight: HISTORY_FILTERS_HEIGHT,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border.warm,
    backgroundColor: Colors.surface.card,
    ...Shadows.medium,
  },
  historyFilterSelected: {
    borderColor: Colors.brand.deepGreen,
    backgroundColor: Colors.brand.deepGreen,
  },
  historyFilterLabel: {
    ...Typography.caption,
    color: Colors.text.secondary,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  historyFilterLabelSelected: {color: Colors.text.inverse},
  historyFilterCount: {
    ...Typography.label,
    color: Colors.text.primary,
    fontSize: 13,
    lineHeight: 17,
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  historyFilterCountSelected: {color: Colors.brand.mutedSand},
  uncollectedCard: {
    backgroundColor: Colors.surface.card,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.border.warm,
    gap: Spacing.sm,
    ...Shadows.medium,
  },
  uncollectedOwner: {...Typography.body, fontWeight: '700', color: Colors.text.primary},
  uncollectedQr: {...Typography.caption, color: Colors.text.muted, marginTop: 2},
  uncollectedReason: {
    ...Typography.caption,
    color: Colors.status.warning,
    backgroundColor: Colors.surface.warningSoft,
    borderRadius: Radius.md,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  listContent: {
    paddingHorizontal: Layout.screenPadding,
    paddingTop: HISTORY_FILTERS_HEIGHT + Spacing.xl,
    flexGrow: 1,
  },
  androidListContent: {paddingTop: 0},
  sectionTitle: {
    ...Typography.heading3,
    color: Colors.brand.deepGreen,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  sectionTitleFirst: {marginTop: Spacing.md},
  visitListHeader: {
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  visitListTitle: {...Typography.heading3, color: Colors.brand.deepGreen},
  visitListSubtitle: {
    ...Typography.caption,
    color: Colors.text.secondary,
    marginTop: Spacing.xs,
  },
  visitRowCard: {
    backgroundColor: Colors.surface.card,
    borderWidth: 1,
    borderColor: Colors.border.warm,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    ...Shadows.medium,
  },
  visitTextWrap: {minWidth: 0},
  visitTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  visitOwner: {
    ...Typography.bodySmall,
    color: Colors.text.primary,
    fontWeight: '700',
    flex: 1,
  },
  visitOutcome: {
    ...Typography.caption,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    fontWeight: '700',
    overflow: 'hidden',
  },
  visitOutcomeCollected: {
    color: Colors.status.success,
    backgroundColor: Colors.surface.successSubtle,
    borderColor: 'rgba(23, 107, 56, 0.3)',
  },
  visitOutcomeEmpty: {
    color: Colors.status.warning,
    backgroundColor: Colors.surface.warningSoft,
    borderColor: 'rgba(138, 90, 0, 0.3)',
  },
  visitOutcomeReturned: {
    color: Colors.brand.mutedTeal,
    backgroundColor: 'rgba(107, 158, 159, 0.15)',
    borderColor: 'rgba(107, 158, 159, 0.3)',
  },
  visitOutcomeUnvisited: {
    color: Colors.status.error,
    backgroundColor: Colors.surface.errorSoft,
    borderColor: 'rgba(180, 35, 24, 0.3)',
  },
  visitDescription: {
    ...Typography.caption,
    color: Colors.text.secondary,
    marginTop: 2,
  },
  visitFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.xs,
  },
  visitSub: {...Typography.caption, color: Colors.text.secondary},
  visitNoAmount: {...Typography.caption, color: Colors.status.warning, fontWeight: '600'},
  visitCorrectionButton: {
    marginTop: Spacing.sm,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border.warm,
    backgroundColor: Colors.surface.card,
  },
  visitCorrectionText: {...Typography.caption, color: Colors.brand.deepGreen, fontWeight: '700'},
  emptyContainer: {flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 70},
  emptyIcon: {
    width: 84,
    height: 84,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface.successSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {...Typography.heading3, color: Colors.text.primary, marginTop: Spacing.md},
  emptyText: {
    ...Typography.bodySmall,
    color: Colors.text.secondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.status.error,
    margin: Spacing.md,
    padding: Spacing.sm,
    borderRadius: Radius.md,
  },
  errorText: {
    ...Typography.caption,
    color: Colors.text.white,
    flex: 1,
    marginHorizontal: Spacing.sm,
  },
  retryText: {...Typography.label, color: Colors.text.white},
  retryAction: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  loadingFooter: {paddingVertical: Spacing.lg},
  failedCorrectionBanner: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    bottom: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.surface.errorSoft,
    borderColor: Colors.status.error,
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  failedCorrectionText: {
    ...Typography.caption,
    color: Colors.status.error,
    flex: 1,
    fontWeight: '600',
  },
});

export default HistoryScreen;
