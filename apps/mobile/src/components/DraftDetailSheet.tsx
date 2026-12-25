import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View} from 'react-native';
import {AppButton} from './ui/AppButton';
import {OptionList} from './ui/OptionList';
import type {DraftDetailDto} from '../services/api';
import {Colors, Radius, Spacing, Typography} from '../theme';

type Panel = 'idle' | 'replace' | 'delete' | 'approve';

export type DraftDetailSheetProps = {
  visible: boolean;
  loading: boolean;
  busy: boolean;
  detail: DraftDetailDto | null;
  error?: string | null;
  /**
   * Mode Staf Pengumpulan (SP): boleh ganti petugas, keluarkan item, dan setujui.
   * Default true agar layar SP (PersetujuanScreen) tidak berubah.
   */
  editable?: boolean;
  /**
   * Mode Staf Keuangan (SK): item draft dibaca-saja (tanpa ganti/hapus),
   * tetapi SK tetap boleh menyetujui draft. Dipakai KeuanganScreen (Batch 5).
   */
  approveOnly?: boolean;
  onClose: () => void;
  /** Hanya dipakai pada mode SP (editable). */
  onReplace?: (itemId: string, officerId: string) => void | Promise<void>;
  /** Hanya dipakai pada mode SP (editable). */
  onDelete?: (itemId: string) => void | Promise<void>;
  onApprove: () => void | Promise<void>;
};

/**
 * Lembar rincian draft untuk mobile acuan.
 * Menampilkan item kaleng -> petugas dan aksi sesuai peran:
 * - SP: kandidat pengganti, hapus item, dan persetujuan (semua dengan konfirmasi).
 * - SK: rincian dibaca-saja, tanpa edit/hapus, tetapi tetap ada tombol setujui.
 * Tanpa tombol tolak: jalur koreksi resmi adalah ganti/hapus item (SP).
 */
export const DraftDetailSheet: React.FC<DraftDetailSheetProps> = ({
  visible,
  loading,
  busy,
  detail,
  error,
  editable = true,
  approveOnly = false,
  onClose,
  onReplace,
  onDelete,
  onApprove,
}) => {
  const [panel, setPanel] = useState<Panel>('idle');
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [officerId, setOfficerId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setPanel('idle');
      setActiveItemId(null);
      setOfficerId(null);
    }
  }, [visible]);

  const items = detail?.items ?? [];
  const candidates = detail?.candidates ?? [];
  const isDraft = detail?.status === 'DRAFT';
  // Ganti/hapus item hanya SP dan hanya selama draft belum disetujui.
  const canManageItems = editable && isDraft;
  // Approve boleh SP maupun SK (approveOnly), selama draft masih DRAFT.
  const canApprove = isDraft && (editable || approveOnly);

  const openPanel = (next: Panel, itemId?: string) => {
    setActiveItemId(itemId ?? null);
    setOfficerId(null);
    setPanel(next);
  };
  const resetPanel = () => {
    setPanel('idle');
    setActiveItemId(null);
    setOfficerId(null);
  };

  const confirmReplace = () => {
    if (activeItemId && officerId) {
      void onReplace?.(activeItemId, officerId);
      resetPanel();
    }
  };
  const confirmDelete = () => {
    if (activeItemId) {
      void onDelete?.(activeItemId);
      resetPanel();
    }
  };
  const confirmApprove = () => {
    void onApprove();
    resetPanel();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          accessibilityViewIsModal
          style={[styles.sheet, {paddingBottom: Math.max(Spacing.lg, Spacing.md)}]}>
          <View style={styles.heading}>
            <Text style={styles.title}>Rincian draft</Text>
            <Text style={styles.subtitle}>
              {detail ? `${detail.period} · ${items.length} item` : 'Memuat rincian…'}
            </Text>
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}>
            {loading ? (
              <View style={styles.stateRow}>
                <ActivityIndicator color={Colors.brand.emerald} />
                <Text style={styles.stateText}>Memuat rincian draft…</Text>
              </View>
            ) : null}

            {!loading && items.length === 0 ? (
              <Text style={styles.stateText}>Draf ini belum memuat kaleng.</Text>
            ) : null}

            {!loading
              ? items.map(item => (
                  <View key={item.id} style={styles.itemCard}>
                    <Text style={styles.owner}>{item.owner_name || 'Kaleng'}</Text>
                    <Text style={styles.officer}>
                      Petugas: {item.officer_name || 'belum tersedia'}
                    </Text>
                    {item.qr_code ? <Text style={styles.qr}>{item.qr_code}</Text> : null}

                    {canManageItems && panel === 'idle' ? (
                      <View style={styles.itemActions}>
                        <AppButton
                          label="Ganti petugas"
                          variant="outline"
                          fullWidth
                          disabled={busy}
                          onPress={() => openPanel('replace', item.id)}
                        />
                        <AppButton
                          label="Keluarkan dari draft"
                          variant="outline"
                          fullWidth
                          disabled={busy}
                          onPress={() => openPanel('delete', item.id)}
                        />
                      </View>
                    ) : null}
                  </View>
                ))
              : null}

            {!loading && canManageItems && panel === 'replace' && activeItemId ? (
              <View style={styles.panel}>
                <Text style={styles.panelTitle}>Pilih petugas pengganti</Text>
                {candidates.length === 0 ? (
                  <Text style={styles.stateText}>Tidak ada kandidat petugas aktif.</Text>
                ) : (
                  <OptionList
                    options={candidates.map(c => ({label: c.name, value: c.id}))}
                    value={officerId}
                    onChange={setOfficerId}
                  />
                )}
                <AppButton
                  label="Konfirmasi ganti"
                  fullWidth
                  disabled={busy || !officerId}
                  loading={busy}
                  onPress={confirmReplace}
                />
                <AppButton label="Batal" variant="secondary" fullWidth onPress={resetPanel} />
              </View>
            ) : null}

            {!loading && canManageItems && panel === 'delete' && activeItemId ? (
              <View style={styles.panel}>
                <Text style={styles.panelTitle}>Keluarkan kaleng ini dari draft?</Text>
                <Text style={styles.stateText}>
                  Item dihapus dari draf. Tindakan ini hanya bisa dilakukan selama draft belum
                  disetujui.
                </Text>
                <AppButton
                  label="Ya, keluarkan"
                  fullWidth
                  disabled={busy}
                  loading={busy}
                  onPress={confirmDelete}
                />
                <AppButton label="Batal" variant="secondary" fullWidth onPress={resetPanel} />
              </View>
            ) : null}

            {!loading && canApprove && panel === 'approve' ? (
              <View style={styles.panel}>
                <Text style={styles.panelTitle}>Setujui draf ini?</Text>
                <Text style={styles.stateText}>
                  {items.length} item akan menjadi tugas aktif untuk petugas terkait.
                </Text>
                <AppButton
                  label="Ya, setujui"
                  fullWidth
                  disabled={busy}
                  loading={busy}
                  onPress={confirmApprove}
                />
                <AppButton label="Batal" variant="secondary" fullWidth onPress={resetPanel} />
              </View>
            ) : null}
          </ScrollView>

          {!loading && canApprove && panel === 'idle' ? (
            <AppButton
              label="Setujui draf"
              fullWidth
              disabled={busy || items.length === 0}
              loading={busy}
              onPress={() => openPanel('approve')}
            />
          ) : null}

          <AppButton
            label="Tutup"
            variant="secondary"
            fullWidth
            onPress={onClose}
            disabled={busy}
          />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end'},
  sheet: {
    maxHeight: '88%',
    backgroundColor: Colors.surface.page,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: Spacing.md,
  },
  heading: {gap: Spacing.xs},
  title: {...Typography.heading3, fontWeight: '700', color: Colors.text.primary},
  subtitle: {...Typography.caption, color: Colors.text.muted},
  scroll: {maxHeight: 460},
  list: {gap: Spacing.sm, paddingBottom: Spacing.sm},
  itemCard: {
    backgroundColor: Colors.surface.card,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border.warm,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  owner: {...Typography.body, fontWeight: '700', color: Colors.text.primary},
  officer: {...Typography.caption, color: Colors.text.muted},
  qr: {...Typography.caption, color: Colors.brand.deepGreen},
  itemActions: {gap: Spacing.xs, marginTop: Spacing.xs},
  panel: {
    gap: Spacing.sm,
    backgroundColor: Colors.surface.successSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.brand.emerald,
    padding: Spacing.md,
  },
  panelTitle: {...Typography.body, fontWeight: '700', color: Colors.text.primary},
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
  },
  stateText: {...Typography.caption, color: Colors.text.muted, flex: 1},
  error: {...Typography.caption, color: Colors.status.error},
});

export default DraftDetailSheet;
