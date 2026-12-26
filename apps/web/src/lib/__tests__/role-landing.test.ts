import { describe, expect, it } from 'vitest';
import {
  ADMIN_OVERVIEW_PATH,
  MOBILE_APP_PATH,
  dashboardRedirectForRole,
  isMobileAppRole,
  isWebAdminRole,
  landingPathForRole,
  webRoleLabel,
} from '../role-landing';

describe('role-landing peran web', () => {
  it('SP, SK, dan PETUGAS diarahkan ke halaman info aplikasi; admin ke overview', () => {
    for (const role of ['STAF_PENGUMPULAN', 'STAF_KEUANGAN', 'PETUGAS']) {
      expect(isMobileAppRole(role)).toBe(true);
      expect(isWebAdminRole(role)).toBe(false);
      expect(landingPathForRole(role)).toBe(MOBILE_APP_PATH);
    }
    for (const role of ['ADMIN_RANTING', 'ADMIN_KECAMATAN']) {
      expect(isMobileAppRole(role)).toBe(false);
      expect(isWebAdminRole(role)).toBe(true);
      expect(landingPathForRole(role)).toBe(ADMIN_OVERVIEW_PATH);
    }
    expect(isMobileAppRole(null)).toBe(false);
    expect(isWebAdminRole(undefined)).toBe(false);
    expect(landingPathForRole(undefined)).toBe(ADMIN_OVERVIEW_PATH);
  });

  it('pengalihan dashboard penuh untuk peran non-admin tanpa mengunci halaman aplikasi', () => {
    for (const role of ['STAF_PENGUMPULAN', 'STAF_KEUANGAN', 'PETUGAS']) {
      expect(dashboardRedirectForRole(role, '/dashboard/overview')).toBe(MOBILE_APP_PATH);
      expect(dashboardRedirectForRole(role, '/dashboard/persetujuan')).toBe(MOBILE_APP_PATH);
      expect(dashboardRedirectForRole(role, '/dashboard/cans')).toBe(MOBILE_APP_PATH);
      expect(dashboardRedirectForRole(role, MOBILE_APP_PATH)).toBeNull();
    }
  });

  it('admin tidak diarahkan dari rute laporan, tetapi dialihkan dari halaman info aplikasi', () => {
    expect(dashboardRedirectForRole('ADMIN_RANTING', '/dashboard/persetujuan')).toBeNull();
    expect(dashboardRedirectForRole('ADMIN_KECAMATAN', '/dashboard/persetujuan')).toBeNull();
    expect(dashboardRedirectForRole('ADMIN_RANTING', '/dashboard/overview')).toBeNull();
    expect(dashboardRedirectForRole('ADMIN_KECAMATAN', MOBILE_APP_PATH)).toBe(ADMIN_OVERVIEW_PATH);
    expect(dashboardRedirectForRole('ADMIN_RANTING', MOBILE_APP_PATH)).toBe(ADMIN_OVERVIEW_PATH);
    expect(dashboardRedirectForRole(null, '/dashboard/overview')).toBeNull();
  });

  it('label peran dikenal dan aman untuk nilai tak dikenal', () => {
    expect(webRoleLabel('PETUGAS')).toBe('Petugas Penjemputan');
    expect(webRoleLabel('STAF_PENGUMPULAN')).toBe('Staf Pengumpulan');
    expect(webRoleLabel('STAF_KEUANGAN')).toBe('Staf Keuangan');
    expect(webRoleLabel('ADMIN_RANTING')).toBe('Admin Ranting');
    expect(webRoleLabel('ADMIN_KECAMATAN')).toBe('Admin Kecamatan');
    expect(webRoleLabel('PERAN_ASING')).toBe('Pengguna');
    expect(webRoleLabel(null)).toBe('Pengguna');
  });
});
