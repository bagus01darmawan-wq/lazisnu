'use client';

import React from 'react';
import { Loader2, LogOut, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuthStore } from '@/store/useAuthStore';
import { webRoleLabel } from '@/lib/role-landing';

const guidanceByRole: Record<string, { title: string; description: string }> = {
  PETUGAS: {
    title: 'Pencatatan tugas lapangan',
    description:
      'Catat penjemputan kaleng, setoran, dan tanda tangan berita acara melalui aplikasi Lazisnu di HP Android atau PWA Lazisnu di iPhone/browser.',
  },
  STAF_PENGUMPULAN: {
    title: 'Persetujuan draf penugasan',
    description:
      'Pemeriksaan dan persetujuan draf penugasan dilakukan melalui aplikasi Lazisnu di HP Android atau PWA Lazisnu.',
  },
  STAF_KEUANGAN: {
    title: 'Persetujuan draf dan tanda tangan BA',
    description:
      'Persetujuan draf dan tanda tangan berita acara (countersign) dilakukan melalui aplikasi Lazisnu di HP Android atau PWA Lazisnu.',
  },
};

const fallbackGuidance = {
  title: 'Pekerjaan lapangan dan persetujuan staf',
  description: 'Pekerjaan staf dan petugas dilakukan melalui aplikasi Lazisnu di HP Android atau PWA Lazisnu.',
};

export default function AplikasiMobilePage() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <div role="status" className="flex items-center gap-3 text-sm text-[var(--surface-ink)]/70">
            <Loader2 className="animate-spin" size={18} aria-hidden="true" />
            Memuat sesi…
          </div>
        </Card>
      </div>
    );
  }

  const guidance = guidanceByRole[user.role] ?? fallbackGuidance;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[var(--primary)]/15 text-[var(--primary)]">
          <Smartphone size={22} aria-hidden="true" />
        </span>
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[var(--accent)]">Dashboard Web</p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">Gunakan Aplikasi Mobile / PWA</h1>
        </div>
      </div>

      <Card>
        <div className="flex flex-col gap-4 text-sm text-[var(--surface-ink)]">
          <p>
            Halo, <strong>{user.fullName}</strong> ({webRoleLabel(user.role)}).
          </p>
          <p>{guidance.description}</p>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--hover)] p-4">
            <p className="font-bold">{guidance.title}</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[var(--surface-ink)]/80">
              <li>Buka aplikasi Lazisnu di HP Android atau PWA Lazisnu di iPhone/browser.</li>
              <li>Masuk menggunakan akun yang sama.</li>
              <li>Lanjutkan pekerjaan sesuai peran — persetujuan draf, tanda tangan BA, atau pencatatan tugas.</li>
            </ol>
          </div>

          <p className="text-xs text-[var(--surface-ink)]/70">
            Dashboard web ini tetap tersedia untuk Admin Ranting dan Admin Kecamatan. Halaman Persetujuan web sudah dihapus.
          </p>

          <div className="pt-1">
            <Button type="button" variant="danger" onClick={logout}>
              <LogOut size={18} className="mr-2" aria-hidden="true" />
              Keluar
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
