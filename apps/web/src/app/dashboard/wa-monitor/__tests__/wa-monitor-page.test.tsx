import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const currentUser = vi.hoisted(() => ({ role: 'ADMIN_RANTING' }));
vi.mock('@/lib/api', () => ({ default: { get, post } }));
vi.mock('@/store/useAuthStore', () => ({ useAuthStore: (selector: (state: unknown) => unknown) => selector({ user: currentUser }) }));
vi.mock('recharts', () => ({ XAxis: () => null, YAxis: () => null, CartesianGrid: () => null, Tooltip: () => null, ResponsiveContainer: () => null, AreaChart: () => null, Area: () => null, Legend: () => null }));
import WAMonitorPage from '../page';
afterEach(() => { cleanup(); get.mockReset(); post.mockReset(); currentUser.role = 'ADMIN_RANTING'; });
describe('monitoring pesan', () => {
  it('places the receipt chip between the recipient and message columns', async () => {
    get.mockImplementation(async (url: string) => url.endsWith('/logs') ? { success:true, data:{ logs:[{ id:'1', recipientName:'Penerima Uji', recipientPhone:'628000000000', messageContent:'Pesan Uji', status:'PENDING', createdAt:'2026-12-03T00:00:00Z', delivery:{ status:'submitted', stale:false, checkedAt:null } }], pagination:{ total:1, total_pages:1 }, stats:{ sent:0, pending:1, failed:0 } } } : { success:true, data:{ summary:{ totalSent:0,totalFailed:0,totalPending:1,total:1,successRate:0 }, dailyTrends:[], byBranch:[], period:'month' } });
    render(<WAMonitorPage />);
    const recipient = await screen.findByRole('columnheader', { name:'Penerima' });
    const headers = within(recipient.closest('tr')!).getAllByRole('columnheader').map((item) => item.textContent?.trim());
    expect(headers.indexOf('Indikator pesan')).toBe(headers.indexOf('Penerima') + 1);
    expect(headers.indexOf('Pesan')).toBe(headers.indexOf('Indikator pesan') + 1);
    expect(await screen.findByText('Permintaan kirim selesai · penerimaan belum terkonfirmasi')).toBeTruthy();
  });
  it('tidak menampilkan tombol retry manual, tetapi mempertahankan pembersihan antrean', async () => {
    currentUser.role = 'ADMIN_KECAMATAN';
    get.mockImplementation(async (url: string) => {
      if (url.endsWith('/failed')) {
        return { success: true, data: { jobs: [{ id: 'job-uji', data: { ownerName: 'Penerima Uji', nominal: '1000' }, attemptsMade: 1, failedReason: 'Gagal uji' }] } };
      }
      if (url.endsWith('/logs')) {
        return { success: true, data: { logs: [], pagination: { total: 0 }, stats: { sent: 0, pending: 0, failed: 1 } } };
      }
      return { success: true, data: { summary: { totalSent: 0, totalFailed: 1, totalPending: 0, total: 1, successRate: 0 }, dailyTrends: [], byBranch: [], period: 'month' } };
    });
    post.mockResolvedValue({ success: true, data: { removed: 1, skipped: 0, truncated: false } });

    render(<WAMonitorPage />);

    expect(await screen.findByText('1 job gagal tercatat.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^retry(?: semua)?$/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bersihkan Semua' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/admin/wa/flush-failed'));
    expect(post).not.toHaveBeenCalledWith(expect.stringContaining('/admin/wa/retry/'));
  });
  it('menandai ringkasan yang gagal, bukan menggantinya dengan nol palsu', async () => {
    get.mockImplementation(async (url: string) => {
      if (url.endsWith('/summary')) throw new Error('ringkasan tidak tersedia');
      if (url.endsWith('/missing')) return { success: true, data: { records: [], pagination: { totalPages: 0 } } };
      return { success: true, data: { logs: [], pagination: { total: 0 }, stats: null } };
    });
    render(<WAMonitorPage />);
    expect(await screen.findByText('Ringkasan WhatsApp belum tersedia.')).toBeTruthy();
    expect(screen.getByText('Hitungan antrean belum tersedia.')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5);
  });
});
