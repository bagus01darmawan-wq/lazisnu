import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { dashboardRedirectForRole, landingPathForRole } from '@/lib/role-landing';

function redirectTo(request: NextRequest, pathname: string) {
  return NextResponse.redirect(new URL(pathname, request.url));
}

export async function middleware(request: NextRequest) {
  const token = request.cookies.get('lazisnu_token')?.value;
  const refreshToken = request.cookies.get('lazisnu_refresh_token')?.value;
  const path = request.nextUrl.pathname;
  const isAuthPage = path.startsWith('/login');

  // 1. Redirect to login if no token and trying to access dashboard.
  // Lubang logout-spontan yang ditutup: cookie access (15 mnt) bisa kedaluwarsa
  // saat tab hidden (session-keeper pause) — tapi refresh cookie (365 hari)
  // biasanya masih hidup. Jangan redirect membabi-buta; beri kesempatan
  // pulih via client (session-keeper mount-refresh + interceptor /auth/me).
  // Backend tetap menegakkan auth+RBAC per request API, jadi shell tanpa
  // data yang sempat ter-render tidak membocorkan apa pun.
  if (!token && !isAuthPage) {
    if (refreshToken) {
      // /dashboard/persetujuan sudah dihapus: arahkan ke overview agar layout
      // memulihkan sesi lalu mengarahkan peran ke tujuan yang benar.
      if (path === '/dashboard/persetujuan') return redirectTo(request, '/dashboard/overview');
      return NextResponse.next();
    }
    return redirectTo(request, '/login');
  }

  if (token) {
    const jwtSecretRaw = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
    if (!jwtSecretRaw || jwtSecretRaw.length < 32) {
      console.error('[SECURITY] JWT_ACCESS_SECRET (atau JWT_SECRET fallback) tidak terkonfigurasi atau kurang dari 32 karakter!');
      if (isAuthPage) {
        const response = NextResponse.next();
        response.cookies.delete('lazisnu_token');
        return response;
      }
      const response = redirectTo(request, '/login');
      response.cookies.delete('lazisnu_token');
      return response;
    }

    try {
      const secret = new TextEncoder().encode(jwtSecretRaw);
      const { payload } = await jwtVerify(token, secret);
      const userRole = typeof payload.role === 'string' ? payload.role : '';

      // 2. Already logged in and trying to access login page: land per role.
      if (isAuthPage) {
        return redirectTo(request, landingPathForRole(userRole));
      }

      // 3. Full dashboard redirect for non-admin roles (SP/SK/PETUGAS), and
      // keep admins out of the staff info page. Admin yang membuka
      // /dashboard/persetujuan tidak dialihkan -> halaman sudah dihapus (404).
      const roleRedirect = dashboardRedirectForRole(userRole, path);
      if (roleRedirect) {
        return redirectTo(request, roleRedirect);
      }

      // 4. Restricted routes for Admin Kecamatan only
      if ((path.includes('/audit-log')) &&
          userRole !== 'ADMIN_KECAMATAN') {
        return redirectTo(request, landingPathForRole(userRole));
      }

      // Restricted routes: users only for Kecamatan + Ranting
      if (path.includes('/users') &&
          userRole !== 'ADMIN_KECAMATAN' && userRole !== 'ADMIN_RANTING') {
        return redirectTo(request, landingPathForRole(userRole));
      }

      // Data Master: Admin Kecamatan + Admin Ranting (AR hanya seksi akun staf;
      // pembatasan seksi di halaman dan otorisasi API tetap ditegakkan backend).
      if (path.includes('/master') &&
          userRole !== 'ADMIN_KECAMATAN' && userRole !== 'ADMIN_RANTING') {
        return redirectTo(request, landingPathForRole(userRole));
      }

      // Restricted routes: wa-monitor only for Kecamatan, Ranting, and Bendahara
      if (path.includes('/wa-monitor') &&
          userRole !== 'ADMIN_KECAMATAN' && userRole !== 'ADMIN_RANTING') {
        return redirectTo(request, landingPathForRole(userRole));
      }

      // Restricted routes for Reports (all except petugas)
      if (path.includes('/reports') && userRole === 'PETUGAS') {
        return redirectTo(request, landingPathForRole(userRole));
      }

      // Re-submit tracker is read-only and available to all dashboard reporting roles.
      if (path.includes('/resubmit') &&
          userRole !== 'ADMIN_KECAMATAN' && userRole !== 'ADMIN_RANTING') {
        return redirectTo(request, landingPathForRole(userRole));
      }

      // Laporan Berita Acara — baca saja untuk Ranting & MWC.
      // Bendahara Ranting menandatangani di aplikasi mobile (tab Keuangan),
      // jadi role staf tidak perlu halaman ini.
      if (path.includes('/setoran') &&
          userRole !== 'ADMIN_KECAMATAN' && userRole !== 'ADMIN_RANTING') {
        return redirectTo(request, landingPathForRole(userRole));
      }
    } catch {
      // Access token expire/invalid — JANGAN langsung logout bila refresh token
      // masih ada. Client akan memulihkan sesi via POST /api/auth/refresh
      // (interceptor axios / session-keeper). RBAC tetap ditegakkan backend.
      if (refreshToken) {
        if (isAuthPage || path === '/dashboard/persetujuan') {
          return redirectTo(request, '/dashboard/overview');
        }
        return NextResponse.next();
      }
      if (isAuthPage) {
        const response = NextResponse.next();
        response.cookies.delete('lazisnu_token');
        return response;
      }
      const response = redirectTo(request, '/login');
      response.cookies.delete('lazisnu_token');
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!api|_next/static|_next/image|favicon\\.ico|.*\\.(?:png|svg|jpg|jpeg|gif|webp)$).*)',
  ],
};
