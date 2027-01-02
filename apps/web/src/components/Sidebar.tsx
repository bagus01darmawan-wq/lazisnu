'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getMenuGroups, UserRole } from '@/lib/menu-config';
import { webRoleLabel } from '@/lib/role-landing';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { LogOut, Loader2, X, PanelLeftClose, PanelLeftOpen, Smartphone } from 'lucide-react';
import Image from 'next/image';

interface SidebarProps {
  role?: UserRole;
  userName?: string;
  isMobileOpen?: boolean;
  isCompact?: boolean;
  onToggleCompact?: () => void;
  onMobileClose?: () => void;
}

const Sidebar = ({
  role: initialRole,
  userName: initialUserName,
  isMobileOpen = false,
  isCompact = false,
  onToggleCompact,
  onMobileClose,
}: SidebarProps) => {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();

  const role = user?.role || initialRole;
  const userName = user?.fullName || initialUserName;

  if (!role) {
    return (
      <aside className="mk-sidebar" id="sidebar">
        <div className="mk-sidebar-loading" role="status" aria-label="Memuat navigasi">
          <Loader2 className="animate-spin" size={24} />
        </div>
      </aside>
    );
  }

  const groups = getMenuGroups(role);
  const isStaffRole = groups.length === 0;

  return (
    <>
      {isMobileOpen && (
        <div
          className="mk-sidebar-overlay"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn('mk-sidebar', isCompact && 'is-compact', isMobileOpen && 'is-open')}
        id="sidebar"
        aria-label="Navigasi LAZISNU"
      >
        <div className="mk-sidebar-panel">
          <div className="mk-sidebar-brand">
            <Link href="/dashboard/overview" className="mk-brand-link" aria-label="NU Care LAZISNU">
              <Image
                src="/lazisnu-white.svg"
                alt="NU Care LAZISNU"
                width={96}
                height={68}
                className="mk-emblem"
                priority
              />
            </Link>
            <button
              type="button"
              onClick={onToggleCompact}
              className="mk-icon-btn mk-collapse-btn"
              aria-label={isCompact ? 'Lebarkan sidebar' : 'Ringkas sidebar'}
              aria-expanded={!isCompact}
              title={isCompact ? 'Lebarkan sidebar' : 'Ringkas sidebar'}
            >
              {isCompact ? <PanelLeftOpen size={20} aria-hidden="true" /> : <PanelLeftClose size={20} aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={onMobileClose}
              className="mk-icon-btn mk-close-btn"
              aria-label="Tutup navigasi"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>

          <nav className="mk-nav" aria-label="Navigasi dashboard">
            {isStaffRole ? (
              <div className="mk-nav-group" role="group" aria-labelledby="mk-group-aplikasi">
                <p id="mk-group-aplikasi" className="mk-nav-group-label">Aplikasi</p>
                <Link
                  href="/dashboard/aplikasi"
                  aria-current={pathname === '/dashboard/aplikasi' ? 'page' : undefined}
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.innerWidth < 900) onMobileClose?.();
                  }}
                >
                  <Smartphone size={19} className="mk-nav-icon" aria-hidden="true" />
                  <span>Aplikasi Mobile / PWA</span>
                </Link>
              </div>
            ) : (
              groups.map((group) => (
                <div key={group.label} className="mk-nav-group" role="group" aria-labelledby={`mk-group-${group.label.toLowerCase()}`}>
                  <p id={`mk-group-${group.label.toLowerCase()}`} className="mk-nav-group-label">{group.label}</p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = pathname === item.path || pathname.startsWith(`${item.path}/`);
                    return (
                      <Link
                        key={item.path}
                        href={item.path}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          if (typeof window !== 'undefined' && window.innerWidth < 900) onMobileClose?.();
                        }}
                      >
                        <Icon size={19} className="mk-nav-icon" aria-hidden="true" />
                        <span>{item.title}</span>
                      </Link>
                    );
                  })}
                </div>
              ))
            )}
          </nav>

          <div className="mk-sidebar-footer">
            <div className="mk-sidebar-account">
              <span className="mk-avatar" aria-hidden="true">
                {userName?.charAt(0).toUpperCase() || 'U'}
              </span>
              <span className="mk-brand-copy">
                <strong>{userName}</strong>
                <small>{webRoleLabel(role)}</small>
              </span>
            </div>
            <button
              type="button"
              onClick={() => logout()}
              className="mk-logout-btn"
              aria-label="Keluar"
            >
              <LogOut size={18} aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
