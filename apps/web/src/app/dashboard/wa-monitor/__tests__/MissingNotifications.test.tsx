import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ default: { get } }));
import { MissingNotifications } from '../MissingNotifications';

afterEach(() => { cleanup(); get.mockReset(); });

describe('transaksi tanpa catatan WhatsApp', () => {
  it('menjelaskan bahwa tampilan tidak mengirim ulang', async () => {
    get.mockResolvedValue({ success: true, data: { records: [
      { id: 'satu', recipientName: 'Donatur uji', branchName: 'Ranting uji', collectedAt: '2026-12-09T00:00:00Z', submitSequence: 2, reason: 'zero_amount' },
      { id: 'dua', recipientName: 'Penerima uji', branchName: 'Ranting uji', collectedAt: '2026-12-09T00:00:00Z', submitSequence: 1, reason: 'no_record' },
    ], pagination: { totalPages: 1 } } });
    render(<MissingNotifications refreshKey={0} />);
    expect(await screen.findByText('Nominal Rp0: pesan memang tidak dibuat')).toBeTruthy();
    expect(screen.getByText('Belum ada catatan; proses otomatis mungkin masih berjalan')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /kirim|retry/i })).toBeNull();
  });

  it('melaporkan kegagalan, bukan daftar kosong palsu', async () => {
    get.mockRejectedValue(new Error('Tidak tersedia'));
    render(<MissingNotifications refreshKey={0} />);
    expect(await screen.findByText('Daftar transaksi belum tersedia.')).toBeTruthy();
    expect(screen.queryByText(/Tidak ada transaksi tanpa catatan/)).toBeNull();
  });
});
