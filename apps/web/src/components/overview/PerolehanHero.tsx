'use client';

import React from 'react';
import { averagePerFilledCan, splitRupiah } from './format';
import type { OverviewSummaryView } from './overviewView';

interface PerolehanHeroProps {
  /** Total nominal penjemputan pada periode (server, realtime per fetch). */
  nominal: number;
  /** Jumlah penjemputan yang benar-benar berisi (nominal > 0). */
  filled: number;
  /** Ringkasan server untuk baris indikator periode (opsional agar komponen tetap ringan di tes). */
  summary?: OverviewSummaryView;
  /** Label periode untuk catatan di bawah angka utama. */
  periodLabel?: string;
}

/**
 * Hero perolehan infaq mengikuti panel koleksi mockup dashboard:
 * angka utama di panel hijau rimba, dua angka pendamping, lalu empat
 * indikator periode. Semua angka berasal dari server; tidak ada definisi
 * metrik baru di browser.
 */
export function PerolehanHero({ nominal, filled, summary, periodLabel }: PerolehanHeroProps) {
  const { currency, amount } = splitRupiah(nominal);
  const avgNominal = averagePerFilledCan(nominal, filled);
  const { currency: avgCurrency, amount: avgAmount } = splitRupiah(avgNominal);

  return (
    <section aria-labelledby="perolehan-infaq">
      <div className="mk-collection">
        <div className="mk-collection-main">
          <p className="mk-overline">TOTAL PEROLEHAN INFAK</p>
          <p className="mk-big-number">
            <span>{currency}</span>
            <strong>{amount}</strong>
          </p>
          <p className="mk-collection-note">
            Penjemputan dengan nominal tercatat{periodLabel ? ` · ${periodLabel}` : ''}
          </p>
        </div>

        <div className="mk-collection-extra">
          <div>
            <strong>{Number(filled || 0).toLocaleString('id-ID')}</strong>
            <p className="mk-stat-label">Kaleng isi</p>
          </div>
          <div>
            <strong>
              <span className="align-baseline text-xs font-bold text-[#c1ddc3] md:text-sm">{avgCurrency} </span>
              {avgAmount}
            </strong>
            <p className="mk-stat-label">Rata-rata per kaleng berisi</p>
          </div>
        </div>
      </div>

      <dl className="mk-stats" aria-label="Indikator periode">
        <div>
          <dt>Kaleng ditugaskan</dt>
          <dd>{Number(summary?.taskTotal ?? 0).toLocaleString('id-ID')}</dd>
        </div>
        <div>
          <dt>Penjemputan berhasil</dt>
          <dd>{Number(summary?.successfulCollections ?? filled ?? 0).toLocaleString('id-ID')}</dd>
        </div>
        <div>
          <dt>Kaleng aktif</dt>
          <dd>{Number(summary?.activeCans ?? 0).toLocaleString('id-ID')}</dd>
        </div>
        <div>
          <dt>Perlu tindak lanjut</dt>
          <dd className="mk-gold">{Number(summary?.actionRequired ?? 0).toLocaleString('id-ID')}</dd>
        </div>
      </dl>
    </section>
  );
}

export default PerolehanHero;
