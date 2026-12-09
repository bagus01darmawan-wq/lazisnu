import React from 'react';
import { format, isValid } from 'date-fns';
import { id } from 'date-fns/locale';
import api from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import type { ApiResponse } from '@lazisnu/shared-types';

interface MissingRecord {
  id: string;
  recipientName: string;
  branchName: string;
  collectedAt: string;
  submitSequence: number;
  reason: 'zero_amount' | 'invalid_phone' | 'expired' | 'no_record';
}

const reasonLabels: Record<MissingRecord['reason'], string> = {
  zero_amount: 'Nominal Rp0: pesan memang tidak dibuat',
  invalid_phone: 'Nomor saat pencatatan kosong atau tidak valid',
  expired: 'Batas waktu pesan telah lewat',
  no_record: 'Belum ada catatan; proses otomatis mungkin masih berjalan',
};

export function MissingNotifications({ refreshKey }: { refreshKey: number }) {
  const [page, setPage] = React.useState(1);
  const [result, setResult] = React.useState<{ key: string; records: MissingRecord[]; totalPages: number; error: boolean } | null>(null);
  const key = `${refreshKey}:${page}`;
  const loading = result?.key !== key;
  const records = loading ? [] : result.records;
  const totalPages = loading ? 0 : result.totalPages;
  const error = !loading && result.error;

  React.useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const response = await api.get('/admin/wa/missing', { params: { page, limit: 10 } }) as unknown as ApiResponse<{
          records: MissingRecord[];
          pagination: { totalPages: number };
        }>;
        if (!response.success || !response.data || !Array.isArray(response.data.records)) throw new Error('Daftar belum tersedia');
        if (!current) return;
        setResult({ key, records: response.data.records, totalPages: response.data.pagination?.totalPages ?? 0, error: false });
      } catch {
        if (current) setResult({ key, records: [], totalPages: 0, error: true });
      }
    })();
    return () => { current = false; };
  }, [page, key]);

  return (
    <Card variant="glass" className="p-5 border-white/5">
      <h3 className="font-bold text-[#F4F1EA]">Transaksi tanpa catatan WhatsApp</h3>
      <p className="text-xs text-[#F4F1EA]/60 mt-1">
        Tiga bulan terakhir. Belum ada catatan tidak selalu berarti tugas belum dibuat. Bagian ini hanya memantau.
      </p>
      {loading && <p role="status" className="text-sm text-[#F4F1EA]/60 mt-3">Memuat transaksi…</p>}
      {error && <p role="status" className="text-sm text-amber-200 mt-3">Daftar transaksi belum tersedia.</p>}
      {!loading && !error && records.length === 0 && <p className="text-sm text-[#F4F1EA]/60 mt-3">Tidak ada transaksi tanpa catatan pada halaman ini.</p>}
      {!loading && !error && records.length > 0 && (
        <ul className="space-y-2 mt-3">
          {records.map((record) => {
            const date = new Date(record.collectedAt);
            return (
              <li key={record.id} className="rounded-xl bg-white/5 p-3 text-sm text-[#F4F1EA]">
                <p className="font-bold break-words">{record.recipientName || 'Donatur'} · {record.branchName}</p>
                <p className="text-xs text-[#F4F1EA]/60 mt-1">
                  {isValid(date) ? format(date, 'PPP', { locale: id }) : 'Tanggal tidak tersedia'}
                  {record.submitSequence > 1 ? ' · Koreksi' : ''}
                </p>
                <p className="text-xs text-amber-200 mt-1">{reasonLabels[record.reason] ?? 'Status belum tersedia'}</p>
              </li>
            );
          })}
        </ul>
      )}
      {!loading && !error && totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-3 mt-4">
          <Button size="sm" variant="brandOutline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</Button>
          <span className="text-xs text-[#F4F1EA]/70">Halaman {page} dari {totalPages}</span>
          <Button size="sm" variant="brandOutline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Berikutnya</Button>
        </div>
      )}
    </Card>
  );
}
