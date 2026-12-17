import { useEffect, useState } from 'react';

export const fieldPages = { Beranda: 'beranda', Tugas: 'tugas', Scan: 'scan', Riwayat: 'riwayat', Setoran: 'setoran' } as const;
export type FieldTab = keyof typeof fieldPages;
export type PwaPage = (typeof fieldPages)[FieldTab];
const pages = new Set<string>(Object.values(fieldPages));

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
