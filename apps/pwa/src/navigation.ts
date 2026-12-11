import { useEffect, useState } from 'react';
import type { PwaRole } from './domain.ts';

export const fieldPages = {
  Beranda: 'beranda',
  Tugas: 'tugas',
  Scan: 'scan',
  Riwayat: 'riwayat',
  Setoran: 'setoran',
} as const;

export type FieldTab = keyof typeof fieldPages;
export type FieldPage = (typeof fieldPages)[FieldTab];
type OfficePage = 'persetujuan' | 'rekap' | 'profil' | 'setoran';
export type PwaPage = FieldPage | OfficePage;

const routes: Record<PwaRole, readonly PwaPage[]> = {
  PETUGAS: [...Object.values(fieldPages), 'profil'],
  STAF_PENGUMPULAN: ['persetujuan', 'profil'],
  STAF_KEUANGAN: ['setoran', 'profil'],
  ADMIN_RANTING: ['rekap', 'profil'],
  ADMIN_KECAMATAN: ['rekap', 'profil'],
};

const knownPages = new Set<string>(Object.values(routes).flat());

function pageFromUrl() {
  const page = window.location.hash.slice(1);
  return knownPages.has(page) ? page as PwaPage : undefined;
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

export function pageForRole(role: PwaRole, requested?: PwaPage) {
  const allowed = routes[role];
  const denied = requested !== undefined && !allowed.includes(requested);
  return { page: requested && !denied ? requested : allowed[0], denied };
}

export function navigateTo(page: PwaPage) {
  const anchor = '#' + page;
  if (window.location.hash !== anchor) window.location.hash = anchor;
}

export function fieldTab(page: PwaPage): FieldTab {
  const entry = (Object.keys(fieldPages) as FieldTab[]).find(tab => fieldPages[tab] === page);
  return entry ?? 'Beranda';
}
