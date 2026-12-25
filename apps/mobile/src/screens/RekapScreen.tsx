import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  c1Service,
  type BaTextDto,
  type BranchDashboardDto,
  type MwcRecapDto,
  type RantingSetoranItemDto,
} from '../services/api';
import {AppCard} from '../components/ui/AppCard';
import {AppHeader} from '../components/ui/AppHeader';
import {AppButton} from '../components/ui/AppButton';
import {AppTextInput} from '../components/ui/AppTextInput';
import {StatusBadge} from '../components/ui/StatusBadge';
import {BaPreviewSheet} from '../components/BaPreviewSheet';
import {BranchBaSection} from '../components/BranchBaSection';
import {Colors, ComponentSizes, Radius, Spacing, Typography} from '../theme';
import {formatCurrency, formatPeriod, periodKeyOf} from '../utils/format';
import {getErrorMessage} from '../utils/error';
import {useAuthStore, usePeriodStore} from '../stores';
import {useAndroidKeyboardLift} from '../hooks/useAndroidKeyboardLift';

/**
 * C1-T9 — Layar Manager.
 * ADMIN_KECAMATAN: 2 kartu rekap MWC (FINAL saja). ADMIN_RANTING: daftar
 * setoran PPK rantingnya (semua status), baca BA, force-finalize yang macet,
 * dan buka kembali FINAL — keduanya dengan sheet alasan + konfirmasi.
 */
export const RekapScreen: React.FC = () => {
  const role = useAuthStore(state => state.user?.role);
  const [recap, setRecap] = useState<MwcRecapDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Bagian Admin Ranting — daftar setoran PPK rantingnya.
  const [arItems, setArItems] = useState<RantingSetoranItemDto[]>([]);
  const [arLoading, setArLoading] = useState(false);
  const [arError, setArError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Ringkasan agregat ranting (GET /admin/branch/dashboard) untuk AR.
  const [dash, setDash] = useState<BranchDashboardDto | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState<string | null>(null);

  // Pratinjau BA baca-saja untuk AR (tanpa onSign — AR tidak menandatangani).
  const [previewItem, setPreviewItem] = useState<RantingSetoranItemDto | null>(null);
  const [previewBa, setPreviewBa] = useState<BaTextDto | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Sheet alasan + konfirmasi untuk force-finalize dan reopen (bukan Alert.prompt).
  const [reasonMode, setReasonMode] = useState<'force' | 'reopen' | null>(null);
  const [reasonTarget, setReasonTarget] = useState<RantingSetoranItemDto | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [reasonBusy, setReasonBusy] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const keyboardHeight = useAndroidKeyboardLift();

  const displayYear = usePeriodStore(state => state.context?.display_period.year);
  const displayMonth = usePeriodStore(state => state.context?.display_period.month);
  const refreshPeriod = usePeriodStore(state => state.refresh);
  const displayKey =
    displayYear && displayMonth ? periodKeyOf({year: displayYear, month: displayMonth}) : null;

  const loadRanting = useCallback(async () => {
    setArLoading(true);
    setArError(null);
    try {
      const res = await c1Service.getRantingSetoran(displayYear, displayMonth);
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Gagal memuat daftar setoran');
      }
      setArItems(res.data.items);
    } catch (e: unknown) {
      setArError(getErrorMessage(e, 'Gagal memuat daftar setoran'));
    } finally {
      setArLoading(false);
      setIsLoading(false);
    }
  }, [displayYear, displayMonth]);

  const loadDashboard = useCallback(async () => {
    setDashLoading(true);
    setDashError(null);
    try {
      const res = await c1Service.getBranchDashboard(displayYear, displayMonth);
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Gagal memuat ringkasan ranting');
      }
      setDash(res.data);
    } catch (e: unknown) {
      setDashError(getErrorMessage(e, 'Gagal memuat ringkasan ranting'));
    } finally {
      setDashLoading(false);
    }
  }, [displayYear, displayMonth]);

  const load = useCallback(async () => {
    if (role === 'ADMIN_RANTING') {
      await Promise.all([loadRanting(), loadDashboard()]);
      return;
    }
    if (role !== 'ADMIN_KECAMATAN') {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await c1Service.getLaporanMwc(displayYear, displayMonth);
      if (!res.success || !res.data) throw new Error(res.error?.message || 'Gagal memuat rekap');
      setRecap(res.data);
    } catch (e: unknown) {
      setError(getErrorMessage(e, 'Gagal memuat rekap'));
    } finally {
      setIsLoading(false);
    }
  }, [displayMonth, displayYear, role, loadRanting, loadDashboard]);

  useEffect(() => {
    refreshPeriod();
    load();
  }, [load, refreshPeriod]);

  const openPreview = async (item: RantingSetoranItemDto) => {
    setPreviewItem(item);
    setPreviewBa(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const res = await c1Service.getBeritaAcara(item.submission_id);
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Gagal memuat berita acara');
      }
      setPreviewBa(res.data);
    } catch (e: unknown) {
      setPreviewError(getErrorMessage(e, 'Gagal memuat berita acara'));
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    setPreviewItem(null);
    setPreviewBa(null);
    setPreviewError(null);
  };

  const downloadPdf = async (item: RantingSetoranItemDto) => {
    setDownloadingId(item.submission_id);
    setActionError(null);
    try {
      const res = await c1Service.getPdf(item.submission_id);
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Gagal menyiapkan unduhan');
      }
      // Sengaja tanpa canOpenURL — pola sama dengan KeuanganScreen/SetoranScreen.
      await Linking.openURL(res.data.download_url);
    } catch (e: unknown) {
      setActionError(getErrorMessage(e, 'Tidak dapat mengunduh berita acara'));
    } finally {
      setDownloadingId(null);
    }
  };

  const openReason = (mode: 'force' | 'reopen', item: RantingSetoranItemDto) => {
    setReasonMode(mode);
    setReasonTarget(item);
    setReasonText('');
    setReasonError(null);
  };

  const closeReason = () => {
    if (reasonBusy) return;
    setReasonMode(null);
    setReasonTarget(null);
    setReasonText('');
    setReasonError(null);
  };

  const submitReason = async () => {
    if (!reasonMode || !reasonTarget) return;
    const reason = reasonText.trim();
    const minLength = reasonMode === 'force' ? 5 : 10;
    if (reason.length < minLength) {
      setReasonError(
        reasonMode === 'force'
          ? 'Alasan force minimal 5 karakter.'
          : 'Alasan buka kembali minimal 10 karakter.',
      );
      return;
    }
    setReasonBusy(true);
    setReasonError(null);
    try {
      const res =
        reasonMode === 'force'
          ? await c1Service.forceFinalizePpk(reasonTarget.submission_id, {
              force_reason: reason,
              expected_version: reasonTarget.version,
            })
          : await c1Service.reopenPpk(reasonTarget.submission_id, {
              reason,
              expected_version: reasonTarget.version,
            });
      if (!res.success) {
        throw new Error(
          res.error?.message ||
            (reasonMode === 'force'
              ? 'Gagal memfinalkan setoran'
              : 'Gagal membuka kembali setoran'),
        );
      }
      setReasonMode(null);
      setReasonTarget(null);
      setReasonText('');
      await loadRanting();
    } catch (e: unknown) {
      setReasonError(
        getErrorMessage(
          e,
          reasonMode === 'force' ? 'Gagal memfinalkan setoran' : 'Gagal membuka kembali setoran',
        ),
      );
    } finally {
      setReasonBusy(false);
    }
  };

  const reasonMinLength = reasonMode === 'force' ? 5 : 10;
  const reasonCanSubmit = reasonText.trim().length >= reasonMinLength && !reasonBusy;

  return (
    <View style={styles.container}>
      <AppHeader title="Rekap" variant="main" />
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl refreshing={isLoading || arLoading || dashLoading} onRefresh={load} />
        }>
        {error ? (
          <AppCard>
            <Text style={styles.error}>{error}</Text>
          </AppCard>
        ) : null}
        {role === 'ADMIN_KECAMATAN' && recap ? (
          <>
            <AppCard>
              <Text style={styles.cardTitle}>
                Perolehan Ranting •{' '}
                {displayKey ? formatPeriod(displayKey) : formatPeriod(recap.period)}
              </Text>
              <Text style={styles.total}>{formatCurrency(recap.kartu_ranting.total)}</Text>
              <Text style={styles.meta}>
                Share MWC {formatCurrency(recap.kartu_ranting.share_mwc)} • Lapor{' '}
                {recap.kartu_ranting.reported_count} • NOL {recap.kartu_ranting.final_nol_count} •
                Belum {recap.kartu_ranting.belum_lapor_count}
              </Text>
            </AppCard>
            <AppCard>
              <Text style={styles.cardTitle}>Perolehan Program MWC</Text>
              <Text style={styles.total}>{formatCurrency(recap.kartu_program.total)}</Text>
              <Text style={styles.meta}>Bruto penuh (tanpa share 30%)</Text>
            </AppCard>
            {recap.rows.map(r => (
              <AppCard key={r.branch_id}>
                <View style={styles.rowBetween}>
                  <Text style={styles.branch}>{r.branch_name}</Text>
                  <StatusBadge
                    status={
                      r.status === 'FINAL'
                        ? 'success'
                        : r.status === 'FINAL_NOL'
                          ? 'pending'
                          : 'error'
                    }
                    label={r.status === 'BELUM_LAPOR' ? 'BELUM LAPOR' : r.status}
                  />
                </View>
                <Text style={styles.meta}>
                  {formatCurrency(r.total)}
                  {r.flags.length > 0 ? ` • ${r.flags.join(', ')}` : ''}
                </Text>
              </AppCard>
            ))}
          </>
        ) : null}
        {role === 'ADMIN_RANTING' ? (
          <View style={styles.arSection}>
            {dash ? (
              <AppCard>
                <Text style={styles.cardTitle}>
                  Ringkasan Ranting{dash.scope.branch_name ? ` • ${dash.scope.branch_name}` : ''}
                </Text>
                <Text style={styles.total}>{formatCurrency(dash.summary.collection_nominal)}</Text>
                <Text style={styles.meta}>
                  Petugas {dash.summary.total_officers} • Kaleng aktif {dash.summary.active_cans} •
                  Tugas {dash.summary.task_closed}/{dash.summary.task_total}
                </Text>
              </AppCard>
            ) : null}
            {dashLoading && !dash ? <ActivityIndicator size="large" /> : null}
            {dashError ? (
              <AppCard>
                <Text style={styles.error}>{dashError}</Text>
              </AppCard>
            ) : null}
            {arError ? (
              <AppCard>
                <Text style={styles.error}>{arError}</Text>
              </AppCard>
            ) : null}
            {actionError ? (
              <AppCard>
                <Text style={styles.error}>{actionError}</Text>
              </AppCard>
            ) : null}
            {!arLoading && arItems.length === 0 && !arError ? (
              <AppCard>
                <Text style={styles.meta}>
                  Belum ada setoran PPK periode {displayKey ? formatPeriod(displayKey) : 'ini'}.
                </Text>
              </AppCard>
            ) : null}
            {arItems.map(item => {
              const officer = item.officer_name ?? 'Petugas';
              const badgeStatus =
                item.status === 'FINAL'
                  ? 'success'
                  : item.status === 'PPK_SIGNED'
                    ? 'pending'
                    : 'offline';
              return (
                <AppCard key={`${item.kind}-${item.submission_id}`}>
                  <View style={styles.rowBetween}>
                    <View style={styles.arTitleWrap}>
                      <Text style={styles.arOfficer} numberOfLines={1}>
                        {officer}
                      </Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        {item.branch_name}
                      </Text>
                    </View>
                    <StatusBadge status={badgeStatus} label={item.status} />
                  </View>
                  <Text style={styles.total}>{formatCurrency(item.total)}</Text>
                  {item.needs_force ? (
                    <View style={styles.forceBox}>
                      <Icon name="shield-alert-outline" size={18} color={Colors.status.warning} />
                      <Text style={styles.forceText}>
                        Masih ada tugas ACTIVE. Baca BA dulu, lalu Admin Ranting dapat memfinalkan
                        dengan alasan.
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.arActions}>
                    <AppButton
                      label="Baca BA"
                      variant="outline"
                      icon="file-document-outline"
                      onPress={() => openPreview(item)}
                    />
                    {item.status === 'FINAL' ? (
                      <AppButton
                        label="Unduh PDF"
                        variant="outline"
                        icon="download"
                        loading={downloadingId === item.submission_id}
                        onPress={() => downloadPdf(item)}
                      />
                    ) : null}
                    {item.status === 'PPK_SIGNED' && item.needs_force ? (
                      <AppButton
                        label="Force finalize"
                        icon="shield-check"
                        onPress={() => openReason('force', item)}
                      />
                    ) : null}
                    {item.status === 'FINAL' ? (
                      <AppButton
                        label="Buka kembali"
                        variant="outline"
                        icon="lock-open-variant"
                        onPress={() => openReason('reopen', item)}
                      />
                    ) : null}
                  </View>
                </AppCard>
              );
            })}
            {arLoading && arItems.length === 0 ? <ActivityIndicator size="large" /> : null}
            <BranchBaSection year={displayYear} month={displayMonth} />
          </View>
        ) : null}
        {isLoading && role !== 'ADMIN_RANTING' ? <ActivityIndicator size="large" /> : null}
      </ScrollView>

      {previewItem ? (
        <BaPreviewSheet
          visible
          onClose={closePreview}
          ba={previewBa}
          loading={previewLoading}
          error={previewError}
        />
      ) : null}

      <Modal
        visible={reasonMode !== null}
        transparent
        animationType="slide"
        onRequestClose={closeReason}
        accessibilityViewIsModal>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.reasonBackdrop, keyboardHeight > 0 && {paddingBottom: keyboardHeight}]}>
          <View style={styles.reasonSheet}>
            <Text style={styles.reasonTitle}>
              {reasonMode === 'force' ? 'Force finalize setoran' : 'Buka kembali setoran FINAL'}
            </Text>
            {reasonTarget ? (
              <Text style={styles.reasonSubtitle}>
                {reasonTarget.officer_name ?? 'Petugas'} • {reasonTarget.branch_name} •{' '}
                {formatCurrency(reasonTarget.total)}
              </Text>
            ) : null}
            <Text style={styles.reasonHint}>
              {reasonMode === 'force'
                ? 'Setoran macet karena masih ada tugas ACTIVE. Alasan dicatat untuk audit (min 5 karakter).'
                : 'FINAL dikembalikan ke DRAFT; tanda tangan PPK & Bendahara hangus dan jendela koreksi 48 jam dibuka. Alasan wajib (min 10 karakter).'}
            </Text>
            <AppTextInput
              value={reasonText}
              onChangeText={setReasonText}
              placeholder={
                reasonMode === 'force'
                  ? 'Contoh: PPK sakit, sisa 1 kaleng disusulkan admin'
                  : 'Contoh: ada koreksi nominal dari PPK, dibuka untuk betulkan BA'
              }
              multiline
              numberOfLines={3}
              maxLength={255}
              editable={!reasonBusy}
              error={reasonError ?? undefined}
            />
            <View style={styles.reasonActions}>
              <View style={styles.reasonActionWrap}>
                <AppButton
                  label="Batal"
                  variant="outline"
                  onPress={closeReason}
                  disabled={reasonBusy}
                  fullWidth
                />
              </View>
              <View style={styles.reasonActionWrap}>
                <AppButton
                  label={reasonMode === 'force' ? 'Force finalize' : 'Buka kembali'}
                  icon={reasonMode === 'force' ? 'shield-check' : 'lock-open-variant'}
                  onPress={submitReason}
                  loading={reasonBusy}
                  disabled={!reasonCanSubmit}
                  fullWidth
                />
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: Colors.surface.page},
  body: {
    padding: Spacing.lg,
    paddingBottom: ComponentSizes.bottomTabHeight + Spacing.xxl,
    gap: Spacing.md,
  },
  rowBetween: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'},
  cardTitle: {...Typography.heading3, fontWeight: '700', marginBottom: Spacing.xs},
  branch: {...Typography.heading3, fontWeight: '700', flex: 1},
  arOfficer: {...Typography.heading3, fontWeight: '700'},
  total: {...Typography.display, marginTop: Spacing.sm},
  meta: {...Typography.body, color: Colors.text.muted, marginTop: Spacing.xs},
  error: {...Typography.body, color: Colors.status.error},
  arSection: {gap: Spacing.md},
  arTitleWrap: {flex: 1, marginRight: Spacing.sm},
  arActions: {gap: Spacing.sm, marginTop: Spacing.md},
  forceBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface.warningSoft,
    borderRadius: Radius.sm,
    padding: Spacing.sm,
    marginTop: Spacing.sm,
  },
  forceText: {...Typography.caption, color: Colors.status.warning, fontWeight: '600', flex: 1},
  reasonBackdrop: {flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end'},
  reasonSheet: {
    maxHeight: '92%',
    backgroundColor: Colors.surface.page,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
    gap: Spacing.sm,
  },
  reasonTitle: {...Typography.heading3},
  reasonSubtitle: {...Typography.bodySmall, color: Colors.text.muted},
  reasonHint: {...Typography.body, color: Colors.text.muted},
  reasonActions: {flexDirection: 'row', gap: Spacing.md, marginTop: Spacing.sm},
  reasonActionWrap: {flex: 1},
});

export default RekapScreen;
