'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import type { OverviewProductivityTotalsView } from './overviewView';

interface ProductivitySectionProps {
  productivity: OverviewProductivityTotalsView;
  /** Basis kaleng aktif (snapshot) + aktif kembali periode ini. */
  activeCans: number;
  reactivated: number;
  months: number[];
  year: number;
  /** Scope ranting saat drill-down (dibawa ke halaman per-PPK). */
  branchId?: string;
  scopeLabel: string;
  /** Persentase tugas ditutup dari helper tampilan server (opsional). */
  completionRate?: number;
}

const SLICE_FILL = {
  filled: '#287052',
  empty: '#c8a35f',
  dikembalikan: '#8e6cc4',
  uncollected: '#ab694b',
  active: '#718f88',
};

/**
 * Ringkasan hasil penugasan (produktivitas PPK) — agregat satu kecamatan.
 * Semua angka berasal dari server; komponen hanya menampilkan proporsi
 * tampilan dan tautan ke halaman rincian per petugas.
 */
export function ProductivitySection({
  productivity,
  activeCans,
  reactivated,
  months,
  year,
  branchId,
  scopeLabel,
  completionRate,
}: ProductivitySectionProps) {
  const router = useRouter();
  const { taskTotal: total, filled, empty, dikembalikan, uncollected, active } = productivity;
  const returned = dikembalikan ?? 0;
  const hasData = total > 0 || filled > 0 || empty > 0 || returned > 0 || uncollected > 0;

  const data = [
    { name: 'Terisi', value: filled, fill: SLICE_FILL.filled },
    { name: 'Kosong', value: empty, fill: SLICE_FILL.empty },
    { name: 'Dikembalikan', value: returned, fill: SLICE_FILL.dikembalikan },
    { name: 'Tak dijemput', value: uncollected, fill: SLICE_FILL.uncollected },
    { name: 'Berjalan', value: active, fill: SLICE_FILL.active },
  ];

  const openDetail = () => {
    const params = new URLSearchParams({ year: String(year) });
    if (months.length > 0) params.set('months', months.join(','));
    if (branchId) params.set('branch_id', branchId);
    router.push(`/dashboard/produktivitas?${params.toString()}`);
  };

  return (
    <section aria-labelledby="produktivitas-ppk" className="mk-panel">
      <div className="mk-panel-head">
        <div>
          <h3 id="produktivitas-ppk">Hasil penugasan</h3>
          <p>
            {scopeLabel} • {total.toLocaleString('id-ID')} kaleng ditugaskan
          </p>
        </div>
      </div>

      {hasData ? (
        <>
          {typeof completionRate === 'number' && (
            <p className="mk-task-number">
              <strong>{completionRate}%</strong>
              <span>tugas ditutup</span>
            </p>
          )}

          <div className="mk-stack" aria-hidden="true">
            {data.map((entry) => {
              const part = total > 0 ? Math.max(0, Math.min(100, (entry.value / total) * 100)) : 0;
              if (part === 0) return null;
              return (
                <span
                  key={entry.name}
                  style={{ '--tone': entry.fill, '--part': `${part}%` } as React.CSSProperties}
                />
              );
            })}
          </div>

          <dl className="mk-outcomes">
            {data.map((entry) => (
              <div key={entry.name}>
                <dt>
                  <i style={{ '--tone': entry.fill } as React.CSSProperties} aria-hidden="true" />
                  {entry.name}
                </dt>
                <dd>{entry.value.toLocaleString('id-ID')}</dd>
              </div>
            ))}
            <div>
              <dt>Basis kaleng aktif</dt>
              <dd>{Number(activeCans || 0).toLocaleString('id-ID')}</dd>
            </div>
            <div>
              <dt>Aktif kembali</dt>
              <dd style={{ color: 'var(--mk-green)' }}>{Number(reactivated || 0).toLocaleString('id-ID')}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="mk-note" style={{ marginTop: 12 }}>
          Belum ada penugasan pada periode ini
        </p>
      )}

      <button type="button" onClick={openDetail} className="mk-link" aria-label="Lihat rincian per petugas">
        Lihat produktivitas per petugas
        <ArrowRight size={15} aria-hidden="true" />
      </button>
    </section>
  );
}

export default ProductivitySection;
