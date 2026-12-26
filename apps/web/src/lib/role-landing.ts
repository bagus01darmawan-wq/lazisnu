export type WebDashboardRole =
  | 'ADMIN_KECAMATAN'
  | 'ADMIN_RANTING'
  | 'PETUGAS'
  | 'STAF_PENGUMPULAN'
  | 'STAF_KEUANGAN';

export const MOBILE_APP_PATH = '/dashboard/aplikasi';
export const ADMIN_OVERVIEW_PATH = '/dashboard/overview';

const MOBILE_APP_ROLES = new Set<string>(['PETUGAS', 'STAF_PENGUMPULAN', 'STAF_KEUANGAN']);
const ADMIN_ROLES = new Set<string>(['ADMIN_RANTING', 'ADMIN_KECAMATAN']);

export const webRoleLabels: Record<WebDashboardRole, string> = {
  ADMIN_KECAMATAN: 'Admin Kecamatan',
  ADMIN_RANTING: 'Admin Ranting',
  PETUGAS: 'Petugas Penjemputan',
  STAF_PENGUMPULAN: 'Staf Pengumpulan',
  STAF_KEUANGAN: 'Staf Keuangan',
};

export function isMobileAppRole(role: string | null | undefined): boolean {
  return typeof role === 'string' && MOBILE_APP_ROLES.has(role);
}

export function isWebAdminRole(role: string | null | undefined): boolean {
  return typeof role === 'string' && ADMIN_ROLES.has(role);
}

export function webRoleLabel(role: string | null | undefined): string {
  return role && Object.hasOwn(webRoleLabels, role)
    ? webRoleLabels[role as WebDashboardRole]
    : 'Pengguna';
}

/**
 * Halaman awal web per peran. SP/SK/Petugas tidak punya menu dashboard web
 * (pekerjaan mereka di Mobile/PWA), jadi diarahkan ke halaman informasi.
 */
export function landingPathForRole(role: string | null | undefined): string {
  return isMobileAppRole(role) ? MOBILE_APP_PATH : ADMIN_OVERVIEW_PATH;
}

/**
 * Pengalihan rute dashboard untuk peran non-admin dan penjaga halaman info
 * dari admin. `null` berarti rute boleh dirender apa adanya.
 */
export function dashboardRedirectForRole(
  role: string | null | undefined,
  pathname: string,
): string | null {
  if (!role) return null;
  if (isMobileAppRole(role)) {
    return pathname === MOBILE_APP_PATH ? null : MOBILE_APP_PATH;
  }
  if (isWebAdminRole(role)) {
    return pathname === MOBILE_APP_PATH ? ADMIN_OVERVIEW_PATH : null;
  }
  return null;
}
