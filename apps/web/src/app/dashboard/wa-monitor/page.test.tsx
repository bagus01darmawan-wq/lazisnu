import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ default: { get, post: vi.fn() } }));
vi.mock('@/store/useAuthStore', () => ({ useAuthStore: (selector: (state: unknown) => unknown) => selector({ user: { role:'ADMIN_RANTING' } }) }));
vi.mock('recharts', () => ({ XAxis: () => null, YAxis: () => null, CartesianGrid: () => null, Tooltip: () => null, ResponsiveContainer: () => null, AreaChart: () => null, Area: () => null, Legend: () => null }));
import WAMonitorPage from './page';
afterEach(() => { cleanup(); get.mockReset(); });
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
});
