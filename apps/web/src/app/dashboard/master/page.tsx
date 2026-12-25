'use client';

import React, { useState, useEffect } from 'react';
import {
  Database,
  Plus,
  Search,
  Edit,
  ChevronRight,
  ArrowLeft,
  MapPin,
  Trash2,
  Hash,
  Building2,
  Power,
  Loader2,
  Phone,
  Shield,
  User,
  UserCheck,
  Users,
  RotateCcw
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Table } from '@/components/ui/Table';
import { useAuthStore } from '@/store/useAuthStore';
import { Card } from '@/components/ui/Card';
import { ColumnDef } from '@tanstack/react-table';
import api from '@/lib/api';
import { toast } from 'sonner';
import { DropdownFilter } from '@/components/ui/DropdownFilter';
import { GlassSelect } from '@/components/ui/GlassSelect';
import { Modal } from '@/components/ui/Modal';
import { ConfirmToast } from '@/components/ui/ConfirmToast';
import { ApiResponse } from '@lazisnu/shared-types';

interface Branch {
  id: string;
  name: string;
  code: string;
  _count?: {
    dukuhs: number;
    cans: number;
    officers: number;
  };
}

interface Dukuh {
  id: string;
  name: string;
  branchId: string;
}

interface UserAccount {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  isActive: boolean;
  lastLogin: string | null;
  branchId: string | null;
  branchName: string | null;
}

interface ApiError {
  message?: string;
  error?: {
    message?: string;
  };
  response?: {
    data?: {
      error?: {
        message?: string;
      };
    };
  };
}

export default function MasterDataPage() {
  const { user } = useAuthStore();
  const isKec = user?.role === 'ADMIN_KECAMATAN';
  const isAr = user?.role === 'ADMIN_RANTING';
  const [branches, setBranches] = useState<Branch[]>([]);
  const [dukuhs, setDukuhs] = useState<Dukuh[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  
  // Modals state
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [isDukuhModalOpen, setIsDukuhModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Branch | Dukuh | null>(null);
  const [formData, setFormData] = useState({ name: '', code: '' });

  // Backup database — pindahan dari overview (halaman ini khusus ADMIN_KECAMATAN).
  const [backupActive, setBackupActive] = useState(false);
  const [backupLoading, setBackupLoading] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  // Daftar seluruh akun login se-kecamatan (read-only).
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountSearch, setAccountSearch] = useState('');

  // Modal tambah/edit akun (non-petugas saja).
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<UserAccount | null>(null);
  const [accountForm, setAccountForm] = useState({ full_name: '', phone: '', password: '', role: 'ADMIN_RANTING', branch_id: '' });
  const [accountSubmitting, setAccountSubmitting] = useState(false);

  const fetchAccounts = async () => {
    setAccountsLoading(true);
    try {
      const res = await api.get('/admin/user-accounts', { params: { limit: 100 } }) as unknown as ApiResponse<{ items?: UserAccount[] }>;
      if (res.success && res.data) setAccounts(res.data.items || []);
    } catch {
      // tampil sebagai daftar kosong
    } finally {
      setAccountsLoading(false);
    }
  };

  const handleToggleBackup = async () => {
    try {
      setBackupLoading(true);
      setBackupMessage(null);
      const endpoint = backupActive ? '/admin/backup/stop' : '/admin/backup/start';
      const res = await api.post(endpoint) as unknown as ApiResponse<{ active: boolean; message?: string }>;
      if (res.success && res.data) {
        setBackupActive(res.data.active);
        setBackupMessage(res.data.message ?? (res.data.active ? 'Backup diaktifkan' : 'Backup dinonaktifkan'));
      }
    } catch {
      setBackupMessage('Gagal mengubah status backup. Coba lagi.');
    } finally {
      setBackupLoading(false);
      setTimeout(() => setBackupMessage(null), 4000);
    }
  };

  const fetchBranches = async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/branches') as unknown as ApiResponse<Branch[]>;
      if (res.success && res.data) {
        setBranches(res.data);
      }
    } catch {
      toast.error('Gagal mengambil data ranting');
    } finally {
      setLoading(false);
    }
  };

  const fetchDukuhs = async (branchId: string) => {
    try {
      setLoading(true);
      const res = await api.get(`/admin/branches/${branchId}/dukuhs`) as unknown as ApiResponse<Dukuh[]>;
      if (res.success && res.data) {
        setDukuhs(res.data);
      }
    } catch {
      toast.error('Gagal mengambil data dukuh');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const loadBranches = async () => {
      try {
        setLoading(true);
        const res = await api.get('/admin/branches') as unknown as ApiResponse<Branch[]>;
        if (res.success && res.data) {
          setBranches(res.data);
        }
      } catch {
        toast.error('Gagal mengambil data ranting');
      } finally {
        setLoading(false);
      }
    };
    // Wilayah/dukuh dan backup adalah infra khusus AK; AR hanya mengelola akun staf.
    if (isKec) {
      loadBranches();
      // Status backup (infra opsional, gagal senyap).
      api.get('/admin/backup/status')
        .then((res: unknown) => {
          const r = res as ApiResponse<{ active: boolean }>;
          if (r.success && r.data) setBackupActive(r.data.active);
        })
        .catch(() => { /* optional infra, silent fail */ });
    }
    // Seluruh akun login (AK: se-kecamatan; AR: hanya SP/SK rantingnya, dipaksa server).
    api.get('/admin/user-accounts', { params: { limit: 100 } })
      .then((res: unknown) => {
        const r = res as ApiResponse<{ items?: UserAccount[] }>;
        if (r.success && r.data) setAccounts(r.data.items || []);
      })
      .catch(() => { /* tampil sebagai daftar kosong */ })
      .finally(() => setAccountsLoading(false));
  }, [isKec]);

  const openAddAccount = () => {
    setEditingAccount(null);
    setAccountForm({ full_name: '', phone: '', password: '', role: isAr ? 'STAF_KEUANGAN' : 'ADMIN_RANTING', branch_id: '' });
    setIsAccountModalOpen(true);
  };

  const openEditAccount = (row: UserAccount) => {
    setEditingAccount(row);
    setAccountForm({ full_name: row.fullName, phone: row.phone, password: '', role: row.role, branch_id: row.branchId || '' });
    setIsAccountModalOpen(true);
  };

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountForm.full_name.trim() || !accountForm.phone.trim()) {
      toast.error('Nama dan nomor HP wajib diisi');
      return;
    }
    if (!editingAccount && !accountForm.password) {
      toast.error('Password wajib diisi untuk akun baru');
      return;
    }
    if (accountForm.role === 'ADMIN_RANTING' && !accountForm.branch_id) {
      toast.error('Admin ranting wajib punya ranting');
      return;
    }
    setAccountSubmitting(true);
    try {
      if (editingAccount) {
        const payload: Record<string, unknown> = {
          full_name: accountForm.full_name.trim(),
          phone: accountForm.phone.trim(),
          branch_id: accountForm.branch_id || null,
        };
        if (accountForm.password) payload.password = accountForm.password;
        const res = await api.put(`/admin/user-accounts/${editingAccount.id}`, payload) as unknown as ApiResponse<unknown>;
        if (res.success) {
          toast.success('Akun berhasil diperbarui');
          setIsAccountModalOpen(false);
          setEditingAccount(null);
          void fetchAccounts();
        }
      } else {
        const res = await api.post('/admin/user-accounts', {
          full_name: accountForm.full_name.trim(),
          phone: accountForm.phone.trim(),
          password: accountForm.password,
          role: accountForm.role,
          branch_id: accountForm.branch_id || null,
        }) as unknown as ApiResponse<unknown>;
        if (res.success) {
          toast.success('Akun baru berhasil dibuat');
          setIsAccountModalOpen(false);
          void fetchAccounts();
        }
      }
    } catch (error) {
      const err = error as ApiError;
      toast.error(err.error?.message || err.message || 'Gagal menyimpan akun');
    } finally {
      setAccountSubmitting(false);
    }
  };

  const handleToggleAccountActive = async (row: UserAccount) => {
    try {
      const res = await api.put(`/admin/user-accounts/${row.id}`, { is_active: !row.isActive }) as unknown as ApiResponse<unknown>;
      if (res.success) {
        toast.success(row.isActive ? 'Akun dinonaktifkan' : 'Akun diaktifkan kembali');
        void fetchAccounts();
      }
    } catch (error) {
      const err = error as ApiError;
      toast.error(err.error?.message || err.message || 'Gagal mengubah status akun');
    }
  };

  const handleDeleteAccount = (row: UserAccount) => {
    toast.custom((t: string | number) => (
      <ConfirmToast
        id={t}
        title="Hapus Akun?"
        description={`Hapus permanen akun ${row.fullName}? Tidak bisa dibatalkan.`}
        confirmLabel="Ya, Hapus"
        onConfirm={async () => {
          try {
            const res = await api.delete(`/admin/user-accounts/${row.id}`) as unknown as ApiResponse<unknown>;
            if (res.success) {
              toast.success('Akun berhasil dihapus');
              void fetchAccounts();
            }
          } catch (error) {
            const err = error as ApiError;
            toast.error(err.error?.message || err.message || 'Gagal menghapus akun');
          }
        }}
        variant="danger"
      />
    ), { duration: 5000 });
  };

  const handleBranchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingItem) {
        await api.patch(`/admin/branches/${editingItem.id}`, formData);
        toast.success('Ranting berhasil diperbarui');
      } else {
        await api.post('/admin/branches', formData);
        toast.success('Ranting berhasil ditambahkan');
      }
      setIsBranchModalOpen(false);
      setEditingItem(null);
      setFormData({ name: '', code: '' });
      void fetchBranches();
    } catch (error) {
      const err = error as ApiError;
      const msg = err.error?.message || err.message || 'Terjadi kesalahan';
      toast.error(msg);
    }
  };

  const handleDukuhSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranch) return;
    try {
      if (editingItem) {
        await api.patch(`/admin/dukuhs/${editingItem.id}`, { name: formData.name });
        toast.success('Dukuh berhasil diperbarui');
      } else {
        await api.post(`/admin/branches/${selectedBranch.id}/dukuhs`, { name: formData.name });
        toast.success('Dukuh berhasil ditambahkan');
      }
      setIsDukuhModalOpen(false);
      setEditingItem(null);
      setFormData({ name: '', code: '' });
      void fetchDukuhs(selectedBranch.id);
    } catch (error) {
      const err = error as ApiError;
      const msg = err.error?.message || err.message || 'Terjadi kesalahan';
      toast.error(msg);
    }
  };

  const handleDeleteBranch = async (id: string, name: string) => {
    toast.custom((t: string | number) => (
      <ConfirmToast
        id={t}
        title={`Hapus Ranting ${name}?`}
        description="Ranting hanya bisa dihapus jika tidak memiliki dukuh, kaleng, atau petugas terkait."
        confirmLabel="Ya, Hapus"
        onConfirm={() => {
          toast.promise(
            api.delete(`/admin/branches/${id}`).then((res) => {
              void fetchBranches();
              return res;
            }),
            {
              loading: 'Menghapus...',
              success: 'Ranting berhasil dihapus',
              error: (err: ApiError) => err.response?.data?.error?.message || 'Gagal menghapus ranting',
            }
          );
        }}
      />
    ), { duration: 5000 });
  };

  const handleDeleteDukuh = async (id: string, name: string) => {
    toast.custom((t: string | number) => (
      <ConfirmToast
        id={t}
        title={`Hapus Dukuh ${name}?`}
        description="Dukuh hanya bisa dihapus jika tidak memiliki kaleng terkait."
        confirmLabel="Ya, Hapus"
        onConfirm={() => {
          toast.promise(
            api.delete(`/admin/dukuhs/${id}`).then((res) => {
              if (selectedBranch) void fetchDukuhs(selectedBranch.id);
              return res;
            }),
            {
              loading: 'Menghapus...',
              success: 'Dukuh berhasil dihapus',
              error: (err: ApiError) => err.response?.data?.error?.message || 'Gagal menghapus dukuh',
            }
          );
        }}
      />
    ), { duration: 5000 });
  };

  const filteredBranches = branches.filter(b => 
    b.name.toLowerCase().includes(search.toLowerCase()) || 
    b.code.toLowerCase().includes(search.toLowerCase())
  );

  const filteredDukuhs = dukuhs.filter(d => 
    d.name.toLowerCase().includes(search.toLowerCase())
  );

  const activeData = selectedBranch ? filteredDukuhs : filteredBranches;
  const totalItems = activeData.length;
  const totalPages = Math.ceil(totalItems / pageSize);
  const pagedData = activeData.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const branchColumns: ColumnDef<Branch>[] = [
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <Hash size={12} className="text-[#EAD19B]" />
          <span>Kode</span>
        </div>
      ),
      accessorKey: 'code',
      cell: (info) => <span className="text-[12px] font-bold text-[#F4F1EA]/40 tracking-tight">{info.getValue() as string}</span>
    },
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <Building2 size={12} className="text-[#EAD19B]" />
          <span>Nama Ranting</span>
        </div>
      ),
      accessorKey: 'name',
      cell: (info) => <span className="font-bold text-[#F4F1EA]">{info.getValue() as string}</span>
    },
    {
      id: 'kelola_dukuh',
      header: () => (
        <div className="flex items-center gap-1.5">
          <MapPin size={12} className="text-[#EAD19B]" />
          <span>Kelola Dukuh</span>
        </div>
      ),
      cell: (info) => {
        const row = info.row.original;
        return (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-3 rounded-xl hover:bg-white/10 text-[#EAD19B] flex items-center gap-1 group transition-all duration-300"
            onClick={() => {
              setSelectedBranch(row);
              setSearch('');
              setCurrentPage(1);
              void fetchDukuhs(row.id);
            }}
          >
            <span className="text-[11px] font-bold uppercase tracking-tight">Kelola</span>
            <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5" />
          </Button>
        );
      }
    },
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <Edit size={12} className="text-[#EAD19B]" />
          <span>Aksi</span>
        </div>
      ),
      id: 'actions',
      cell: (info) => {
        const row = info.row.original;
        return (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0 rounded-xl border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:text-[#F4F1EA] hover:bg-white/10 transition-all duration-300 group"
              onClick={() => {
                setEditingItem(row);
                setFormData({ name: row.name, code: row.code });
                setIsBranchModalOpen(true);
              }}
            >
              <Edit size={14} className="text-[#EAD19B]" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0 rounded-xl border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:text-[#D97A76] hover:bg-red-500/10 hover:border-red-500/20 transition-all duration-300 group"
              onClick={() => void handleDeleteBranch(row.id, row.name)}
            >
              <Trash2 size={14} className="text-[#F4F1EA]/40 group-hover:text-[#D97A76]" />
            </Button>
          </div>
        );
      }
    }
  ];

  const dukuhColumns: ColumnDef<Dukuh>[] = [
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <MapPin size={12} className="text-[#EAD19B]" />
          <span>Nama Dukuh</span>
        </div>
      ),
      accessorKey: 'name',
      cell: (info) => <span className="text-[12px] font-bold text-[#F4F1EA]/40 tracking-tight">{info.getValue() as string}</span>
    },
    {
      header: 'Aksi',
      id: 'actions',
      cell: (info) => {
        const row = info.row.original;
        return (
          <div className="flex items-center gap-2">
            <Button 
              variant="outline" 
              size="sm" 
              className="h-8 w-8 p-0 rounded-xl border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:text-[#F4F1EA] hover:bg-white/10 transition-all duration-300 group"
              onClick={() => {
                setEditingItem(row);
                setFormData({ name: row.name, code: '' });
                setIsDukuhModalOpen(true);
              }}
            >
              <Edit size={14} className="text-[#EAD19B]" />
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              className="h-8 w-8 p-0 rounded-xl border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:text-[#D97A76] hover:bg-red-500/10 hover:border-red-500/20 transition-all duration-300 group"
              onClick={() => void handleDeleteDukuh(row.id, row.name)}
            >
              <Trash2 size={14} className="text-[#F4F1EA]/40 group-hover:text-[#D97A76]" />
            </Button>
          </div>
        );
      }
    }
  ];

  const roleLabel = (role: string) => {
    const labels: Record<string, string> = {
      ADMIN_KECAMATAN: 'Admin Kecamatan',
      ADMIN_RANTING: 'Admin Ranting',
      STAF_KEUANGAN: 'Staf Keuangan',
      STAF_PENGUMPULAN: 'Staf Pengumpulan',
      PETUGAS: 'Petugas Penjemputan',
    };
    return labels[role] ?? role;
  };

  const accountColumns: ColumnDef<UserAccount>[] = [
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <User size={12} className="text-[#EAD19B]" />
          <span>Nama / Login</span>
        </div>
      ),
      accessorKey: 'fullName',
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-bold text-[#F4F1EA]">{row.original.fullName}</span>
          <span className="text-[10px] text-[#F4F1EA]/40 font-bold tracking-tight mt-0.5">{row.original.email}</span>
        </div>
      ),
    },
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <Phone size={12} className="text-[#EAD19B]" />
          <span>Kontak</span>
        </div>
      ),
      accessorKey: 'phone',
      cell: ({ row }) => (
        <span className="text-[12px] font-bold text-[#F4F1EA]/40 tracking-tight">{row.original.phone}</span>
      ),
    },
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <Shield size={12} className="text-[#EAD19B]" />
          <span>Peran</span>
        </div>
      ),
      accessorKey: 'role',
      cell: ({ row }) => (
        <span className="text-[10px] font-bold uppercase tracking-widest text-[#EAD19B]/80">{roleLabel(row.original.role)}</span>
      ),
    },
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <MapPin size={12} className="text-[#EAD19B]" />
          <span>Ranting</span>
        </div>
      ),
      accessorKey: 'branchName',
      cell: ({ row }) => (
        <span className="text-[10px] font-bold uppercase tracking-widest text-[#EAD19B]/60">
          {row.original.branchName?.replace(/ranting/gi, '').trim() || '—'}
        </span>
      ),
    },
    {
      header: () => (
        <div className="flex items-center gap-1.5">
          <UserCheck size={12} className="text-[#EAD19B]" />
          <span>Status</span>
        </div>
      ),
      accessorKey: 'isActive',
      cell: ({ row }) => (
        row.original.isActive ? (
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#1F8243]">AKTIF</span>
        ) : (
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#F4F1EA]/40">NON-AKTIF</span>
        )
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => {
        // Akun petugas dikelola di halaman Users — tanpa aksi di sini.
        if (row.original.role === 'PETUGAS') {
          return <span className="text-[10px] font-bold uppercase tracking-widest text-[#F4F1EA]/30">Users</span>;
        }
        const isNonActiveRow = !row.original.isActive;
        return (
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0 rounded-xl border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:text-[#F4F1EA] hover:bg-white/10 transition-all duration-300 group"
              onClick={() => openEditAccount(row.original)}
              title="Edit Akun"
            >
              <Edit size={14} className="text-[#EAD19B]" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0 rounded-xl border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:text-[#F4F1EA] hover:bg-white/10 transition-all duration-300 group"
              onClick={() => void handleToggleAccountActive(row.original)}
              title={isNonActiveRow ? 'Aktifkan Kembali' : 'Nonaktifkan'}
            >
              <RotateCcw size={14} className="text-[#EAD19B]" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0 rounded-xl border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:text-[#D97A76] hover:bg-red-500/10 hover:border-red-500/20 transition-all duration-300 group"
              onClick={() => handleDeleteAccount(row.original)}
              title="Hapus Permanen"
            >
              <Trash2 size={14} className="text-[#F4F1EA]/40 group-hover:text-[#D97A76]" />
            </Button>
          </div>
        );
      },
    },
  ];

  const filteredAccounts = React.useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) =>
      [a.fullName, a.email, a.phone, roleLabel(a.role), a.branchName ?? '']
        .join(' ').toLowerCase().includes(q),
    );
  }, [accounts, accountSearch]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {isKec && (<>
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {selectedBranch ? (
            <button 
              onClick={() => {
                setSelectedBranch(null);
                setSearch('');
                setCurrentPage(1);
              }}
              className="h-10 w-10 flex items-center justify-center rounded-2xl bg-white/10 backdrop-blur-md border border-white/20 text-[#F4F1EA] hover:bg-white/20 transition-all shadow-lg active:scale-95"
            >
              <ArrowLeft size={20} />
            </button>
          ) : (
            <Database className="text-[#EAD19B]" size={28} />
          )}
          <div>
            <h1 className="text-2xl font-bold text-[#F4F1EA] tracking-tight">
              {selectedBranch ? `Dukuh: ${selectedBranch.name}` : 'Data Master'}
            </h1>
            <p className="text-[#F4F1EA]/60 text-sm font-medium">
              {selectedBranch 
                ? `Manajemen daftar dukuh di wilayah ${selectedBranch.name}`
                : 'Kelola informasi wilayah Ranting dan Dukuh.'}
            </p>
          </div>
        </div>
        
        {/* Primary Action Button */}
        <Button 
          onClick={() => {
            setEditingItem(null);
            setFormData({ name: '', code: '' });
            if (selectedBranch) setIsDukuhModalOpen(true);
            else setIsBranchModalOpen(true);
          }}
          className="h-[35px] px-4 rounded-xl text-[11px] font-bold bg-[#EAD19B] text-[#2C473E] shadow-lg shadow-[#EAD19B]/20 hover:bg-[#EAD19B]/90 transition-all active:scale-95 flex items-center gap-2"
        >
          <Plus size={14} strokeWidth={3} />
          {selectedBranch ? 'Tambah Dukuh' : 'Tambah Ranting'}
        </Button>
      </div>

      {/* Transparent Toolbar */}
      <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between bg-transparent p-4 border-none shadow-none">
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <div className="relative w-full md:w-80 group">
            <div className="flex h-[35px] items-center bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-1 transition-all duration-500 group-focus-within:ring-2 group-focus-within:ring-[#F4F1EA]/20 group-focus-within:border-[#F4F1EA]/30 shadow-lg shadow-black/5">
              <div className="pl-2 pr-1 transition-transform group-focus-within:scale-110">
                <Search size={14} strokeWidth={3} className="text-[#DE6F4A]" />
              </div>
              <input
                type="text"
                placeholder="Cari..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-transparent w-full px-4 py-1 text-sm font-bold text-white placeholder-[#F4F1EA]/60 focus:outline-none"
              />
            </div>
          </div>

          <DropdownFilter 
            options={[
              { label: '10', value: '10' },
              { label: '20', value: '20' },
              { label: '50', value: '50' }
            ]}
            value={pageSize.toString()}
            onChange={(val) => {
              setPageSize(Number(val));
              setCurrentPage(1);
            }}
            className="min-w-[80px]! h-[36px]"
            popoverWidth="w-full"
            showSearch={false}
          />
        </div>
      </div>

      {/* Content wrapped in Glass Card */}
      <Card variant="glass" className="p-0 border-white/5 shadow-2xl overflow-hidden min-h-[400px]">
        <div className="overflow-x-auto w-full custom-scrollbar">
          {selectedBranch ? (
            <Table 
              columns={dukuhColumns} 
              data={pagedData as Dukuh[]} 
              loading={loading}
              variant="glass"
            />
          ) : (
            <Table 
              columns={branchColumns} 
              data={pagedData as Branch[]} 
              loading={loading}
              variant="glass"
            />
          )}
        </div>
        
        {/* Smart Pagination Control - Standardized */}
        {!loading && totalItems > 0 && (
          <div className="px-6 py-5 bg-white/5 border-t border-white/5 flex flex-col md:flex-row items-center justify-between gap-4">
            {/* Left: Summary Info Badge */}
            <div className="flex items-center gap-2 bg-white/5 p-1 rounded-2xl border border-white/10 shadow-sm px-4 h-10">
              <span className="text-[10px] font-bold text-[#F4F1EA]/40 uppercase tracking-tight">Menampilkan</span>
              <div className="min-w-[24px] h-6 px-1.5 flex items-center justify-center bg-[#EAD19B]/10 rounded-lg">
                <span className="text-xs font-black text-[#EAD19B]">{pagedData.length}</span>
              </div>
              <span className="text-[10px] font-bold text-[#F4F1EA]/40 uppercase tracking-tight">dari</span>
              <div className="min-w-[32px] h-6 px-1.5 flex items-center justify-center bg-[#F4F1EA]/5 rounded-lg border border-white/10">
                <span className="text-xs font-black text-[#F4F1EA]">{totalItems}</span>
              </div>
              <span className="text-[10px] font-bold text-[#F4F1EA]/40 uppercase tracking-tight ml-1">{selectedBranch ? 'Dukuh' : 'Ranting'}</span>
            </div>

            {/* Right: Smart Control Pill */}
            <div className="flex items-center gap-1 bg-white/5 p-1 rounded-2xl border border-white/10 shadow-sm transition-all hover:shadow-md">
              {/* Page Info Badge */}
              <div className="px-4 flex items-center gap-1.5 min-w-[140px] justify-center">
                <span className="text-[10px] font-bold text-[#F4F1EA]/40 uppercase tracking-tight">Halaman</span>
                <div className="w-6 h-6 flex items-center justify-center bg-[#EAD19B]/10 rounded-lg">
                  <span className="text-xs font-black text-[#EAD19B]">{currentPage}</span>
                </div>
                <span className="text-[10px] font-bold text-[#F4F1EA]/40 uppercase tracking-tight">dari</span>
                <div className="min-w-[24px] h-6 px-1.5 flex items-center justify-center bg-[#F4F1EA]/5 rounded-lg border border-white/10">
                  <span className="text-xs font-black text-[#F4F1EA]">{totalPages || 1}</span>
                </div>
              </div>

              {/* Navigation Arrows */}
              <div className="flex items-center gap-1 pl-2 border-l border-white/5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => prev - 1)}
                  className="w-10 h-10 p-0 rounded-xl hover:bg-white/10 text-[#F4F1EA] transition-colors disabled:opacity-10"
                >
                  <div className="w-full h-full flex items-center justify-center">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
                  </div>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage(prev => prev + 1)}
                  className="w-10 h-10 p-0 rounded-xl hover:bg-white/10 text-[#F4F1EA] transition-colors disabled:opacity-10"
                >
                  <div className="w-full h-full flex items-center justify-center">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
                  </div>
                </Button>
              </div>
            </div>
          </div>
        )}
        
        {!loading && totalItems === 0 && (
          <div className="py-20 flex flex-col items-center justify-center text-[#F4F1EA]/20">
            <MapPin size={48} className="mb-4 opacity-20" />
            <p className="text-sm font-medium tracking-tight">Tidak ada data ditemukan</p>
          </div>
        )}
      </Card>

      {/* Backup Database — pindahan dari overview */}
      <Card variant="glass" className="border-white/5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className={`p-3 rounded-xl ${backupActive ? 'bg-[#1F8243]/10 text-[#1F8243]' : 'bg-[#F4F1EA]/5 text-[#F4F1EA]/40'}`}>
              <Power size={20} aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F4F1EA]">Backup Database</p>
              <p className="text-xs text-[#F4F1EA]/50 mt-0.5">
                {backupActive ? 'Backup otomatis berjalan tiap hari jam 02:00' : 'Backup otomatis sedang dinonaktifkan'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleBackup}
            disabled={backupLoading}
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-bold transition-[opacity,transform] duration-200 active:scale-[.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EAD19B] disabled:opacity-60 ${
              backupActive
                ? 'border border-[#D97A76]/30 bg-[#D97A76]/10 text-[#D97A76]'
                : 'bg-[#1F8243] text-white'
            }`}
          >
            {backupLoading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Power size={16} aria-hidden="true" />}
            {backupActive ? 'Nonaktifkan' : 'Aktifkan'}
          </button>
        </div>
        {backupMessage && (
          <p className={`mt-2 px-1 text-xs ${backupMessage.includes('Gagal') ? 'text-[#D97A76]' : 'text-[#1F8243]'}`}>
            {backupMessage}
          </p>
        )}
      </Card>
        </>)}

      {/* Seluruh Akun — kelola akun non-petugas; AK se-kecamatan, AR hanya staf rantingnya */}
      <Card variant="glass" className="p-0 border-white/5 shadow-2xl overflow-hidden w-full max-w-full">
        <div className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between bg-transparent p-4 md:p-5 border-none shadow-none">
          <div className="flex items-center gap-3 px-1">
            <Users className="text-[#EAD19B]" size={22} />
            <div>
              <h2 className="text-base font-bold text-[#F4F1EA] tracking-tight">Seluruh Akun</h2>
              <p className="text-[#F4F1EA]/60 text-xs font-medium">
                {filteredAccounts.length} {isAr ? 'akun staf ranting' : 'akun login se-kecamatan'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
            <button
              onClick={openAddAccount}
              className="h-[35px] px-4 rounded-xl text-[11px] font-bold bg-[#EAD19B] text-[#2C473E] shadow-lg shadow-[#EAD19B]/20 hover:bg-[#EAD19B]/90 transition-all active:scale-95 flex items-center gap-2"
            >
              <Plus size={14} strokeWidth={3} />
              Tambah Akun
            </button>
            <div className="relative w-full lg:w-80 group">
            <div className="flex h-[35px] items-center bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-1 transition-all duration-500 group-focus-within:ring-2 group-focus-within:ring-[#F4F1EA]/20 group-focus-within:border-[#F4F1EA]/30 shadow-lg shadow-black/5">
              <div className="pl-2 pr-1 transition-transform group-focus-within:scale-110">
                <Search size={14} strokeWidth={3} className="text-[#DE6F4A]" />
              </div>
              <input
                type="text"
                placeholder="Cari akun..."
                className="bg-transparent w-full px-4 py-1 text-sm font-bold text-white placeholder-[#F4F1EA]/60 focus:outline-none"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
              />
            </div>
          </div>
        </div>
        </div>
        <div className="overflow-x-auto w-full custom-scrollbar">
          <div className="min-w-[800px] w-full">
            <Table columns={accountColumns} data={filteredAccounts} loading={accountsLoading} variant="glass" />
          </div>
        </div>
      </Card>

      {/* Branch Modal */}
      <Modal
        isOpen={isBranchModalOpen}
        onClose={() => setIsBranchModalOpen(false)}
        title={editingItem ? 'Edit Ranting' : 'Tambah Ranting Baru'}
        variant="glass"
      >
        <form onSubmit={handleBranchSubmit} className="space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#F4F1EA]/60 uppercase tracking-wider ml-1">Kode Ranting</label>
            <input
              type="text"
              value={formData.code}
              onChange={(e) => setFormData({...formData, code: e.target.value})}
              className="w-full px-4 py-3 bg-white/3 border border-white/10 rounded-xl focus:ring-4 focus:ring-[#EAD19B]/20 focus:border-[#EAD19B]/50 outline-none transition-all font-medium text-[#F4F1EA] placeholder:text-[#F4F1EA]/30"
              placeholder="Misal: RTG01"
              required
            />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#F4F1EA]/60 uppercase tracking-wider ml-1">Nama Ranting</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({...formData, name: e.target.value})}
              className="w-full px-4 py-3 bg-white/3 border border-white/10 rounded-xl focus:ring-4 focus:ring-[#EAD19B]/20 focus:border-[#EAD19B]/50 outline-none transition-all font-medium text-[#F4F1EA] placeholder:text-[#F4F1EA]/30"
              placeholder="Nama Desa/Kelurahan"
              required
            />
          </div>

          <div className="flex gap-3 pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsBranchModalOpen(false)}
              className="flex-1 border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:bg-white/10 hover:text-[#F4F1EA]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              className="flex-1 bg-[#EAD19B] hover:bg-[#EAD19B]/90 text-[#2C473E] font-bold rounded-xl h-11 shadow-lg shadow-[#EAD19B]/20"
            >
              Simpan
            </Button>
          </div>
        </form>
      </Modal>

      {/* Dukuh Modal */}
      <Modal
        isOpen={isDukuhModalOpen}
        onClose={() => setIsDukuhModalOpen(false)}
        title={editingItem ? 'Edit Dukuh' : 'Tambah Dukuh Baru'}
        variant="glass"
      >
        <div className="mb-4">
           <p className="text-sm text-[#F4F1EA]/60 mt-1">Ranting: <span className="font-bold text-[#EAD19B]">{selectedBranch?.name}</span></p>
        </div>

        <form onSubmit={handleDukuhSubmit} className="space-y-5">
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#F4F1EA]/60 uppercase tracking-wider ml-1">Nama Dukuh/Dusun</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({...formData, name: e.target.value})}
              className="w-full px-4 py-3 bg-white/3 border border-white/10 rounded-xl focus:ring-4 focus:ring-[#EAD19B]/20 focus:border-[#EAD19B]/50 outline-none transition-all font-medium text-[#F4F1EA] placeholder:text-[#F4F1EA]/30"
              placeholder="Misal: Dusun Krajan"
              required
            />
          </div>

          <div className="flex gap-3 pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsDukuhModalOpen(false)}
              className="flex-1 border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:bg-white/10 hover:text-[#F4F1EA]"
            >
              Batal
            </Button>
            <Button
              type="submit"
              className="flex-1 bg-[#EAD19B] hover:bg-[#EAD19B]/90 text-[#2C473E] font-bold rounded-xl h-11 shadow-lg shadow-[#EAD19B]/20"
            >
              Simpan
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Tambah/Edit Akun (non-petugas) */}
      <Modal
        isOpen={isAccountModalOpen}
        onClose={() => {
          setIsAccountModalOpen(false);
          setEditingAccount(null);
        }}
        title={editingAccount ? 'Edit Akun' : 'Tambah Akun Baru'}
        variant="glass"
      >
        <form onSubmit={handleAccountSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-[#F4F1EA]/60">Nama Lengkap</label>
            <input
              value={accountForm.full_name}
              onChange={(e) => setAccountForm({ ...accountForm, full_name: e.target.value })}
              placeholder="Nama pemegang akun"
              className="w-full h-11 px-3 bg-white/3 border border-white/10 rounded-xl text-sm text-[#F4F1EA] font-medium focus:ring-2 focus:ring-[#EAD19B]/30 outline-none transition-all placeholder:text-[#F4F1EA]/30"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-[#F4F1EA]/60">Nomor HP (login)</label>
            <input
              value={accountForm.phone}
              onChange={(e) => setAccountForm({ ...accountForm, phone: e.target.value })}
              placeholder="Contoh: 628123456789"
              className="w-full h-11 px-3 bg-white/3 border border-white/10 rounded-xl text-sm text-[#F4F1EA] font-medium focus:ring-2 focus:ring-[#EAD19B]/30 outline-none transition-all placeholder:text-[#F4F1EA]/30"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-[#F4F1EA]/60">
              Password {editingAccount && '(kosongkan bila tidak diganti)'}
            </label>
            <input
              type="password"
              value={accountForm.password}
              onChange={(e) => setAccountForm({ ...accountForm, password: e.target.value })}
              placeholder={editingAccount ? 'Password baru (opsional)' : 'Minimal 6 karakter'}
              className="w-full h-11 px-3 bg-white/3 border border-white/10 rounded-xl text-sm text-[#F4F1EA] font-medium focus:ring-2 focus:ring-[#EAD19B]/30 outline-none transition-all placeholder:text-[#F4F1EA]/30"
            />
          </div>

          {!editingAccount && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#F4F1EA]/60">Peran</label>
              <GlassSelect
                value={accountForm.role}
                onChange={(val) => setAccountForm({ ...accountForm, role: val })}
                placeholder="-- Pilih Peran --"
                options={[
                  ...(isKec
                    ? [
                        { label: 'Admin Ranting', value: 'ADMIN_RANTING' },
                        { label: 'Admin Kecamatan', value: 'ADMIN_KECAMATAN' },
                      ]
                    : []),
                  { label: 'Staf Keuangan', value: 'STAF_KEUANGAN' },
                  { label: 'Staf Pengumpulan', value: 'STAF_PENGUMPULAN' },
                ]}
              />
            </div>
          )}

          {isKec && accountForm.role !== 'ADMIN_KECAMATAN' && (
            <div className="space-y-1.5">
              <label className="text-sm font-semibold text-[#F4F1EA]/60">
                Ranting {accountForm.role === 'ADMIN_RANTING' ? '(wajib)' : '(opsional)'}
              </label>
              <GlassSelect
                value={accountForm.branch_id}
                onChange={(val) => setAccountForm({ ...accountForm, branch_id: val })}
                placeholder="-- Pilih Ranting --"
                options={branches.map((b: Branch) => ({ label: b.name, value: b.id }))}
                searchable
              />
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <Button
              type="button"
              variant="secondary"
              className="flex-1 rounded-xl h-12 font-bold border-white/10 bg-white/5 text-[#F4F1EA]/60 hover:bg-white/10 hover:text-[#F4F1EA]"
              onClick={() => {
                setIsAccountModalOpen(false);
                setEditingAccount(null);
              }}
            >
              Batal
            </Button>
            <Button
              type="submit"
              isLoading={accountSubmitting}
              className="flex-1 bg-[#EAD19B] hover:bg-[#EAD19B]/90 text-[#2C473E] rounded-xl h-12 font-bold shadow-lg shadow-[#EAD19B]/20"
            >
              {editingAccount ? 'Simpan Perubahan' : 'Buat Akun'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
