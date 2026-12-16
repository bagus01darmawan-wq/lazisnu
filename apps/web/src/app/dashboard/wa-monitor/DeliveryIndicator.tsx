import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';

export type DeliveryStatus = 'waiting' | 'sending' | 'submitted' | 'server' | 'delivered' | 'read' | 'rejected' | 'unknown' | 'expired' | 'cancelled' | 'blocked';
interface DeliveryAttempt {
  started: number;
  result: 'running' | 'submitted' | 'unknown' | 'not_started';
  late?: 'submitted' | 'unknown';
  receipt?: 'server' | 'rejected' | 'delivered' | 'read';
}
export interface DeliveryInfo {
  status: DeliveryStatus;
  stale: boolean;
  checkedAt: string | null;
  terminalStatus?: 'expired' | 'cancelled' | null;
  hadUnknown?: boolean;
  lateSubmitted?: boolean;
  persistenceFailed?: boolean;
  attempts?: DeliveryAttempt[];
}

const appearance: Record<DeliveryStatus, { label: string; color: string }> = {
  waiting: { label: 'Menunggu dikirim', color: 'bg-amber-100 text-amber-900' },
  sending: { label: 'Sedang mengirim', color: 'bg-sky-100 text-sky-900' },
  submitted: { label: 'Permintaan kirim selesai · penerimaan belum terkonfirmasi', color: 'bg-sky-100 text-sky-900' },
  server: { label: 'Diterima server WhatsApp · perangkat penerima belum diketahui', color: 'bg-cyan-100 text-cyan-900' },
  delivered: { label: 'Diterima oleh perangkat penerima', color: 'bg-green-100 text-green-900' },
  read: { label: 'Dibaca', color: 'bg-emerald-200 text-emerald-950' },
  rejected: { label: 'Ditolak server WhatsApp', color: 'bg-red-100 text-red-900' },
  unknown: { label: 'Hasil pengiriman belum diketahui', color: 'bg-amber-100 text-amber-900' },
  expired: { label: 'Kedaluwarsa', color: 'bg-red-100 text-red-900' },
  cancelled: { label: 'Dibatalkan', color: 'bg-slate-200 text-slate-800' },
  blocked: { label: 'Terhenti', color: 'bg-red-100 text-red-900' },
};

export function DeliveryIndicator({ delivery, recipientStopped }: { delivery: DeliveryInfo | null; recipientStopped?: boolean | null }) {
  const display = delivery ? appearance[delivery.status] : undefined;
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge className={cn('border-transparent px-3 py-1', display?.color ?? 'bg-slate-200 text-slate-800')}>
        {display?.label ?? 'Status penerimaan tidak tersedia'}
      </Badge>
      {delivery?.stale && <span className="text-xs text-amber-200">Status terbaru belum tersedia</span>}
      {delivery?.terminalStatus && delivery.status !== delivery.terminalStatus && (
        <span className="text-xs text-amber-200">
          {delivery.terminalStatus === 'expired' ? 'Pesan sempat kedaluwarsa' : 'Pesan sempat dibatalkan'}
        </span>
      )}
      {delivery?.hadUnknown && <span className="text-xs text-amber-200">Pernah tidak pasti; pesan mungkin ganda</span>}
      {delivery?.terminalStatus && delivery.lateSubmitted && (
        <span className="text-xs text-amber-200">Hasil proses kirim diketahui terlambat; bukan bukti pesan sampai</span>
      )}
      {delivery?.persistenceFailed && (
        <span className="text-xs text-amber-200">Status terbaru belum tersimpan; ringkasan mungkin belum sama</span>
      )}
      {!!delivery?.attempts?.length && (
        <details className="max-w-full text-xs text-[#F4F1EA]/80">
          <summary className="cursor-pointer">Riwayat percobaan ({delivery.attempts.length})</summary>
          <p className="mt-1 text-[#F4F1EA]/60">Waktu mulai bukan bukti waktu penerimaan.</p>
          <ol className="list-decimal space-y-1 pl-5 mt-1">
            {delivery.attempts.map((attempt, index) => {
              const time = new Date(attempt.started);
              const started = Number.isFinite(time.getTime()) ? time.toLocaleString('id-ID') : 'Waktu tidak tersedia';
              const label = {
                running: 'sedang diproses',
                submitted: 'proses kirim selesai',
                unknown: 'hasil belum diketahui',
                not_started: 'tidak jadi dimulai',
              }[attempt.result] ?? 'hasil tidak tersedia';
              return (
                <li key={`${attempt.started}-${index}`} className="break-words">
                  {started}: {label}
                  {attempt.late === 'submitted' && '; hasil proses kirim diketahui terlambat'}
                  {attempt.late === 'unknown' && '; hasil terlambat tetap tidak pasti'}
                  {attempt.receipt && `; ${appearance[attempt.receipt].label}`}
                </li>
              );
            })}
          </ol>
        </details>
      )}
      {recipientStopped === true && <span className="text-xs text-amber-200">Penerima menghentikan notifikasi dari ranting ini</span>}
      {recipientStopped === null && <span className="text-xs text-amber-200">Status berhenti penerima belum tersedia</span>}
    </div>
  );
}
