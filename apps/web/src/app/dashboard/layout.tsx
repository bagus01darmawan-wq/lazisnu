'use client';

import React, { useState, useEffect } from 'react';
import Sidebar from '@/components/Sidebar';
import { useAuthStore, type SessionUser } from '@/store/useAuthStore';
import { usePathname, useRouter } from 'next/navigation';
import api from '@/lib/api';
import { dashboardRedirectForRole } from '@/lib/role-landing';
import { startSessionKeeper } from '@/lib/session-keeper';
import { Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import ThemeSwitcher from '@/components/ThemeSwitcher';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, setUser } = useAuthStore();
  const pathname = usePathname();
  const router = useRouter();
  const roleRedirect = user ? dashboardRedirectForRole(user.role, pathname) : null;

  // Refresh token proaktif — access token (15 menit) selalu diperbarui
  // sebelum expire selama tab terbuka, sehingga pengguna tidak di-logout
  // setelah idle (penyebab utama "keluar sendiri" di dashboard).
  useEffect(() => {
    startSessionKeeper();
  }, []);

  // Hidrasi profil: sessionStorage (zustand persist) kosong di tab baru,
  // padahal cookie token masih valid. Tanpa ini Sidebar spinner selamanya.
  // Kegagalan 401 ditangani interceptor api (refresh → redirect /login).
  useEffect(() => {
    if (user) return;
    let cancelled = false;
    api
      .get<{ success: boolean; data: SessionUser }>('/auth/me')
      .then((res) => {
        if (!cancelled) setUser(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, setUser]);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarVisible, setIsDesktopSidebarVisible] = useState(true);

  // Penjaga sisi klien: sesi yang baru terhidrasi setelah refresh token (atau
  // sessionStorage dari tab lain) tetap diarahkan ke halaman sesuai peran.
  useEffect(() => {
    if (roleRedirect) router.replace(roleRedirect);
  }, [roleRedirect, router]);

  // Extract page title from pathname
  const getPageTitle = () => {
    const segments = pathname.split('/').filter(Boolean);
    if (pathname === '/dashboard/aplikasi') return 'Aplikasi Mobile / PWA';
    if (pathname.match(/^\/dashboard\/users\/[^/]+$/)) return 'Detail Petugas';
    return segments.pop()?.replace(/-/g, ' ') || 'Overview';
  };
  const pageTitle = getPageTitle();

  if (roleRedirect) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--canvas)] px-4">
        <div
          role="status"
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-sm text-[var(--surface-ink)]/80"
        >
          Mengalihkan ke halaman yang sesuai…
        </div>
      </div>
    );
  }

  return (
    <div className="flex bg-[var(--canvas)] min-h-screen overflow-x-hidden">
      <Sidebar
        role={user?.role}
        userName={user?.fullName}
        isMobileOpen={isMobileSidebarOpen}
        isDesktopVisible={isDesktopSidebarVisible}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
      />

      <main className={cn(
        "flex-1 min-h-screen flex flex-col transition-all duration-300 w-full min-w-0",
        isDesktopSidebarVisible ? "lg:ml-64" : "lg:ml-0"
      )}>
        {/* Top Header */}
        <header className="h-16 bg-[var(--canvas)]/80 backdrop-blur-md sticky top-0 z-30 px-4 md:px-8 flex items-center justify-between border-b border-[var(--border)]">
          <div className="flex items-center gap-3 md:gap-4">
            <button
              onClick={() => setIsMobileSidebarOpen(true)}
              className="lg:hidden p-3 rounded-xl bg-white/5 hover:bg-white/10 text-[var(--text)] transition-all"
              aria-label="Buka menu"
              aria-expanded={isMobileSidebarOpen}
              aria-controls="sidebar"
              type="button"
            >
              <Menu size={20} />
            </button>

            {/* Desktop sidebar toggle */}
            <button
              onClick={() => setIsDesktopSidebarVisible((v) => !v)}
              className="hidden lg:flex p-3 rounded-xl bg-white/5 hover:bg-white/10 text-[var(--text)] transition-all active:scale-95"
              aria-label={isDesktopSidebarVisible ? "Sembunyikan sidebar" : "Tampilkan sidebar"}
              aria-expanded={isDesktopSidebarVisible}
              aria-controls="sidebar"
              type="button"
            >
              {isDesktopSidebarVisible ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}
            </button>

            <div className="flex items-center gap-2">
              <span className="text-[var(--text)]/70 text-xs md:text-sm font-medium hidden sm:block">Dashboard</span>
              <span className="text-[var(--text)]/50 hidden sm:block">/</span>
              <span className="text-[var(--text)] font-bold text-xs md:text-sm capitalize truncate max-w-[150px]">{pageTitle}</span>
            </div>
          </div>
          <div className="flex items-center gap-4">
             <ThemeSwitcher />
             <div className="text-right hidden sm:block">
                <p className="text-xs font-bold text-[var(--text)]">{user?.fullName}</p>
               <p className="text-[10px] text-[var(--text)]/70 font-bold uppercase">{user?.role?.replace(/_/g, ' ')}</p>
             </div>
             <div className="w-8 h-8 md:w-9 md:h-9 bg-[var(--primary)] rounded-xl flex items-center justify-center text-[var(--primary-ink)] font-bold text-sm shadow-lg shadow-[var(--primary)]/20">
                {user?.fullName?.charAt(0).toUpperCase() || 'U'}
             </div>
          </div>
        </header>

        <div className="p-4 md:p-8 w-full max-w-full overflow-x-hidden min-w-0">
          {children}
        </div>
      </main>
    </div>
  );
}
