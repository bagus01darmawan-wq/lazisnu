import { describe, it, expect } from 'vitest';
import { getMenuItems, MENU_ITEMS } from '../menu-config';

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
