import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', () => ({
  default: { get: apiGet },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

import ProduktivitasPage from '../page';

afterEach(() => {
  cleanup();
  apiGet.mockReset();
});

describe('ProduktivitasPage', () => {
  it('menampilkan satu baris hasil gabungan per PPK', async () => {
    apiGet.mockResolvedValue({
      success: true,
      data: {
        scope: { branchName: 'LAMBANGGELUN' },
        period: { year: 2026, months: [10] },
        officers: [{
          officerId: 'officer-1',
          fullName: 'PPK Uji',
          employeeCode: 'PPK-01',
          branchId: 'branch-1',
          branchName: 'LAMBANGGELUN',
          assigned: 18,
          berisi: 7,
          kosong: 4,
          dikembalikan: 2,
          tidakDijemput: 3,
          belumSelesai: 2,
        }],
      },
    });

    render(<ProduktivitasPage />);

    const officerName = await screen.findByText('PPK Uji');
    const row = officerName.closest('tr');
    expect(row).not.toBeNull();
    expect(within(row!).getByText('18')).toBeTruthy();
    expect(within(row!).getByText('7')).toBeTruthy();
    expect(within(row!).getByText('4')).toBeTruthy();
    expect(within(row!).getAllByText('2')).toHaveLength(2);
    expect(within(row!).getByText('3')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Target' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Berisi' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Kosong' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Dikembalikan' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Tidak Dijemput' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Belum Selesai' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Jenis tugas' })).toBeNull();
    expect(officerName.closest('td')?.getAttribute('rowspan')).not.toBe('2');
  });

  it('menjelaskan bila backend belum mengirim rincian per jenis tugas', async () => {
    apiGet.mockResolvedValue({
      success: true,
      data: {
        scope: { branchName: 'LAMBANGGELUN' },
        period: { year: 2026, months: [10] },
        officers: [{
          officerId: 'officer-1',
          fullName: 'PPK Uji',
          employeeCode: 'PPK-01',
          branchId: 'branch-1',
          branchName: 'LAMBANGGELUN',
          assigned: 10,
          collected: 11,
          filled: 10,
          uncollected: 2,
        }],
      },
    });

    render(<ProduktivitasPage />);

    expect((await screen.findByRole('alert')).textContent).toMatch(/backend.*diperbarui/i);
    expect(screen.queryByText('Penjemputan')).toBeNull();
  });
});
