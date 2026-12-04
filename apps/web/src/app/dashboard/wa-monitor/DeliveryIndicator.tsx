import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';

export type DeliveryStatus = 'waiting' | 'sending' | 'submitted' | 'server' | 'delivered' | 'read' | 'rejected' | 'unknown' | 'expired' | 'cancelled' | 'blocked';
export interface DeliveryInfo { status: DeliveryStatus; stale: boolean; checkedAt: string | null }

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

export function DeliveryIndicator({ delivery }: { delivery: DeliveryInfo | null }) {
  const display = delivery ? appearance[delivery.status] : undefined;
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge className={cn('border-transparent px-3 py-1', display?.color ?? 'bg-slate-200 text-slate-800')}>
        {display?.label ?? 'Status penerimaan tidak tersedia'}
      </Badge>
      {delivery?.stale && <span className="text-xs text-amber-200">Status terbaru belum tersedia</span>}
    </div>
  );
}
