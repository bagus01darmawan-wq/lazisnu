import React, {useEffect, useState} from 'react';
import {Alert, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation, useRoute, RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import NetInfo from '@react-native-community/netinfo';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {AppButton, AppHeader, SkipReasonSheet} from '../components/ui';
import type {SkipReasonCode} from '../components/ui';
import {usePeriodStore, useTasksStore} from '../stores';
import {collectionService, tasksService} from '../services/api';
import {actionQueue} from '../services/offline/actionQueue';
import {CanCondition, CanVisitOutcome, AssignmentStatus} from '@lazisnu/shared-types';
import type {ProposalStatusResponse, Task} from '@lazisnu/shared-types';
import {KalengInfoCard} from './scan';
import {Colors, Radius, Spacing, Typography} from '../theme';
import {periodKeyOf} from '../utils/format';
import type {RootStackParamList} from '../navigation/types';

/**
 * Detail Penjemputan — dibuka dengan menekan KARTU TUGAS (belum dijemput)
 * di halaman Tugas. Variasi dari "Detail Kaleng" hasil scan:
 * TANPA ikon centang & "QR Code Terdeteksi!" (itu eksklusif alur kamera),
 * ditambah baris Periode dan aksi tidak-lanjut / lanjutkan.
 */
const TaskDetailScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'TaskDetail'>>();
  const {task} = route.params;
  const insets = useSafeAreaInsets();
  const displayPeriod = usePeriodStore(state => state.context?.display_period);

  const [skipSheetMode, setSkipSheetMode] = useState<'skip' | 'visit' | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [visiting, setVisiting] = useState(false);
  const [serverDetails, setServerDetails] = useState<{
    key: string;
    owner_whatsapp: string;
    period: string;
  } | null>(null);
  const [proposal, setProposal] = useState<NonNullable<ProposalStatusResponse['proposal']> | null>(
    null,
  );

  // Status usulan kondisi terbaru untuk tugas ini (on-demand, gagal senyap —
  // banner hanya pelengkap, bukan penghalang alur utama).
  // B2: untuk visit-task (kaleng NON_AKTIF), task.id MUNGKIN id sintetis
  // "visit-<can_id>" bila backend belum menyediakan assignment_id. Jangan
  // kirim id sintetis ke endpoint assignment — itu UUID di DB (invalid input
  // → crash). Hanya panggil bila id ini assignment asli.
  const isVisitTask =
    task.condition === CanCondition.NON_AKTIF || task.kind === 'VISIT' || task.is_visit_task;
  const isVisitTaskWithoutAssignment = !!(isVisitTask && task.id.startsWith('visit-'));
  const detailKey = `${task.id}:${task.qr_code}:${task.period}`;

  // Task lama/offline kadang belum membawa owner_whatsapp atau period. Ambil ulang
  // detail dari endpoint scan milik petugas; bila jaringan gagal, konteks periode
  // tampilan tetap menjadi fallback dan nomor ditandai jelas sebagai belum ada.
  useEffect(() => {
    let cancelled = false;
    if (task.owner_whatsapp?.trim() && task.period?.trim()) {
      return () => {
        cancelled = true;
      };
    }

    tasksService
      .getTaskByQR(task.qr_code)
      .then(res => {
        if (!cancelled && res.success && res.data) {
          setServerDetails({
            key: detailKey,
            owner_whatsapp: res.data.owner_whatsapp,
            period: res.data.period,
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [detailKey, task.owner_whatsapp, task.period, task.qr_code]);

  const currentServerDetails = serverDetails?.key === detailKey ? serverDetails : null;

  const detailTask: Task = {
    ...task,
    owner_whatsapp:
      task.owner_whatsapp?.trim() || currentServerDetails?.owner_whatsapp?.trim() || '',
    period:
      task.period?.trim() ||
      currentServerDetails?.period?.trim() ||
      (displayPeriod ? periodKeyOf(displayPeriod) : ''),
  };

  useEffect(() => {
    let cancelled = false;
    if (isVisitTaskWithoutAssignment) {
      return;
    }
    tasksService
      .getProposalStatus(task.id)
      .then(res => {
        if (!cancelled && res.success && res.data?.proposal) {
          setProposal(res.data.proposal);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [task.id, isVisitTaskWithoutAssignment]);

  const handleSkip = () => {
    setSkipSheetMode('skip');
  };

  // Tindakan NON_AKTIF dipisahkan dari submit ordinary. ISI tetap diarahkan
  // ke CollectionScreen agar nominal dan kondisi fisik berada dalam satu transaksi.
  const visitAlreadyCollectedThisPeriod = !!(
    isVisitTask &&
    task.assignment_status &&
    task.assignment_status !== AssignmentStatus.ACTIVE
  );

  const submitVisitOutcome = async (
    outcome: Exclude<CanVisitOutcome, 'ISI'>,
    reasonCode?: SkipReasonCode,
    notes?: string,
  ) => {
    setVisiting(true);
    try {
      const netInfo = await NetInfo.fetch();
      const isOnline = !!(netInfo.isConnected && netInfo.isInternetReachable);
      const createdAt = new Date().toISOString();
      const assignmentId = task.id.startsWith('visit-') ? undefined : task.id;
      const queued = actionQueue.enqueueVisit({
        can_id: task.can_id,
        qr_code: task.qr_code,
        owner_name: task.owner_name,
        outcome,
        reason_code: reasonCode,
        notes,
        assignment_id: assignmentId,
        period: task.period,
        created_at: createdAt,
      });
      if (queued.status !== 'queued') {
        Alert.alert(
          queued.status === 'conflict' ? 'Tindakan Perlu Diperiksa' : 'Sudah Menunggu',
          queued.status === 'conflict'
            ? `Tindakan ${queued.existing.outcome} untuk tugas ini masih tersimpan. Selesaikan tindakan tersebut sebelum memilih hasil lain.`
            : `Tindakan ${queued.existing.outcome} untuk tugas ini sudah tersimpan di perangkat.`,
        );
        return;
      }
      if (!isOnline) {
        Alert.alert(
          'Tersimpan di Perangkat',
          'Tindakan tersimpan di perangkat dan menunggu dikirim saat internet tersedia.',
          [{text: 'OK', onPress: () => navigation.goBack()}],
        );
        return;
      }
      const res = await collectionService.recordCanVisit(
        task.can_id,
        outcome,
        notes,
        assignmentId,
        {
          offline_id: queued.offline_id,
          visited_at: createdAt,
        },
        reasonCode,
      );
      if (res.success && res.data?.offline_id === queued.offline_id) {
        actionQueue.acknowledgeVisit(queued.offline_id);
        const message = res.data.message || 'Tindakan kaleng tersimpan.';
        Alert.alert('Tindakan Tercatat', message, [
          {text: 'OK', onPress: () => navigation.goBack()},
        ]);
        return;
      }
      const stored = actionQueue.getQueue().find(item => item.offline_id === queued.offline_id);
      const permanentCodes = new Set([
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
      const errorCode = res.error?.code || '';
      if (!res.success && permanentCodes.has(errorCode) && stored) {
        actionQueue.moveToFailedPermanent([
          {...stored, error_message: res.error?.message || 'Tindakan ditolak server.'},
        ]);
        Alert.alert('Perlu Diperiksa', res.error?.message || 'Tindakan ditolak server.');
        return;
      }
      Alert.alert(
        'Menunggu Konfirmasi Server',
        res.error?.message ||
          'Tindakan masih tersimpan di perangkat. Akan dikirim ulang dengan identitas yang sama.',
        [{text: 'OK', onPress: () => navigation.goBack()}],
      );
    } catch (error) {
      Alert.alert(
        'Gagal Mencatat',
        error instanceof Error ? error.message : 'Gagal menyimpan tindakan kaleng.',
      );
    } finally {
      setVisiting(false);
    }
  };

  const handleFilled = () => {
    if (visitAlreadyCollectedThisPeriod) {
      Alert.alert(
        'Sudah Dijemput Periode Ini',
        'Kaleng ini sudah dijemput pada periode berjalan. Hubungi admin bila nominalnya perlu dikoreksi.',
      );
      return;
    }
    navigation.navigate('Collection', {task: detailTask});
  };

  const confirmReturned = () => {
    Alert.alert(
      'Konfirmasi Pengembalian',
      'Pastikan kaleng fisik sudah Anda bawa kembali. Setelah dikonfirmasi, kaleng menjadi Nonaktif dan menunggu penerimaan admin.',
      [
        {text: 'Batal', style: 'cancel'},
        {
          text: 'Ya, Dikembalikan',
          style: 'destructive',
          onPress: () => {
            submitVisitOutcome('DIKEMBALIKAN').catch(() => {});
          },
        },
      ],
    );
  };

  const handleVisitUnvisitedConfirm = async (reasonCode: SkipReasonCode, notes: string) => {
    setSkipping(true);
    try {
      setSkipSheetMode(null);
      await submitVisitOutcome('TIDAK_DIKUNJUNGI', reasonCode, notes);
    } finally {
      setSkipping(false);
    }
  };

  const handleSkipConfirm = async (reasonCode: SkipReasonCode, notes: string) => {
    setSkipping(true);
    try {
      const result = await useTasksStore.getState().skipAssignment(task.id, reasonCode, notes);
      if (result.success) {
        setSkipSheetMode(null);
        // Segarkan daftar di belakang lalu kembali.
        useTasksStore
          .getState()
          .fetchTasks('ACTIVE')
          .catch(() => {});
        if (result.proposalId) {
          // Alasan memicu usulan kondisi: kondisi TIDAK berubah di sini,
          // admin yang memutuskan. Petugas wajib tahu statusnya menunggu.
          Alert.alert(
            'Usulan Terkirim',
            'Usulan perubahan status kaleng terkirim dan menunggu persetujuan admin.',
            [{text: 'OK', onPress: () => navigation.goBack()}],
          );
        } else {
          navigation.goBack();
        }
      } else {
        // Pesan jujur: alasan asli (server / jaringan) — bukan tuduhan sinyal.
        Alert.alert('Gagal Menandai', result.error || 'Gagal menandai kaleng. Coba lagi.');
      }
    } finally {
      setSkipping(false);
    }
  };

  return (
    <View style={styles.screen}>
      <AppHeader variant="stack" title={'Detail Tugas'} onBack={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom + Spacing.lg}]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.body}>
          <KalengInfoCard task={detailTask} showPeriod />

          {proposal ? (
            <View style={styles.proposalBox}>
              <Text style={styles.proposalTitle}>
                {proposal.status === 'PENDING'
                  ? 'Usulan menunggu persetujuan admin'
                  : proposal.status === 'APPROVED'
                    ? 'Usulan disetujui admin'
                    : 'Usulan ditolak admin'}
              </Text>
              <Text style={styles.proposalText}>
                {proposal.to_condition}
                {proposal.action_label ? ` — ${proposal.action_label}` : ''}
              </Text>
            </View>
          ) : null}

          {isVisitTask ? (
            <View style={styles.proposalBox}>
              <Text style={styles.proposalTitle}>Kaleng Masa Jeda</Text>
              <Text style={styles.proposalText}>
                Kaleng tetap dijemput. Pilih hasil setelah memeriksa kondisi fisiknya.
              </Text>
            </View>
          ) : null}

          {isVisitTask ? (
            <View style={[styles.actions, styles.visitActions]}>
              <AppButton label="Kaleng Isi" icon="cash-multiple" onPress={handleFilled} fullWidth />
              <View style={styles.secondaryActions}>
                <View style={styles.secondaryAction}>
                  <AppButton
                    label="Kosong"
                    accessibilityLabel="Kaleng Kosong"
                    variant="outline"
                    onPress={() =>
                      navigation.navigate('Collection', {
                        task: detailTask,
                        initialOutcome: 'KOSONG',
                      })
                    }
                    fullWidth
                    disabled={visiting}
                  />
                </View>
                <View style={styles.secondaryAction}>
                  <AppButton
                    label="Dikembalikan"
                    accessibilityLabel="Kaleng Dikembalikan"
                    variant="outline"
                    onPress={confirmReturned}
                    fullWidth
                    disabled={visiting}
                  />
                </View>
              </View>
              <AppButton
                label="Tidak Dikunjungi"
                accessibilityLabel="Tidak Dikunjungi"
                variant="outline"
                onPress={() => setSkipSheetMode('visit')}
                fullWidth
                disabled={visiting}
              />
            </View>
          ) : (
            <View style={styles.actions}>
              <AppButton label="Tidak Dijemput" variant="outline" onPress={handleSkip} fullWidth />
              <AppButton
                label="Lanjutkan"
                icon="arrow-right"
                onPress={() => navigation.navigate('Collection', {task: detailTask})}
                fullWidth
              />
            </View>
          )}
        </View>
      </ScrollView>

      <SkipReasonSheet
        visible={skipSheetMode !== null}
        qrCode={task.qr_code}
        loading={skipping}
        onDismiss={() => setSkipSheetMode(null)}
        onConfirm={skipSheetMode === 'visit' ? handleVisitUnvisitedConfirm : handleSkipConfirm}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.surface.page,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  body: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
  },
  proposalBox: {
    marginTop: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface.warningSoft,
  },
  proposalTitle: {
    ...Typography.label,
    color: Colors.brand.deepGreen,
  },
  proposalText: {
    ...Typography.caption,
    color: Colors.text.secondary,
    marginTop: 2,
  },
  actions: {
    marginTop: Spacing.lg,
    gap: Spacing.md,
  },
  visitActions: {
    gap: Spacing.sm,
  },
  secondaryActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  secondaryAction: {
    flex: 1,
    minWidth: 0,
  },
});

export default TaskDetailScreen;
