import React, {useEffect, useRef, useState} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {AppButton, AppCard, AppTextInput} from '../../components/ui';
import {useAndroidKeyboardLift} from '../../hooks/useAndroidKeyboardLift';
import {collectionService} from '../../services/api';
import {getErrorMessage} from '../../utils/error';
import {Colors, Spacing, Typography} from '../../theme';

export interface HistoryCorrectionData {
  id: string;
  nominal: string;
  originalNominal: number;
  isPending: boolean;
}

export interface HistoryCorrectionModalProps {
  correction: HistoryCorrectionData | null;
  reason: string;
  isSubmitting: boolean;
  onNominalChange: (text: string) => void;
  onReasonChange: (text: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  onOwnerWhatsappSaved: (collectionId: string, number: string) => void;
}

export const HistoryCorrectionModal: React.FC<HistoryCorrectionModalProps> = ({
  correction,
  reason,
  isSubmitting,
  onNominalChange,
  onReasonChange,
  onClose,
  onSubmit,
  onOwnerWhatsappSaved,
}) => {
  const keyboardHeight = useAndroidKeyboardLift();
  const id = correction && !correction.isPending ? correction.id : undefined;
  const [offline, setOffline] = useState(false);
  const [original, setOriginal] = useState<string>();
  const [number, setNumber] = useState('');
  const [contactError, setContactError] = useState('');
  const [contactStatus, setContactStatus] = useState('');
  const [contactBusy, setContactBusy] = useState(false);
  const [lookup, setLookup] = useState(0);
  const contactSaving = useRef(false);
  const dirty = original !== undefined && number.trim() !== original.trim();

  useEffect(() => {
    if (!id) return;
    return NetInfo.addEventListener(state => {
      setOffline(state.isConnected === false || state.isInternetReachable === false);
    });
  }, [id]);

  useEffect(() => {
    let active = true;
    setNumber('');
    setOriginal(undefined);
    setContactError('');
    setContactStatus('');
    if (id && !offline) {
      void (async () => {
        const net = await NetInfo.fetch();
        if (!active) return;
        if (net.isConnected === false || net.isInternetReachable === false) {
          setOffline(true);
          return;
        }
        const response = await collectionService.getCollectionOwnerWhatsapp(id);
        if (!active) return;
        if (!response.success || typeof response.data?.owner_whatsapp !== 'string') {
          throw new Error(response.error?.message || 'Nomor pemilik belum dapat dimuat.');
        }
        setOriginal(response.data.owner_whatsapp);
        setNumber(response.data.owner_whatsapp);
      })().catch(error => {
        if (active) setContactError(getErrorMessage(error, 'Nomor pemilik belum dapat dimuat.'));
      });
    }
    return () => {
      active = false;
    };
  }, [id, lookup, offline]);

  const saveContact = async () => {
    if (
      !id ||
      original === undefined ||
      !dirty ||
      !number.trim() ||
      offline ||
      isSubmitting ||
      contactSaving.current
    )
      return;
    contactSaving.current = true;
    setContactBusy(true);
    setContactError('');
    setContactStatus('');
    try {
      const net = await NetInfo.fetch();
      if (net.isConnected === false || net.isInternetReachable === false) {
        throw new Error('Sambungkan internet untuk menyimpan nomor.');
      }
      const result = await collectionService.updateCollectionOwnerWhatsapp(
        id,
        number.trim(),
        original,
      );
      if (!result.success || !result.data?.owner_whatsapp) {
        throw new Error(result.error?.message || 'Perubahan belum dikonfirmasi server.');
      }
      const saved = result.data.owner_whatsapp;
      setOriginal(saved);
      setNumber(saved);
      setContactStatus('Nomor WhatsApp tersimpan. Nominal penjemputan tidak berubah.');
      onOwnerWhatsappSaved(id, saved);
    } catch (error) {
      setContactError(getErrorMessage(error, 'Nomor belum dapat disimpan.'));
    } finally {
      contactSaving.current = false;
      setContactBusy(false);
    }
  };
  const close = () => {
    if (!contactSaving.current) onClose();
  };
  return (
    <Modal visible={Boolean(correction)} transparent animationType={'fade'} onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.modalOverlay, keyboardHeight > 0 && {paddingBottom: keyboardHeight}]}>
        <AppCard variant={'elevated'} style={styles.modalCard}>
          <ScrollView keyboardShouldPersistTaps={'handled'} bounces={false}>
            <View style={styles.modalHeading}>
              <View>
                <Text style={styles.modalTitle}>Koreksi Penjemputan</Text>
                <Text style={styles.modalSubtitle}>
                  {correction?.isPending
                    ? 'Nominal akan diperbarui sebelum dikirim ke server.'
                    : 'Perubahan akan tercatat dalam audit.'}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityRole={'button'}
                accessibilityLabel={'Tutup koreksi'}
                onPress={close}
                disabled={contactBusy}
                style={styles.closeButton}>
                <Icon name={'close'} size={22} color={Colors.text.secondary} />
              </TouchableOpacity>
            </View>

            {!id || offline ? (
              <Text style={styles.contactNote}>
                Nomor WhatsApp dapat diedit saat online setelah penjemputan dikonfirmasi server.
              </Text>
            ) : (
              <View style={styles.contactSection}>
                <AppTextInput
                  label={'Nomor WhatsApp pemilik'}
                  accessibilityLabel={'Nomor WhatsApp pemilik'}
                  keyboardType={'phone-pad'}
                  maxLength={32}
                  value={number}
                  editable={original !== undefined && !contactBusy && !isSubmitting}
                  placeholder={original === undefined ? 'Nomor belum dimuat' : '08… atau +628…'}
                  helperText={
                    'Untuk pengiriman berikutnya. Tidak mengubah nominal atau mengirim ulang pesan lama.'
                  }
                  error={contactError}
                  onChangeText={text => {
                    setNumber(text);
                    setContactStatus('');
                  }}
                />
                <AppButton
                  label={'Simpan nomor WhatsApp'}
                  variant={'outline'}
                  disabled={!dirty || !number.trim() || contactBusy || isSubmitting}
                  loading={contactBusy}
                  onPress={() => void saveContact()}
                />
                {dirty && (
                  <AppButton
                    label={'Batalkan perubahan nomor'}
                    variant={'outline'}
                    disabled={contactBusy}
                    onPress={() => setNumber(original ?? '')}
                  />
                )}
                {!!contactError && (
                  <AppButton
                    label={'Muat ulang nomor'}
                    variant={'outline'}
                    disabled={contactBusy || isSubmitting}
                    onPress={() => setLookup(value => value + 1)}
                  />
                )}
                {!!contactStatus && (
                  <Text accessibilityLiveRegion={'polite'} style={styles.contactNote}>
                    {contactStatus}
                  </Text>
                )}
              </View>
            )}
            <AppTextInput
              label={'Nominal baru'}
              keyboardType={'numeric'}
              value={correction?.nominal || ''}
              onChangeText={onNominalChange}
              placeholder={'Masukkan nominal'}
            />
            {!correction?.isPending && (
              <AppTextInput
                label={'Alasan koreksi'}
                multiline
                numberOfLines={3}
                value={reason}
                onChangeText={onReasonChange}
                placeholder={'Contoh: salah memasukkan nominal'}
                helperText={'Minimal 5 karakter'}
              />
            )}

            {dirty && (
              <Text style={styles.contactNote}>
                Simpan atau batalkan perubahan nomor sebelum mengoreksi nominal.
              </Text>
            )}
            <View style={styles.modalActions}>
              <View style={styles.modalButton}>
                <AppButton
                  label={'Batal'}
                  variant={'outline'}
                  onPress={close}
                  disabled={isSubmitting || contactBusy}
                  fullWidth
                />
              </View>
              <View style={styles.modalButton}>
                <AppButton
                  label={'Simpan Koreksi'}
                  onPress={() => {
                    if (!dirty && !contactSaving.current) onSubmit();
                  }}
                  disabled={dirty || contactBusy}
                  loading={isSubmitting}
                  fullWidth
                />
              </View>
            </View>
          </ScrollView>
        </AppCard>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: Colors.overlay.dark,
    padding: Spacing.md,
  },
  modalCard: {padding: Spacing.lg, maxHeight: '100%'},
  contactSection: {gap: Spacing.xs, marginBottom: Spacing.md},
  contactNote: {...Typography.caption, color: Colors.text.secondary, marginBottom: Spacing.sm},
  modalHeading: {flexDirection: 'row', justifyContent: 'space-between', marginBottom: Spacing.md},
  modalTitle: {...Typography.heading3, color: Colors.brand.deepGreen},
  modalSubtitle: {...Typography.caption, color: Colors.text.secondary, marginTop: 3},
  closeButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalActions: {flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm},
  modalButton: {flex: 1},
});

export default HistoryCorrectionModal;
