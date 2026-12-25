import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, Alert, Linking, StyleSheet, Text, View} from 'react-native';
import {c1Service, type BranchSubmissionRowDto} from '../services/api';
import {AppButton, AppCard, StatusBadge} from './ui';
import {formatCurrency, formatPeriod} from '../utils/format';
import {getErrorMessage} from '../utils/error';
import {Colors, Spacing, Typography} from '../theme';

/**
 * Daftar Berita Acara ranting + aksi Generate/Unduh PDF.
 *
 * Pindahan dari halaman Profil (Batch 7): rumah utama AR adalah tab Rekap,
 * tetapi komponen ini tetap dipakai AK di Profil. Daftar hanya berisi BA
 * tingkat ranting (branch_submissions) — bukan BA tingkat 2/MWC yang masih
 * ditunda. Seluruh aksi ter-scope server; tombol Generate hanya muncul untuk
 * BA yang sudah FINAL/FINAL_NOL (kedua TTD tercatat).
 */
export const BranchBaSection: React.FC<{year?: number; month?: number}> = ({year, month}) => {
  const [baRows, setBaRows] = useState<BranchSubmissionRowDto[]>([]);
  const [baLoading, setBaLoading] = useState(false);
  const [baError, setBaError] = useState<string | null>(null);
  const [baBusyId, setBaBusyId] = useState<string | null>(null);

  /** BA sah = sudah kedua tanda tangan; di luar itu server menolak terbitkan. */
  const baIsFinal = (status: string): boolean => status === 'FINAL' || status === 'FINAL_NOL';

  const loadBa = useCallback(async () => {
    setBaLoading(true);
    setBaError(null);
    try {
      /* Periode eksplisit dari display_period: daftar BA mengikuti periode
         aksi yang sama dengan banner & daftar tugas, bukan jam dinding. */
      const res = await c1Service.getBranchSubmissions(year, month);
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Gagal memuat daftar berita acara');
      }
      setBaRows(res.data);
    } catch (error) {
      setBaError(getErrorMessage(error, 'Gagal memuat daftar berita acara'));
    } finally {
      setBaLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    loadBa();
  }, [loadBa]);

  const handleGenerateBa = useCallback(
    async (row: BranchSubmissionRowDto) => {
      setBaBusyId(row.id);
      try {
        const res = await c1Service.generateBranchBaPdf(row.id);
        if (!res.success) {
          throw new Error(res.error?.message || 'Gagal menerbitkan PDF');
        }
        // Muat ulang daftar: `pdf_url` baru terisi setelah server menyimpan
        // berkas, dan itulah penanda yang memunculkan tombol Unduh.
        await loadBa();
        Alert.alert('PDF Siap', `Berita acara ${formatPeriod(row.period)} sudah diterbitkan.`);
      } catch (error) {
        Alert.alert('Gagal Menerbitkan', getErrorMessage(error, 'Tidak dapat menerbitkan PDF'));
      } finally {
        setBaBusyId(null);
      }
    },
    [loadBa],
  );

  const handleDownloadBa = useCallback(async (row: BranchSubmissionRowDto) => {
    setBaBusyId(row.id);
    try {
      // Tautan diambil tepat sebelum dibuka — umurnya hanya 600 detik.
      const res = await c1Service.getBranchBaPdf(row.id);
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Gagal menyiapkan unduhan');
      }
      // Sengaja TANPA `Linking.canOpenURL`: di Android 11+ ia mengembalikan
      // false untuk https bila `<queries>` tak dideklarasikan di manifes,
      // sehingga unduhan yang sebenarnya bisa dilaporkan "tidak ada aplikasi".
      await Linking.openURL(res.data.download_url);
    } catch (error) {
      Alert.alert('Gagal Mengunduh', getErrorMessage(error, 'Tidak dapat mengunduh PDF'));
    } finally {
      setBaBusyId(null);
    }
  }, []);

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Berita Acara</Text>
      <AppCard style={styles.card}>
        {baLoading && baRows.length === 0 ? (
          <View style={styles.stateRow}>
            <ActivityIndicator />
          </View>
        ) : null}
        {baError ? <Text style={styles.error}>{baError}</Text> : null}
        {!baLoading && !baError && baRows.length === 0 ? (
          <Text style={styles.stateRow}>Belum ada setoran ranting pada periode berjalan.</Text>
        ) : null}
        {baRows.map((row, index) => (
          <View key={row.id} style={[styles.row, index === baRows.length - 1 && styles.lastRow]}>
            <Text style={styles.branch} numberOfLines={1}>
              {row.branch_name || formatPeriod(row.period)}
            </Text>
            <View style={styles.head}>
              <Text style={styles.meta}>
                {formatPeriod(row.period)} • {formatCurrency(row.total_amount)}
              </Text>
              <StatusBadge
                status={baIsFinal(row.status) ? 'success' : 'pending'}
                label={baIsFinal(row.status) ? 'Sudah diterbitkan' : 'Belum diterbitkan'}
              />
            </View>
            {row.ba_number ? <Text style={styles.meta}>Nomor {row.ba_number}</Text> : null}
            {!baIsFinal(row.status) ? (
              <Text style={styles.warn}>
                Belum sah — masih menunggu kedua tanda tangan, jadi belum bisa diterbitkan.
              </Text>
            ) : (
              <View style={styles.actions}>
                <AppButton
                  label={baBusyId === row.id ? 'Memproses…' : 'Generate PDF'}
                  onPress={() => handleGenerateBa(row)}
                  disabled={baBusyId !== null}
                  loading={baBusyId === row.id}
                />
                {/* Muncul hanya setelah server benar-benar menyimpan berkas
                    (`pdf_url` terisi) — itulah "proses selesai" yang diminta. */}
                {row.pdf_url ? (
                  <AppButton
                    label={'Unduh PDF'}
                    icon={'download'}
                    variant={'outline'}
                    onPress={() => handleDownloadBa(row)}
                    disabled={baBusyId !== null}
                  />
                ) : null}
              </View>
            )}
          </View>
        ))}
      </AppCard>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {gap: Spacing.sm},
  title: {...Typography.heading3, color: Colors.brand.deepGreen},
  card: {padding: 0, borderWidth: 1, borderColor: Colors.border.warm},
  stateRow: {padding: Spacing.md},
  error: {...Typography.body, color: Colors.status.error, padding: Spacing.md},
  row: {
    padding: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border.warm,
  },
  lastRow: {borderBottomWidth: 0},
  branch: {...Typography.body, color: Colors.text.primary, fontWeight: '700'},
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginTop: 2,
  },
  meta: {...Typography.caption, color: Colors.text.secondary, flex: 1},
  warn: {...Typography.caption, color: Colors.status.warning, marginTop: Spacing.xs},
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
});

export default BranchBaSection;
