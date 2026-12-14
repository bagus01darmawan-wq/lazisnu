import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  ToastAndroid,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import LinearGradient from 'react-native-linear-gradient';
import type {Task} from '@lazisnu/shared-types';
import {useTasksStore, useSyncStore, usePeriodStore} from '../stores';
import {Colors, ComponentSizes, Layout, Radius, Shadows, Spacing, Typography} from '../theme';
import type {MainNavigationProp} from '../navigation/types';
import {TaskItem, TaskSearchBar} from './tasks';
import {SyncIssuesSheet} from '../components/SyncIssuesSheet';
import {SyncStatusModal} from '../components/SyncStatusModal';
import {matchesTaskQuery} from '../utils';

const TASK_FILTERS_HEIGHT = 54;

const TasksScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<MainNavigationProp>();
  const {
    pendingCount,
    permanentFailedCount,
    pendingCorrectionsCount,
    failedCorrectionsCount,
    pendingActionsCount,
    failedActionsCount,
    checkStatus,
    triggerSync,
  } = useSyncStore();
  const totalSyncIssues =
    pendingCount +
    permanentFailedCount +
    pendingCorrectionsCount +
    failedCorrectionsCount +
    pendingActionsCount +
    failedActionsCount;
  const {
    tasks,
    fetchTasks,
    loadMore,
    isLoading,
    error,
    page,
    totalPages,
    fetchStats,
    reorderTasks,
  } = useTasksStore();
  const refreshPeriod = usePeriodStore(state => state.refresh);
  const [searchQuery, setSearchQuery] = useState('');
  const [issuesVisible, setIssuesVisible] = useState(false);
  const [syncStatusVisible, setSyncStatusVisible] = useState(false);
  const syncWaiting = pendingCount + pendingCorrectionsCount + pendingActionsCount;
  const syncReview = permanentFailedCount + failedCorrectionsCount + failedActionsCount;
  const [pulling, setPulling] = useState(false);
  const [refreshingByPull, setRefreshingByPull] = useState(false);
  const refreshing = refreshingByPull || (isLoading && page === 1);

  // Refetch setiap kali tab kembali fokus: layar tab tidak pernah di-unmount,
  // dan aksi di layar lain (jemput, reopen dari Riwayat) mengubah data tugas —
  // tanpa ini daftar basi sampai pengguna swipe-refresh sendiri.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        await refreshPeriod();
        if (cancelled) return;
        const display = usePeriodStore.getState().context?.display_period;
        fetchTasks();
        fetchStats(display);
        checkStatus();
      })();
      return () => {
        cancelled = true;
      };
    }, [checkStatus, fetchTasks, fetchStats, refreshPeriod]),
  );

  const copyToClipboard = useCallback((text: string) => {
    Clipboard.setString(text);
    ToastAndroid.show('Kode QR disalin', ToastAndroid.SHORT);
  }, []);

  // Satu daftar tugas: Aktif dan Masa jeda adalah penjemputan yang sama.
  const filteredTasks = tasks.filter(task => matchesTaskQuery(task, searchQuery));

  // Pengganti drag-reorder: react-native-draggable-flatlist 4.0.3 tidak
  // kompatibel dengan reanimated 4 + gesture-handler 3 (scroll daftar mati
  // total — diuji 2026-10-25; upstream tidak aktif sejak Mei 2025). Urutan
  // pribadi kini dipindah lewat menu tekan-lama pada kartu tugas.
  const showReorderMenu = useCallback(
    (task: Task) => {
      const currentTasks = useTasksStore.getState().tasks;
      const index = currentTasks.findIndex(t => t.id === task.id);
      if (index < 0) return;
      const move = (to: number) => {
        const next = [...currentTasks];
        const [moved] = next.splice(index, 1);
        if (moved) next.splice(to, 0, moved);
        reorderTasks(next.map(t => t.id));
      };
      const buttons: Array<{
        text: string;
        onPress?: () => void;
        style?: 'cancel' | 'default' | 'destructive';
      }> = [];
      if (index > 0) {
        buttons.push({text: 'Naikkan', onPress: () => move(index - 1)});
      }
      if (index < currentTasks.length - 1) {
        buttons.push({text: 'Turunkan', onPress: () => move(index + 1)});
      }
      buttons.push({text: 'Batal', style: 'cancel'});
      Alert.alert(task.owner_name, 'Pindahkan urutan tugas ini?', buttons);
    },
    [reorderTasks],
  );

  const renderTaskItem = useCallback(
    ({item}: {item: Task}) => (
      <TaskItem
        item={item}
        onCopy={copyToClipboard}
        onPress={task => navigation.navigate('TaskDetail', {task})}
        onLongPressDrag={() => showReorderMenu(item)}
      />
    ),
    [copyToClipboard, navigation, showReorderMenu],
  );

  const renderEmpty = () => (
    <View style={styles.emptyContainer}>
      <View style={styles.emptyIcon}>
        <Icon name={'clipboard-check-outline'} size={44} color={Colors.brand.deepGreen} />
      </View>
      <Text style={styles.emptyTitle}>Semua tugas selesai</Text>
      <Text style={styles.emptyText}>Tidak ada penjemputan yang masih menunggu.</Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={[Colors.brand.heroStart, Colors.brand.deepGreen, Colors.brand.heroEnd]}
        style={[styles.header, {paddingTop: insets.top + Spacing.lg}]}>
        <View style={styles.titleRow}>
          <View style={styles.titleColumn}>
            <Text style={styles.headerTitle}>Daftar Tugas</Text>
            <Text style={styles.headerSubtitle}>
              {isLoading && page === 1
                ? 'Memuat penugasan...'
                : `${filteredTasks.length} tugas ditampilkan`}
            </Text>
          </View>
          {(refreshing || pulling) && (
            <ActivityIndicator
              accessibilityLabel="Memuat ulang tugas"
              color={Colors.text.white}
              style={styles.heroRefresh}
            />
          )}
          <TouchableOpacity
            accessibilityRole={totalSyncIssues ? 'button' : undefined}
            accessibilityLabel={
              totalSyncIssues ? `${totalSyncIssues} data belum tersinkronisasi` : undefined
            }
            disabled={!totalSyncIssues}
            activeOpacity={totalSyncIssues ? 0.8 : 1}
            onPress={() => setSyncStatusVisible(true)}
            style={styles.iconButton}>
            <Icon
              name={
                permanentFailedCount || failedCorrectionsCount || failedActionsCount
                  ? 'cloud-alert'
                  : pendingCount || pendingCorrectionsCount || pendingActionsCount
                    ? 'cloud-sync-outline'
                    : 'cloud-check-outline'
              }
              size={28}
              color={Colors.text.white}
            />
            {!!totalSyncIssues && (
              <View style={styles.syncCountBadge}>
                <Text style={styles.syncCountText}>{totalSyncIssues}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        <TaskSearchBar
          searchQuery={searchQuery}
          onChangeText={setSearchQuery}
          onClear={() => setSearchQuery('')}
        />
      </LinearGradient>

      {!!error && !isLoading && (
        <TouchableOpacity
          accessibilityRole={'button'}
          accessibilityLabel={'Coba lagi memuat tugas'}
          onPress={() => fetchTasks()}
          style={styles.errorBanner}>
          <Icon name={'alert-circle-outline'} size={20} color={Colors.status.error} />
          <Text style={styles.errorText}>{error}</Text>
          <Text style={styles.retryText}>Coba lagi</Text>
        </TouchableOpacity>
      )}

      <View style={styles.listWrap}>
        <FlatList
          data={filteredTasks}
          renderItem={renderTaskItem}
          keyExtractor={item => item.id}
          contentContainerStyle={[
            styles.listContainer,
            Platform.OS === 'android' && styles.androidListContainer,
          ]}
          alwaysBounceVertical
          onScroll={
            Platform.OS === 'ios'
              ? event => setPulling(event.nativeEvent.contentOffset.y < 0)
              : undefined
          }
          onScrollEndDrag={() => setPulling(false)}
          scrollEventThrottle={16}
          ListEmptyComponent={isLoading ? undefined : renderEmpty}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshingByPull(true);
                try {
                  const request = fetchTasks();
                  fetchStats();
                  checkStatus();
                  await request;
                } finally {
                  setRefreshingByPull(false);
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
          maxToRenderPerBatch={10}
          windowSize={5}
        />
      </View>
      <SyncStatusModal
        visible={syncStatusVisible}
        onClose={() => setSyncStatusVisible(false)}
        waiting={syncWaiting}
        review={syncReview}
        onRetry={triggerSync}
        onDetail={() => setIssuesVisible(true)}
      />
      <SyncIssuesSheet visible={issuesVisible} onClose={() => setIssuesVisible(false)} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface.page,
  },
  header: {
    overflow: 'hidden',
    paddingHorizontal: Layout.screenPadding,
    paddingBottom: Spacing.md,
    borderBottomLeftRadius: Radius.hero,
    borderBottomRightRadius: Radius.hero,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  titleColumn: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  heroRefresh: {
    marginRight: Spacing.sm,
    marginTop: Spacing.sm,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncCountBadge: {
    position: 'absolute',
    right: -5,
    top: -5,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.status.error,
  },
  syncCountText: {
    ...Typography.caption,
    color: Colors.text.white,
    fontWeight: '700',
    fontSize: 11,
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
  listWrap: {
    flex: 1,
    position: 'relative',
  },
  filterWrap: {
    ...(Platform.OS === 'android'
      ? {
          height: TASK_FILTERS_HEIGHT + Spacing.xl,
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
  taskFilters: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  taskFilter: {
    flex: 1,
    minWidth: 0,
    minHeight: TASK_FILTERS_HEIGHT,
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
  taskFilterSelected: {
    borderColor: Colors.brand.deepGreen,
    backgroundColor: Colors.brand.deepGreen,
  },
  taskFilterLabel: {
    ...Typography.caption,
    color: Colors.text.secondary,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  taskFilterLabelSelected: {
    color: Colors.text.inverse,
  },
  taskFilterCount: {
    ...Typography.label,
    color: Colors.text.primary,
    fontSize: 13,
    lineHeight: 17,
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  taskFilterCountSelected: {
    color: Colors.brand.mutedSand,
  },
  listContainer: {
    paddingHorizontal: Layout.screenPadding,
    paddingTop: TASK_FILTERS_HEIGHT + Spacing.xl,
    paddingBottom: ComponentSizes.bottomTabHeight + Spacing.xxl,
    flexGrow: 1,
  },
  androidListContainer: {
    paddingTop: 0,
  },
  listSectionTitle: {
    ...Typography.heading3,
    color: Colors.brand.deepGreen,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  errorBanner: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Layout.screenPadding,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface.errorSoft,
  },
  errorText: {
    flex: 1,
    ...Typography.caption,
    color: Colors.status.error,
  },
  retryText: {
    ...Typography.label,
    color: Colors.status.error,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingBottom: 80,
  },
  emptyIcon: {
    width: 84,
    height: 84,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface.successSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    ...Typography.heading3,
    color: Colors.text.primary,
    marginTop: Spacing.md,
  },
  emptyText: {
    ...Typography.bodySmall,
    color: Colors.text.secondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    lineHeight: 20,
  },
  loadingFooter: {
    paddingVertical: Spacing.lg,
  },
});

export default TasksScreen;
