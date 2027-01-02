import {
  Activity,
  BarChart3,
  Box,
  Users,
  ClipboardList,
  FileText,
  History,
  ShieldAlert,
  MessageSquare,
  Database,
  FileSignature,
  PieChart,
  LucideIcon
} from 'lucide-react';

// C1-T0 (§14.13): 2 role staf + petugas dikenali agar cocok dengan enum
// UserRole shared-types. Mereka tidak punya menu dashboard web
// (getMenuItems mengembalikan []) dan diarahkan ke /dashboard/aplikasi.
export type UserRole = 'ADMIN_KECAMATAN' | 'ADMIN_RANTING' | 'PETUGAS' | 'STAF_PENGUMPULAN' | 'STAF_KEUANGAN';

export type MenuGroup = 'Dashboard' | 'Operasional' | 'Laporan' | 'Pengelolaan';

export const MENU_GROUP_ORDER: MenuGroup[] = ['Dashboard', 'Operasional', 'Laporan', 'Pengelolaan'];

export interface MenuItem {
  title: string;
  path: string;
  icon: LucideIcon;
  roles: UserRole[];
  group: MenuGroup;
}

export const MENU_ITEMS: MenuItem[] = [
  {
    title: 'Ringkasan',
    path: '/dashboard/overview',
    icon: BarChart3,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Dashboard',
  },
  {
    title: 'Produktivitas PPK',
    path: '/dashboard/produktivitas',
    icon: Activity,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Dashboard',
  },
  {
    title: 'Kelola kaleng',
    path: '/dashboard/cans',
    icon: Box,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Operasional',
  },
  {
    title: 'Penugasan rutin',
    path: '/dashboard/assignments',
    icon: ClipboardList,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Operasional',
  },
  {
    title: 'Berita acara',
    path: '/dashboard/setoran',
    icon: FileSignature,
    roles: ['ADMIN_RANTING', 'ADMIN_KECAMATAN'],
    group: 'Operasional',
  },
  {
    title: 'Laporan keuangan',
    path: '/dashboard/reports',
    icon: FileText,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Laporan',
  },
  {
    title: 'Rekap MWC',
    path: '/dashboard/rekap-mwc',
    icon: PieChart,
    roles: ['ADMIN_KECAMATAN'],
    group: 'Laporan',
  },
  {
    title: 'Riwayat koreksi',
    path: '/dashboard/resubmit',
    icon: History,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Laporan',
  },
  {
    title: 'WhatsApp Monitor',
    path: '/dashboard/wa-monitor',
    icon: MessageSquare,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Laporan',
  },
  {
    title: 'Manajemen petugas',
    path: '/dashboard/users',
    icon: Users,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Pengelolaan',
  },
  {
    title: 'Data master',
    path: '/dashboard/master',
    icon: Database,
    roles: ['ADMIN_KECAMATAN', 'ADMIN_RANTING'],
    group: 'Pengelolaan',
  },
  {
    title: 'Log aktivitas',
    path: '/dashboard/audit-log',
    icon: ShieldAlert,
    roles: ['ADMIN_KECAMATAN'],
    group: 'Pengelolaan',
  },
];

export const getMenuItems = (role: UserRole) => {
  return MENU_ITEMS.filter(item => item.roles.includes(role));
};

export interface MenuGroupItems {
  label: MenuGroup;
  items: MenuItem[];
}

export const getMenuGroups = (role: UserRole): MenuGroupItems[] => {
  const items = getMenuItems(role);
  return MENU_GROUP_ORDER.map((label) => ({
    label,
    items: items.filter((item) => item.group === label),
  })).filter((group) => group.items.length > 0);
};
