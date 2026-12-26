import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { UserRole } from '@lazisnu/shared-types';
import type { SessionUser } from '@/store/useAuthStore';

const authState = vi.hoisted(() => ({
  user: null as SessionUser | null,
  logout: vi.fn(),
}));

vi.mock('@/store/useAuthStore', () => ({
  useAuthStore: (selector: (state: typeof authState) => unknown) => selector(authState),
}));

import AplikasiMobilePage from '../page';

afterEach(() => {
  cleanup();
  authState.logout.mockReset();
  authState.user = null;
});

function userFor(role: SessionUser['role']): SessionUser {
  return {
    id: 'u1',
    email: `${role.toLowerCase()}@test.local`,
    fullName: 'Pengguna Uji',
    role,
  };
}

describe('AplikasiMobilePage', () => {
  it('menampilkan informasi peran staf dan tombol Keluar', () => {
    authState.user = userFor(UserRole.STAF_PENGUMPULAN);
    render(<AplikasiMobilePage />);
    expect(screen.getByRole('heading', { name: 'Gunakan Aplikasi Mobile / PWA' })).toBeTruthy();
    expect(screen.getByText(/Pengguna Uji/)).toBeTruthy();
    expect(screen.getByText(/Staf Pengumpulan/)).toBeTruthy();
    expect(screen.getByText('Persetujuan draf penugasan')).toBeTruthy();
    expect(screen.getByText(/Halaman Persetujuan web sudah dihapus/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Keluar/ }));
    expect(authState.logout).toHaveBeenCalledTimes(1);
  });

  it('menyesuaikan pesan untuk Staf Keuangan dan Petugas', () => {
    authState.user = userFor(UserRole.STAF_KEUANGAN);
    const { rerender } = render(<AplikasiMobilePage />);
    expect(screen.getByText('Persetujuan draf dan tanda tangan BA')).toBeTruthy();
    expect(screen.getByText(/countersign/)).toBeTruthy();

    authState.user = userFor(UserRole.PETUGAS);
    rerender(<AplikasiMobilePage />);
    expect(screen.getByText('Pencatatan tugas lapangan')).toBeTruthy();
    expect(screen.getByText(/Petugas Penjemputan/)).toBeTruthy();
    expect(screen.queryByText(/countersign/)).toBeNull();
  });

  it('menunggu hidrasi sesi tanpa menampilkan data peran yang salah', () => {
    authState.user = null;
    render(<AplikasiMobilePage />);
    expect(screen.getByRole('status').textContent).toContain('Memuat sesi');
    expect(screen.queryByRole('button', { name: /Keluar/ })).toBeNull();
  });
});
