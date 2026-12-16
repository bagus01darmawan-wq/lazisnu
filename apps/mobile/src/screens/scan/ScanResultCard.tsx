import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {CanCondition, type Task} from '@lazisnu/shared-types';
import {AppButton} from '../../components/ui';
import {Colors, Radius, Spacing, Typography} from '../../theme';

import {KalengInfoCard} from './KalengInfoCard';

export interface ScanResultCardProps {
  task: Task;
  /** Tandai kaleng tidak dijemput untuk periode berjalan. */
  onSkip: (task: Task) => void;
  onContinue: (task: Task, initialOutcome?: 'BERISI' | 'KOSONG') => void;
  /** Konfirmasi pengembalian fisik kaleng. */
  onReturned: (task: Task) => void;
  /** Tidak Dikunjungi dengan alasan. */
  onVisitSkip: (task: Task) => void;
  visiting: boolean;
}

export const ScanResultCard: React.FC<ScanResultCardProps> = ({
  task,
  onSkip,
  onContinue,
  onReturned,
  onVisitSkip,
  visiting,
}) => {
  return (
    <View style={styles.resultContainer}>
      <View style={styles.successIcon}>
        <Icon name="check" size={48} color={Colors.status.success} />
      </View>

      <Text style={styles.successTitle}>QR Code Terdeteksi!</Text>

      <KalengInfoCard task={task} />

      {task.kind === 'VISIT' || task.condition === CanCondition.NON_AKTIF ? (
        <View style={styles.actionButtons}>
          <AppButton
            label="Kaleng Isi"
            icon="cash-multiple"
            onPress={() => onContinue(task)}
            fullWidth
          />
          <AppButton
            label="Kaleng Kosong"
            icon="bottle-soda-outline"
            variant="outline"
            onPress={() => onContinue(task, 'KOSONG')}
            fullWidth
            disabled={visiting}
          />
          <AppButton
            label="Kaleng Dikembalikan"
            icon="package-down"
            variant="outline"
            onPress={() => onReturned(task)}
            fullWidth
            disabled={visiting}
          />
          <AppButton
            label="Tidak Dikunjungi"
            icon="map-marker-off-outline"
            variant="outline"
            onPress={() => onVisitSkip(task)}
            fullWidth
            disabled={visiting}
          />
        </View>
      ) : (
        <View style={styles.actionButtons}>
          <AppButton
            label="Tidak Dijemput"
            variant="outline"
            onPress={() => onSkip(task)}
            fullWidth
          />
          <AppButton
            label="Lanjutkan"
            icon="arrow-right"
            onPress={() => onContinue(task)}
            fullWidth
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  resultContainer: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.lg,
  },
  successIcon: {
    width: 72,
    height: 72,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface.successSubtle,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  successTitle: {
    ...Typography.heading2,
    color: Colors.brand.deepGreen,
    textAlign: 'center',
    marginBottom: Spacing.lg,
  },
  actionButtons: {
    marginTop: Spacing.lg,
    gap: Spacing.md,
  },
});

export default ScanResultCard;
