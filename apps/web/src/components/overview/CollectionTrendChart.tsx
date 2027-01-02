'use client';

import React from 'react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { OverviewMonthlyTrendItemView } from './overviewView';
import {
  averagePerFilledCan,
  filledCollectionCount,
  formatMonthKey,
  formatRupiah,
  trendTotals,
} from './format';

interface CollectionTrendChartProps {
  trend: OverviewMonthlyTrendItemView[];
  year: number;
}

type TrendMode = 'kunjungan' | 'rata-rata';

/** Rata-rata nominal per kaleng berisi bulan itu (Rp, dibulatkan). */
function monthlyAverage(item: OverviewMonthlyTrendItemView): number {
  const filled = filledCollectionCount(item.collected, item.empty);
  return averagePerFilledCan(item.nominal, filled);
}

/**
 * Tren 12 bulan (Januari–Desember tahun terpilih): hasil kunjungan /
 * rata-rata perolehan, bisa digeser via segmented control.
 * Aksesibilitas: seri dibedakan bukan hanya warna (label Legend + teks
 * ringkasan + tabel fallback yang bisa dibaca keyboard/screen reader).
 */
export function CollectionTrendChart({ trend, year }: CollectionTrendChartProps) {
  const [mode, setMode] = React.useState<TrendMode>('kunjungan');
  const trendData = trend.map((item) => ({
    ...item,
    filled: filledCollectionCount(item.collected, item.empty),
  }));
  const totals = trendTotals(trend);
  const avgData = trendData.map((item) => ({ ...item, average: monthlyAverage(item) }));

  return (
    <section aria-labelledby="tren-operasional" className="mk-panel">
      <div>
        <div className="mk-panel-head">
          <div>
            <h2 id="tren-operasional">Tren bulanan</h2>
            <p>Januari–Desember {year}</p>
            {mode === 'kunjungan' ? (
              <p>
                {trendTotalsLabel(totals.filled, totals.empty, totals.uncollected)} •{' '}
                {formatRupiah(totals.nominal)} total
              </p>
            ) : (
              <p>Rata-rata nominal per kaleng berisi tiap bulan (nominal ÷ kaleng berisi)</p>
            )}
          </div>
          <div className="mk-tabs" role="tablist" aria-label="Jenis tren">
            {(
              [
                { key: 'kunjungan', label: 'Hasil Kunjungan' },
                { key: 'rata-rata', label: 'Rata-rata' },
              ] as Array<{ key: TrendMode; label: string }>
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={mode === tab.key}
                onClick={() => setMode(tab.key)}
                className="mk-tab"
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {mode === 'kunjungan' ? (
          <>
            <div className="mk-chart-wrap" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--mk-line)" />
                  <XAxis
                    dataKey="month"
                    tickFormatter={formatMonthKey}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: 'var(--mk-muted)', fontWeight: 600 }}
                    angle={-45}
                    textAnchor="end"
                    height={52}
                    interval={0}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: 'var(--mk-muted)' }}
                    allowDecimals={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'color-mix(in srgb, var(--mk-ink) 6%, transparent)' }}
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid var(--mk-line)',
                      backgroundColor: 'var(--mk-surface)',
                      fontSize: 12,
                      color: 'var(--mk-ink)',
                    }}
                    labelFormatter={(label) => formatMonthKey(String(label))}
                    formatter={(value, name) => [String(value ?? 0), SERIES_LABEL[String(name)] ?? String(name)]}
                  />
                  <Legend formatter={(value: unknown) => SERIES_LABEL[String(value)] ?? String(value)} />
                  <Bar dataKey="filled" stackId="a" fill="#26684e" isAnimationActive={false} />
                  <Bar dataKey="empty" stackId="a" fill="#b08542" isAnimationActive={false} />
                  <Bar dataKey="uncollected" fill="#b7674a" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Fallback data tabel — bisa dibaca tanpa chart (screen reader & prefers-reduced-motion). */}
            <table className="mk-data-table">
              <caption className="sr-only">Data tren penjemputan Januari sampai Desember</caption>
              <thead>
                <tr>
                  <th scope="col">Bulan</th>
                  <th scope="col">Kaleng isi</th>
                  <th scope="col">Kosong</th>
                  <th scope="col">Tidak terjemput</th>
                  <th scope="col">Nominal</th>
                </tr>
              </thead>
              <tbody>
                {trendData.map((item) => (
                  <tr key={item.month}>
                    <th scope="row">{formatMonthKey(item.month)}</th>
                    <td>{item.filled}</td>
                    <td>{item.empty}</td>
                    <td>{item.uncollected}</td>
                    <td>{formatRupiah(item.nominal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <>
            <div className="mk-chart-wrap" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={avgData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--mk-line)" />
                  <XAxis
                    dataKey="month"
                    tickFormatter={formatMonthKey}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: 'var(--mk-muted)', fontWeight: 600 }}
                    angle={-45}
                    textAnchor="end"
                    height={52}
                    interval={0}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: 'var(--mk-muted)' }}
                    tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}rb` : String(v))}
                  />
                  <Tooltip
                    cursor={{ fill: 'color-mix(in srgb, var(--mk-ink) 6%, transparent)' }}
                    contentStyle={{
                      borderRadius: 12,
                      border: '1px solid var(--mk-line)',
                      backgroundColor: 'var(--mk-surface)',
                      fontSize: 12,
                      color: 'var(--mk-ink)',
                    }}
                    labelFormatter={(label) => formatMonthKey(String(label))}
                    formatter={(value) => [formatRupiah(Number(value ?? 0)), 'Rata-rata']}
                  />
                  <Bar dataKey="average" fill="#4f8d92" isAnimationActive={false} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <table className="mk-data-table">
              <caption className="sr-only">Rata-rata perolehan per bulan Januari sampai Desember</caption>
              <thead>
                <tr>
                  <th scope="col">Bulan</th>
                  <th scope="col">Kaleng isi</th>
                  <th scope="col">Nominal</th>
                  <th scope="col">Rata-rata</th>
                </tr>
              </thead>
              <tbody>
                {avgData.map((item) => (
                  <tr key={item.month}>
                    <th scope="row">{formatMonthKey(item.month)}</th>
                    <td>{item.filled}</td>
                    <td>{formatRupiah(item.nominal)}</td>
                    <td className="font-bold">{formatRupiah(item.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </section>
  );
}

const SERIES_LABEL: Record<string, string> = {
  filled: 'Berisi',
  empty: 'Kosong',
  uncollected: 'Tidak terjemput',
};

function trendTotalsLabel(filled: number, empty: number, uncollected: number): string {
  return `${filled} berisi • ${empty} kosong • ${uncollected} tidak terjemput`;
}

export default CollectionTrendChart;
