import { describe, it, expect } from 'vitest';
import { getMenuItems, getMenuGroups, MENU_ITEMS, MENU_GROUP_ORDER } from '../menu-config';

describe('menu-config peran C1', () => {
  it('staf pengumpulan, staf keuangan, dan petugas tidak punya menu dashboard web', () => {
    expect(getMenuItems('STAF_PENGUMPULAN')).toEqual([]);
    expect(getMenuItems('STAF_KEUANGAN')).toEqual([]);
    expect(getMenuItems('PETUGAS')).toEqual([]);
  });

  it('menu Persetujuan web sudah dihapus dari seluruh peran', () => {
    expect(MENU_ITEMS.some((item) => item.path === '/dashboard/persetujuan')).toBe(false);
    for (const role of ['ADMIN_KECAMATAN', 'ADMIN_RANTING', 'PETUGAS', 'STAF_PENGUMPULAN', 'STAF_KEUANGAN'] as const) {
      expect(getMenuItems(role).map((m) => m.path)).not.toContain('/dashboard/persetujuan');
    }
  });

  it('admin ranting melihat Berita Acara (bukan Rekap MWC)', () => {
    const paths = getMenuItems('ADMIN_RANTING').map((m) => m.path);
    expect(paths).toContain('/dashboard/setoran');
    expect(paths).not.toContain('/dashboard/rekap-mwc');
  });

  it('admin kecamatan (MWC) ikut melihat laporan Berita Acara', () => {
    const paths = getMenuItems('ADMIN_KECAMATAN').map((m) => m.path);
    expect(paths).toContain('/dashboard/rekap-mwc');
    expect(paths).toContain('/dashboard/overview');
    expect(paths).not.toContain('/dashboard/persetujuan');
    // Koreksi Pion 23 Sep 2026: halaman /dashboard/setoran kini laporan
    // baca-saja "BA sudah diterbitkan", jadi MWC juga berhak melihatnya.
    expect(paths).toContain('/dashboard/setoran');
  });

  it('staf keuangan TIDAK melihat halaman BA web — dia tanda tangan di mobile', () => {
    // Bendahara Ranting = STAF_KEUANGAN bercakupan ranting; tanda tangan BA
    // ranting dilakukan di aplikasi mobile (tab Keuangan), bukan di web.
    expect(getMenuItems('STAF_KEUANGAN').map((m) => m.path)).not.toContain('/dashboard/setoran');
  });

  it('item laporan C1 yang tersisa punya ikon + path dashboard', () => {
    for (const m of MENU_ITEMS.filter((x) =>
      ['/dashboard/setoran', '/dashboard/rekap-mwc'].includes(x.path),
    )) {
      expect(m.icon).toBeTruthy();
      expect(m.roles.length).toBeGreaterThan(0);
    }
  });
});

describe('menu-config — pengelompokan mockup (D-34 K-03)', () => {
  it('memakai urutan grup Dashboard, Operasional, Laporan, Pengelolaan', () => {
    expect(MENU_GROUP_ORDER).toEqual(['Dashboard', 'Operasional', 'Laporan', 'Pengelolaan']);
    expect(getMenuGroups('ADMIN_KECAMATAN').map((g) => g.label)).toEqual(MENU_GROUP_ORDER);
  });

  it('admin ranting tidak punya grup kosong dan tetap tanpa Persetujuan', () => {
    const groups = getMenuGroups('ADMIN_RANTING');
    expect(groups.every((g) => g.items.length > 0)).toBe(true);
    expect(groups.map((g) => g.label)).toEqual(['Dashboard', 'Operasional', 'Laporan', 'Pengelolaan']);
    expect(groups.flatMap((g) => g.items.map((i) => i.path))).not.toContain('/dashboard/persetujuan');
    expect(groups.find((g) => g.label === 'Laporan')?.items.map((i) => i.path)).not.toContain('/dashboard/rekap-mwc');
  });

  it('label menu mengikuti mockup', () => {
    const labels = MENU_ITEMS.map((i) => i.title);
    expect(labels).toContain('Ringkasan');
    expect(labels).toContain('Produktivitas PPK');
    expect(labels).toContain('Kelola kaleng');
    expect(labels).toContain('Penugasan rutin');
    expect(labels).toContain('Berita acara');
    expect(labels).toContain('Manajemen petugas');
  });
});
