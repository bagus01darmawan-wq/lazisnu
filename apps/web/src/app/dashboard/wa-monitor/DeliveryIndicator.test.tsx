import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DeliveryIndicator } from './DeliveryIndicator';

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
});
