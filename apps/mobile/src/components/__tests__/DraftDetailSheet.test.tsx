import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {DraftDetailSheet} from '../DraftDetailSheet';
import type {DraftDetailSheetProps} from '../DraftDetailSheet';
import type {DraftDetailDto} from '../../services/api';

function pressableWithLabel(tree: renderer.ReactTestRenderer, label: string) {
  const node = tree.root.findAllByType(require('react-native').TouchableOpacity).find(t => {
    const texts = t.findAllByType(require('react-native').Text);
    return texts.some(n => n.props.children === label);
  });
  return node;
}

const detail: DraftDetailDto = {
  id: 'd1',
  period: '2026-09',
  period_year: 2026,
  period_month: 9,
  branch_id: 'b1',
  status: 'DRAFT',
  prepared_at: '',
  approved_at: null,
  approved_by_role: null,
  items: [
    {
      id: 'i1',
      can_id: 'c1',
      qr_code: 'QR-1',
      owner_name: 'Warga Satu',
      officer_id: 'offA',
      officer_name: 'Petugas A',
    },
    {
      id: 'i2',
      can_id: 'c2',
      qr_code: 'QR-2',
      owner_name: 'Warga Dua',
      officer_id: 'offA',
      officer_name: 'Petugas A',
    },
  ],
  candidates: [{id: 'offR2', name: 'Petugas T3 R2'}],
};

const baseProps: DraftDetailSheetProps = {
  visible: true,
  loading: false,
  busy: false,
  detail,
  error: null,
  editable: true,
  onClose: jest.fn(),
  onReplace: jest.fn(),
  onDelete: jest.fn(),
  onApprove: jest.fn(),
};

describe('DraftDetailSheet — rincian draft Staf Pengumpulan', () => {
  let tree: renderer.ReactTestRenderer | undefined;

  afterEach(() => {
    if (tree) {
      act(() => tree?.unmount());
      tree = undefined;
    }
    jest.clearAllMocks();
  });

  const renderSheet = (props: DraftDetailSheetProps = baseProps) => {
    let t!: renderer.ReactTestRenderer;
    act(() => {
      t = renderer.create(<DraftDetailSheet {...props} />);
    });
    tree = t;
    return t;
  };

  it('menampilkan pemilik, petugas, dan QR tiap item', () => {
    const t = renderSheet();
    const allText = t.root
      .findAllByType(require('react-native').Text)
      .map(n => String(n.props.children))
      .join(' ');
    expect(allText).toContain('Warga Satu');
    expect(allText).toContain('Petugas A');
    expect(allText).toContain('QR-1');
  });

  it('hapus item: konfirmasi lalu panggil onDelete dengan id item', () => {
    const t = renderSheet();
    act(() => {
      pressableWithLabel(t, 'Keluarkan dari draft')?.props?.onPress?.();
    });
    act(() => {
      pressableWithLabel(t, 'Ya, keluarkan')?.props?.onPress?.();
    });
    expect(baseProps.onDelete).toHaveBeenCalledTimes(1);
    expect(baseProps.onDelete).toHaveBeenCalledWith('i1');
  });

  it('ganti petugas: pilih kandidat lalu konfirmasi memanggil onReplace', () => {
    const t = renderSheet();
    act(() => {
      pressableWithLabel(t, 'Ganti petugas')?.props?.onPress?.();
    });
    act(() => {
      pressableWithLabel(t, 'Petugas T3 R2')?.props?.onPress?.();
    });
    act(() => {
      pressableWithLabel(t, 'Konfirmasi ganti')?.props?.onPress?.();
    });
    expect(baseProps.onReplace).toHaveBeenCalledTimes(1);
    expect(baseProps.onReplace).toHaveBeenCalledWith('i1', 'offR2');
  });

  it('setujui: konfirmasi memanggil onApprove', () => {
    const t = renderSheet();
    act(() => {
      pressableWithLabel(t, 'Setujui draf')?.props?.onPress?.();
    });
    act(() => {
      pressableWithLabel(t, 'Ya, setujui')?.props?.onPress?.();
    });
    expect(baseProps.onApprove).toHaveBeenCalledTimes(1);
  });

  it('mode baca-saja (SK/APPROVED): tanpa aksi ganti/hapus/setujui', () => {
    const readOnlyDetail: DraftDetailDto = {...detail, status: 'APPROVED'};
    const t = renderSheet({...baseProps, detail: readOnlyDetail, editable: false});
    expect(pressableWithLabel(t, 'Ganti petugas')).toBeUndefined();
    expect(pressableWithLabel(t, 'Keluarkan dari draft')).toBeUndefined();
    expect(pressableWithLabel(t, 'Setujui draf')).toBeUndefined();
    expect(baseProps.onDelete).not.toHaveBeenCalled();
    expect(baseProps.onApprove).not.toHaveBeenCalled();
  });

  it('varian SK: item baca-saja tanpa ganti/hapus, tetapi tetap ada Setujui', () => {
    const skProps: DraftDetailSheetProps = {
      ...baseProps,
      editable: false,
      approveOnly: true,
      detail: {...detail, status: 'DRAFT'},
    };
    const t = renderSheet(skProps);
    expect(pressableWithLabel(t, 'Ganti petugas')).toBeUndefined();
    expect(pressableWithLabel(t, 'Keluarkan dari draft')).toBeUndefined();
    const setujui = pressableWithLabel(t, 'Setujui draf');
    expect(setujui).toBeDefined();
    act(() => {
      setujui?.props?.onPress?.();
    });
    act(() => {
      pressableWithLabel(t, 'Ya, setujui')?.props?.onPress?.();
    });
    expect(baseProps.onApprove).toHaveBeenCalledTimes(1);
    expect(baseProps.onReplace).not.toHaveBeenCalled();
    expect(baseProps.onDelete).not.toHaveBeenCalled();
  });
});
