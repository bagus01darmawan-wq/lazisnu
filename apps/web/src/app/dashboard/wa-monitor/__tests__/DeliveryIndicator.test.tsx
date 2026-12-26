import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DeliveryIndicator } from '../DeliveryIndicator';

afterEach(cleanup);
describe('indikator tanda terima', () => {
  it('does not equate a submitted message with receipt', () => {
    render(<DeliveryIndicator delivery={{ status:'submitted', stale:false, checkedAt:null }} />);
    expect(screen.getByText('Permintaan kirim selesai · penerimaan belum terkonfirmasi')).toBeTruthy();
    expect(screen.queryByText('Diterima oleh perangkat penerima')).toBeNull();
  });
  it('distinguishes a server acknowledgement from device delivery', () => {
    render(<DeliveryIndicator delivery={{ status:'server', stale:false, checkedAt:null }} />);
    expect(screen.getByText('Diterima server WhatsApp · perangkat penerima belum diketahui')).toBeTruthy();
    expect(screen.queryByText('Diterima oleh perangkat penerima')).toBeNull();
  });
  it('shows an explicit rejection from the server', () => {
    render(<DeliveryIndicator delivery={{ status:'rejected', stale:false, checkedAt:null }} />);
    expect(screen.getByText('Ditolak server WhatsApp')).toBeTruthy();
  });
  it('labels an unavailable latest update and preserves the last status', () => {
    render(<DeliveryIndicator delivery={{ status:'delivered', stale:true, checkedAt:null }} />);
    expect(screen.getByText('Diterima oleh perangkat penerima')).toBeTruthy();
    expect(screen.getByText('Status terbaru belum tersedia')).toBeTruthy();
  });
  it('does not invent a receipt for historical messages', () => {
    render(<DeliveryIndicator delivery={null} />);
    expect(screen.getByText('Status penerimaan tidak tersedia')).toBeTruthy();
  });
  it('menampilkan bukti sampai bersama riwayat kedaluwarsa dan tidak pasti', () => {
    render(<DeliveryIndicator delivery={{ status: 'delivered', stale: false, checkedAt: null, terminalStatus: 'expired', hadUnknown: true }} />);
    expect(screen.getByText('Diterima oleh perangkat penerima')).toBeTruthy();
    expect(screen.getByText('Pesan sempat kedaluwarsa')).toBeTruthy();
    expect(screen.getByText('Pernah tidak pasti; pesan mungkin ganda')).toBeTruthy();
  });
  it('membedakan hasil proses kirim terlambat dari bukti sampai', () => {
    render(<DeliveryIndicator delivery={{ status: 'submitted', stale: false, checkedAt: null, terminalStatus: 'cancelled', lateSubmitted: true, persistenceFailed: true }} />);
    expect(screen.getByText('Pesan sempat dibatalkan')).toBeTruthy();
    expect(screen.getByText('Hasil proses kirim diketahui terlambat; bukan bukti pesan sampai')).toBeTruthy();
    expect(screen.getByText('Status terbaru belum tersimpan; ringkasan mungkin belum sama')).toBeTruthy();
    expect(screen.queryByText('Diterima oleh perangkat penerima')).toBeNull();
  });
  it('menampilkan status berhenti atau ketidaktersediaannya tanpa mengubah status pesan', () => {
    const view = render(<DeliveryIndicator delivery={null} recipientStopped={true} />);
    expect(screen.getByText('Penerima menghentikan notifikasi dari ranting ini')).toBeTruthy();
    view.rerender(<DeliveryIndicator delivery={null} recipientStopped={null} />);
    expect(screen.getByText('Status berhenti penerima belum tersedia')).toBeTruthy();
    view.rerender(<DeliveryIndicator delivery={null} recipientStopped={false} />);
    expect(screen.queryByText('Penerima menghentikan notifikasi dari ranting ini')).toBeNull();
    expect(screen.queryByText('Status berhenti penerima belum tersedia')).toBeNull();
  });
  it('menampilkan riwayat tanpa menyamakan waktu mulai dengan waktu diterima', () => {
    render(<DeliveryIndicator delivery={{
      status: 'delivered', stale: true, checkedAt: null,
      attempts: [{ started: 1000, result: 'unknown', late: 'submitted', receipt: 'delivered' }],
    }} />);
    expect(screen.getByText('Riwayat percobaan (1)')).toBeTruthy();
    expect(screen.getByText('Waktu mulai bukan bukti waktu penerimaan.')).toBeTruthy();
    expect(screen.getByText(/hasil belum diketahui; hasil proses kirim diketahui terlambat/)).toBeTruthy();
  });
});
