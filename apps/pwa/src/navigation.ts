import { useEffect, useState } from 'react';
import type { PwaRole } from './domain.ts';

export const fieldPages = { Beranda: 'beranda', Tugas: 'tugas', Scan: 'scan', Riwayat: 'riwayat', Setoran: 'setoran', Profil: 'profil' } as const;
export type FieldTab = keyof typeof fieldPages;
export type PwaPage = (typeof fieldPages)[FieldTab] | 'profil' | 'persetujuan' | 'laporan' | 'rekap';
const routes: Record<PwaRole, readonly PwaPage[]> = {
  PETUGAS: [...Object.values(fieldPages), 'profil'],
  STAF_KEUANGAN: ['laporan', 'persetujuan', 'profil'],
  STAF_PENGUMPULAN: ['persetujuan', 'profil'],
  ADMIN_RANTING: ['rekap', 'profil'],
  ADMIN_KECAMATAN: ['rekap', 'profil'],
};
const pages = new Set<string>(Object.values(routes).flat());

export function pageForRole(role: PwaRole, requested?: PwaPage): PwaPage {
  const allowed = routes[role];
  const normalized = requested === 'setoran' && role === 'STAF_KEUANGAN' ? 'laporan' : requested;
  return normalized && allowed.includes(normalized) ? normalized : allowed[0];
}

function pageFromUrl(): PwaPage | undefined {
  const page = window.location.hash.slice(1);
  return pages.has(page) ? page as PwaPage : undefined;
}

export function useRequestedPage() {
  const [requested, setRequested] = useState(pageFromUrl);
  useEffect(() => {
    const changed = () => setRequested(pageFromUrl());
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  return requested;
}

export function navigateTo(page: PwaPage) {
  const anchor = '#' + page;
  if (window.location.hash !== anchor) window.location.hash = anchor;
}

export function fieldTab(page: PwaPage): FieldTab {
  return (Object.keys(fieldPages) as FieldTab[]).find(tab => fieldPages[tab] === page) ?? 'Beranda';
}
