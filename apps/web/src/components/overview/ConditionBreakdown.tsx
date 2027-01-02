'use client';

import React from 'react';
import { AlertTriangle, Hexagon, Info } from 'lucide-react';
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts';
import type {
  OverviewCanChangeCompletenessView,
  OverviewCanChangesByTaskPeriodView,
} from './overviewView';

interface ConditionBreakdownProps {
  changes: OverviewCanChangesByTaskPeriodView;
}

interface GroupItem {
  key: string;
  label: string;
  count: number;
  badgeClass: string;
}

const STATUS_ITEMS = [
  { key: 'AKTIF', label: 'Aktif', badgeClass: 'mk-chip mk-chip-ok' },
  { key: 'NON_AKTIF', label: 'Masa jeda', badgeClass: 'mk-chip mk-chip-neutral' },
  { key: 'DIKEMBALIKAN', label: 'Nonaktif', badgeClass: 'mk-chip mk-chip-teal' },
] as const;

const PHYSICAL_ITEMS = [
  { key: 'BAIK', label: 'Baik', badgeClass: 'mk-chip mk-chip-ok' },
  { key: 'RUSAK', label: 'Rusak', badgeClass: 'mk-chip mk-chip-warn' },
  { key: 'HILANG', label: 'Hilang', badgeClass: 'mk-chip mk-chip-fail' },
] as const;

const COMPLETENESS_LABEL: Record<OverviewCanChangeCompletenessView, string> = {
  complete: 'Lengkap',
  partial: 'Parsial',
  unavailable: 'Riwayat tidak tersedia',
  provisional: 'Sementara',
};

function buildItems(
  config: ReadonlyArray<{ key: string; label: string; badgeClass: string }>,
  counts: Record<string, number>,
): GroupItem[] {
  return config.map((item) => ({
    ...item,
    count: Number(counts[item.key] ?? 0),
  }));
}

function formatSnapshotDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
}

function formatPeriodLabel(period: { year: number; month: number }): string {
  return new Date(period.year, period.month - 1, 1).toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });
}

function GroupChart({
  title,
  items,
  headingId,
  completeness,
}: {
  title: string;
  items: GroupItem[];
  headingId: string;
  completeness: OverviewCanChangeCompletenessView;
}) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  const data = items.map((item) => ({ label: item.label, count: item.count }));
  const summary = items.map((item) => `${item.label} ${item.count}`).join(', ');

  return (
    <div>
      <h3 id={headingId} className="mk-eyebrow">
        {title}
      </h3>
      {total === 0 ? (
        <p className="mk-note" style={{ marginTop: 12 }}>
          {completeness === 'complete'
            ? 'Tidak ada kaleng yang berubah pada periode ini'
            : 'Belum ada perubahan teratribusi pada periode ini'}
        </p>
      ) : (
        <>
          <div
            className="h-52"
            role="img"
            aria-label={`${title}: ${summary}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={data} outerRadius="70%">
                <PolarGrid stroke="var(--mk-line)" />
                <PolarAngleAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: 'var(--mk-muted)', fontWeight: 700 }}
                />
                <Tooltip
                  formatter={(value) => [`${value} kaleng`, 'Jumlah']}
                  contentStyle={{
                    backgroundColor: 'var(--mk-surface)',
                    border: '1px solid var(--mk-line)',
                    borderRadius: 12,
                    color: 'var(--mk-ink)',
                    fontSize: 12,
                  }}
                />
                <Radar dataKey="count" stroke="var(--mk-green)" fill="var(--mk-green)" fillOpacity={0.45} isAnimationActive={false} />
              </RadarChart>
            </ResponsiveContainer>
          </div>

          <ul className="flex flex-col gap-2" aria-label={`Rincian ${title.toLowerCase()}`}>
            {items.map((item) => {
              const percent = total > 0 ? Math.round((item.count / total) * 100) : 0;
              return (
                <li key={item.key} className="flex items-center justify-between gap-3">
                  <span className={item.badgeClass}>{item.label}</span>
                  <span className="mk-status-text">
                    {item.count} ({percent}%)
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/**
 * Kartu "Status & Kondisi Kaleng" — rekap kaleng unik yang BERUBAH pada
 * periode tugas terpilih, bukan posisi akhir periode. Status dan kondisi fisik
 * adalah dua kelompok independen; angkanya tidak dijumlahkan.
 */
export function ConditionBreakdown({ changes }: ConditionBreakdownProps) {
  const statusItems = buildItems(STATUS_ITEMS, changes.lifecycle.byCategory);
  const physicalItems = buildItems(PHYSICAL_ITEMS, changes.physicalCondition.byCategory);
  const coverageLabel = formatSnapshotDate(changes.coverageStart);
  const multiPeriod = changes.periods.length > 1;

  return (
    <section aria-labelledby="status-kondisi-kaleng" className="mk-section mk-panel">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2
            id="status-kondisi-kaleng"
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '1rem', fontWeight: 800 }}
          >
            <Hexagon size={16} style={{ color: 'var(--mk-green)' }} aria-hidden="true" />
            Status &amp; Kondisi Kaleng
          </h2>
          <p style={{ marginTop: 4, color: 'var(--mk-muted)', fontSize: '0.75rem' }}>
            Jumlah kaleng yang mengalami perubahan terkait periode tugas terpilih.
            Termasuk perubahan manual yang periode tugasnya ditetapkan eksplisit.
          </p>
        </div>
        <span className={changes.completeness === 'complete' ? 'mk-chip mk-chip-ok' : 'mk-chip mk-chip-warn'}>
          {COMPLETENESS_LABEL[changes.completeness]}
        </span>
      </div>

      {changes.completeness !== 'complete' && (
        <p role="status" className="mk-note mk-alert-warn" style={{ marginTop: 12 }}>
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {changes.completeness === 'unavailable' && (
              <>
                Riwayat perubahan periode ini tidak tersedia
                {coverageLabel ? ` sebelum ${coverageLabel}` : ''}. Angka nol di sini bukan
                berarti tidak ada kaleng yang berubah.
              </>
            )}
            {changes.completeness === 'partial' && (
              changes.unattributedEvents > 0 ? (
                <>
                  Sebagian perubahan belum memiliki atribusi periode tugas
                  {` (${changes.unattributedEvents.toLocaleString('id-ID')} event)`}
                  . Angka dapat bertambah setelah data lengkap; nol belum berarti terverifikasi.
                </>
              ) : (
                <>
                  Sebagian periode tugas berada sebelum atau melintasi awal pencatatan ledger
                  {coverageLabel ? ` (${coverageLabel})` : ''}. Angka periode tersebut belum
                  tentu lengkap.
                </>
              )
            )}
            {changes.completeness === 'provisional' && (
              <>
                Periode berjalan belum tuntas. Perubahan dari tugas yang belum selesai atau
                belum tersinkron dapat menambah angka ini.
              </>
            )}
          </span>
        </p>
      )}

      <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
        <GroupChart
          title="Status Kaleng"
          items={statusItems}
          headingId="status-kaleng-heading"
          completeness={changes.completeness}
        />
        <GroupChart
          title="Kondisi Kaleng"
          items={physicalItems}
          headingId="kondisi-kaleng-heading"
          completeness={changes.completeness}
        />
      </div>

      {multiPeriod && (
        <div className="mk-note" style={{ marginTop: 16, display: 'block' }}>
          <p className="mk-eyebrow">Rincian per periode tugas</p>
          <ul className="mt-2 flex flex-col gap-1.5" aria-label="Rincian kaleng berubah per periode tugas">
            {changes.periods.map((period) => (
              <li key={period.period} className="flex items-center justify-between gap-3 text-[11px]">
                <span style={{ fontWeight: 700, color: 'var(--mk-ink)' }}>
                  {formatPeriodLabel(period)}
                </span>
                <span>
                  Status {period.lifecycle.total} · Kondisi {period.physicalCondition.total}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mk-note" style={{ marginTop: 16 }}>
        <Info size={14} className="mt-0.5 shrink-0" style={{ color: 'var(--mk-green)' }} aria-hidden="true" />
        <span>
          Status dan kondisi fisik adalah dua dimensi terpisah — satu kaleng dapat muncul
          di kedua kelompok, jadi angkanya tidak dijumlahkan. Untuk rentang beberapa bulan,
          angka adalah penjumlahan hasil tiap periode tugas; kaleng yang berubah di dua
          bulan dapat terhitung dua kali. Scope mengikuti pemilik kaleng saat ini, sehingga
          pemindahan kaleng dapat mengubah rekap periode lama.
        </span>
      </p>
    </section>
  );
}

export default ConditionBreakdown;
