'use client';

import React from 'react';
import { MapPin, ArrowRight } from 'lucide-react';
import type { OverviewBranchComparisonItemView } from './overviewView';
import { formatAveragePerFilledCan, splitRupiah } from './format';

interface BranchComparisonListProps {
  comparison: OverviewBranchComparisonItemView[];
  /** Perbandingan disembunyikan saat satu ranting difilter. */
  hidden?: boolean;
  onPickBranch: (branchId: string) => void;
}

function branchDisplayName(name: string): string {
  return /ranting/i.test(name) ? name : `Ranting ${name}`;
}

/**
 * Perolehan penjemputan per ranting — daftar baris seperti mockup.
 * Klik tombol = drill-down filter ranting; angka tetap berasal dari API.
 */
export function BranchComparisonList({ comparison, hidden = false, onPickBranch }: BranchComparisonListProps) {
  if (hidden) return null;

  return (
    <section aria-labelledby="perolehan-per-ranting" className="mk-section">
      <div className="mk-section-head">
        <h2 id="perolehan-per-ranting">Perbandingan ranting</h2>
      </div>

      {comparison.length === 0 ? (
        <p className="mk-note">Belum ada ranting pada kecamatan ini.</p>
      ) : (
        <div className="mk-panel mk-branch-panel">
          {comparison.map((row) => {
            const { currency, amount } = splitRupiah(row.collectionNominal);
            const name = branchDisplayName(row.branchName);
            const closed = Number(row.taskClosed || 0);
            const total = Number(row.taskTotal || 0);

            return (
              <div key={row.branchId} className="mk-branch-row">
                <div>
                  <strong>{name}</strong>
                  <small>
                    {Number(row.collectionFilled || 0).toLocaleString('id-ID')} kaleng isi
                    {total > 0 ? ` · ${closed.toLocaleString('id-ID')} dari ${total.toLocaleString('id-ID')} tugas ditutup` : ''}
                    {' · '}rata-rata {formatAveragePerFilledCan(row.collectionNominal, row.collectionFilled)}
                  </small>
                </div>
                <div>
                  <strong>
                    <span className="align-baseline text-xs font-bold">{currency} </span>
                    {amount}
                  </strong>
                  <small>Perolehan infak</small>
                </div>
                <button
                  type="button"
                  onClick={() => onPickBranch(row.branchId)}
                  aria-label={`Lihat rincian ${name}`}
                  className="mk-branch-btn"
                >
                  <MapPin size={14} aria-hidden="true" />
                  Lihat rincian
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default BranchComparisonList;
