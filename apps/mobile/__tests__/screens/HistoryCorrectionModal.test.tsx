import React from 'react';
import renderer, {act} from 'react-test-renderer';
import NetInfo from '@react-native-community/netinfo';
import {AppButton, AppTextInput} from '../../src/components/ui';
import {HistoryCorrectionModal} from '../../src/screens/history/HistoryCorrectionModal';
import {collectionService} from '../../src/services/api';

jest.mock('../../src/services/api', () => ({
  ...jest.requireActual('../../src/services/api'),
  collectionService: {
    getCollectionOwnerWhatsapp: jest.fn(),
    updateCollectionOwnerWhatsapp: jest.fn(),
  },
}));

const original = '080000000001';
const updated = '6285500000001';

describe('HistoryCorrectionModal edit kontak', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (NetInfo.fetch as jest.Mock).mockResolvedValue({isConnected: true, isInternetReachable: true});
    (collectionService.getCollectionOwnerWhatsapp as jest.Mock).mockResolvedValue({
      success: true,
      data: {owner_whatsapp: original},
    });
    (collectionService.updateCollectionOwnerWhatsapp as jest.Mock).mockResolvedValue({
      success: true,
      data: {owner_whatsapp: updated},
    });
  });

  function modal(isPending = false) {
    const onSubmit = jest.fn();
    const onOwnerWhatsappSaved = jest.fn();
    const element = (
      <HistoryCorrectionModal
        correction={{id: 'collect-1', nominal: '15000', originalNominal: 15000, isPending}}
        reason={''}
        isSubmitting={false}
        onNominalChange={jest.fn()}
        onReasonChange={jest.fn()}
        onClose={jest.fn()}
        onSubmit={onSubmit}
        onOwnerWhatsappSaved={onOwnerWhatsappSaved}
      />
    );
    return {element, onSubmit, onOwnerWhatsappSaved};
  }

  it('simpan nomor dan nominal terpisah; minta perubahan nomor diselesaikan sebelum simpan nominal', async () => {
    const {element, onSubmit, onOwnerWhatsappSaved} = modal();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(element);
    });
    const field = tree.root
      .findAllByType(AppTextInput)
      .find(node => node.props.label === 'Nomor WhatsApp pemilik');
    const nominal = tree.root
      .findAllByType(AppTextInput)
      .find(node => node.props.label === 'Nominal baru');
    expect(field?.props.value).toBe(original);
    expect(nominal?.props.value).toBe('15000');
    act(() => field?.props.onChangeText('085500000001'));
    const nominalSave = () =>
      tree.root.findAllByType(AppButton).find(node => node.props.label === 'Simpan Koreksi')!;
    expect(nominalSave().props.disabled).toBe(true);
    const phoneSave = tree.root
      .findAllByType(AppButton)
      .find(node => node.props.label === 'Simpan nomor WhatsApp');
    await act(async () => {
      await phoneSave?.props.onPress();
    });
    expect(collectionService.updateCollectionOwnerWhatsapp).toHaveBeenCalledWith(
      'collect-1',
      '085500000001',
      original,
    );
    expect(onOwnerWhatsappSaved).toHaveBeenCalledWith('collect-1', updated);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(nominalSave().props.disabled).toBe(false);
    act(() => tree.unmount());
  });

  it('koreksi nominal tetap tersedia saat offline, tanpa meminta nomor server', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(modal().element);
    });
    expect(collectionService.getCollectionOwnerWhatsapp).not.toHaveBeenCalled();
    expect(tree.root.findAllByType(AppTextInput).map(node => node.props.label)).toEqual([
      'Nominal baru',
      'Alasan koreksi',
    ]);
    act(() => tree.unmount());
  });

  it('tidak meminta kontak server untuk penjemputan yang belum dikonfirmasi', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(modal(true).element);
    });
    expect(collectionService.getCollectionOwnerWhatsapp).not.toHaveBeenCalled();
    expect(tree.root.findAllByType(AppTextInput).map(node => node.props.label)).toEqual([
      'Nominal baru',
    ]);
    act(() => tree.unmount());
  });
});
