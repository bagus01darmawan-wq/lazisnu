import { rupiah } from './domain.ts';
import type { CanDetails, Task } from './domain.ts';
import { formatPeriod } from './period-controls.tsx';

const dateLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });

function formatAddress(task: Task, details?: CanDetails | null) {
  const parts = [details?.owner_address ?? task.owner_address, task.dukuh_name];
  const rt = details?.rt ?? task.rt;
  const rw = details?.rw ?? task.rw;
  if (rt || rw) parts.push([rt && `RT ${rt}`, rw && `RW ${rw}`].filter(Boolean).join(' / '));
  const clean = parts.map(part => (part || '').trim()).filter(Boolean);
  return clean.length ? clean.join(' · ') : 'Belum tersedia';
}

function formatDate(value?: string | null) {
  if (!value) return '';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? dateLabel.format(parsed) : '';
}

function InfoRow({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="kaleng-info-row">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={icon} />
      </svg>
      <span className="kaleng-info-label">{label}</span>
      <strong className="kaleng-info-value">{value}</strong>
    </div>
  );
}

export function KalengInfoCard({ task, details, showPeriod = false }: {
  task: Task;
  details?: CanDetails | null;
  showPeriod?: boolean;
}) {
  const phone = (details?.owner_whatsapp ?? task.owner_whatsapp ?? '').trim() || 'Belum tersedia';
  const period = task.period ? (formatPeriod(task.period) || task.period) : 'Belum tersedia';
  const lastCollection = details?.last_collection ?? task.last_collection;
  const lastVisit = !lastCollection && task.last_visit ? formatDate(task.last_visit) : '';
  return (
    <section className="kaleng-info-card" aria-label="Informasi kaleng">
      <InfoRow icon="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z" label="Kode QR" value={task.qr_code} />
      <InfoRow icon="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-7 2-7 4v1h14v-1c0-2-3-4-7-4z" label="Nama Pemilik" value={task.owner_name} />
      <InfoRow icon="M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z" label="Nomor HP" value={phone} />
      <InfoRow icon="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" label="Alamat" value={formatAddress(task, details)} />
      {showPeriod && (
        <InfoRow icon="M8 3v4m8-4v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" label="Periode" value={period} />
      )}
      {lastCollection ? (
        <InfoRow icon="M3 12a9 9 0 1 1 2.6 6.4M3 8v4h4" label="Penjemputan terakhir"
          value={`${rupiah.format(lastCollection.nominal)} · ${formatDate(lastCollection.date) || 'Waktu tidak tersedia'}`} />
      ) : lastVisit ? (
        <InfoRow icon="M3 12a9 9 0 1 1 2.6 6.4M3 8v4h4" label="Kunjungan terakhir" value={lastVisit} />
      ) : null}
    </section>
  );
}
