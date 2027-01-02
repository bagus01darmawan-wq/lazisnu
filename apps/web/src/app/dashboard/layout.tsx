'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Sidebar from '@/components/Sidebar';
import { useAuthStore, type SessionUser } from '@/store/useAuthStore';
import { usePathname, useRouter } from 'next/navigation';
import api from '@/lib/api';
import { dashboardRedirectForRole } from '@/lib/role-landing';
import { startSessionKeeper } from '@/lib/session-keeper';
import { Menu } from 'lucide-react';
import { MENU_ITEMS } from '@/lib/menu-config';
import ThemeSwitcher from '@/components/ThemeSwitcher';

const SIDEBAR_STORAGE_KEY = 'lazisnu-sidebar';

function breadcrumbFor(pathname: string): { group: string; title: string } {
  if (pathname === '/dashboard/aplikasi') return { group: 'Aplikasi', title: 'Aplikasi Mobile / PWA' };
  const item = MENU_ITEMS.find(
    (entry) => pathname === entry.path || pathname.startsWith(`${entry.path}/`),
  );
  if (item) return { group: item.group, title: item.title };
  const segments = pathname.split('/').filter(Boolean);
  const title = segments.pop()?.replace(/-/g, ' ') || 'Ringkasan';
  return { group: 'Dashboard', title };
}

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
  // setelah idle (penyebab utama "keluar sendiri" dari dashboard).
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
  const [isSidebarCompact, setIsSidebarCompact] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'compact') {
          setIsSidebarCompact(true);
        }
      } catch { /* storage blocked */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const toggleSidebarCompact = () => {
    setIsSidebarCompact((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? 'compact' : 'wide');
      } catch { /* storage blocked */ }
      return next;
    });
  };

  // Penjaga sisi klien: sesi yang baru terhidrasi setelah refresh token (atau
  // sessionStorage dari tab lain) tetap diarahkan ke halaman sesuai peran.
  useEffect(() => {
    if (roleRedirect) router.replace(roleRedirect);
  }, [roleRedirect, router]);

  const breadcrumb = useMemo(() => breadcrumbFor(pathname), [pathname]);
  const isMigratedPage = pathname === '/dashboard/overview';

  if (roleRedirect) {
    return (
      <div className="mk-shell-loading">
        <div role="status">Mengalihkan ke halaman yang sesuai…</div>
      </div>
    );
  }

  return (
    <div className="mk-shell">
      <Sidebar
        role={user?.role}
        userName={user?.fullName}
        isMobileOpen={isMobileSidebarOpen}
        isCompact={isSidebarCompact}
        onToggleCompact={toggleSidebarCompact}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
      />

      <main className="mk-main">
        <header className="mk-topbar">
          <div className="mk-topbar-inner">
            <div className="mk-topbar-context">
              <button
                onClick={() => setIsMobileSidebarOpen(true)}
                className="mk-icon-btn mk-mobile-menu"
                aria-label="Buka navigasi"
                aria-expanded={isMobileSidebarOpen}
                aria-controls="sidebar"
                type="button"
              >
                <Menu size={20} aria-hidden="true" />
              </button>
              <div className="mk-crumb">
                <span>{breadcrumb.group}</span>
                <i aria-hidden="true" />
                <strong>{breadcrumb.title}</strong>
              </div>
            </div>
            <div className="mk-topbar-actions">
              <ThemeSwitcher />
            </div>
          </div>
        </header>

        {isMigratedPage ? (
          <div className="mk-page-content">{children}</div>
        ) : (
          <div className="legacy-surface p-4 md:p-8 w-full max-w-full overflow-x-hidden min-w-0">
            {children}
          </div>
        )}
      </main>
    </div>
  );
}
