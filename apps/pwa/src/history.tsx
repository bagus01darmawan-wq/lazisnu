import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { failureMessage, rupiah, time } from './domain.ts';
import type { CollectionEntry, HistoryItem } from './domain.ts';
import { storage } from './storage.ts';

const statuses = { synced: 'Dikonfirmasi server', queued: 'Menunggu sinkronisasi', review: 'Perlu ditinjau' };

export function CollectionHistory({ account, entries, offline, refreshKey }: {
  account: string; entries: CollectionEntry[]; offline: boolean; refreshKey: number;
}) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      setError('');
      try {
        if (!offline) {
          const result = await api.history(account, page);
          if (active) setPages(result.pages);
        }
        const stored = await storage.history(account);
        if (active) setHistory(stored);
      } catch (failure) {
        if (active) setError(failureMessage(failure));
        const stored = await storage.history(account).catch(() => []);
        if (active) setHistory(stored);
      }
    }
    void load();
    return () => { active = false; };
  }, [account, offline, refreshKey, page]);

  const confirmedIds = new Set(history.map(item => item.id));
  const confirmedOffline = new Set(history.map(item => item.offline_id).filter(Boolean));
  const rows = [
    ...entries.filter(item => !item.visit_outcome && !confirmedOffline.has(item.offline_id)
      && (!item.server_id || !confirmedIds.has(item.server_id))).map(item => ({
      id: item.offline_id, name: item.owner_name, period: item.period, nominal: item.nominal,
      timestamp: item.collected_at, status: item.state, error: item.error,
    })),
    ...history.map(item => ({
      id: item.id, name: item.owner_name, period: item.period, nominal: item.nominal,
      timestamp: item.collected_at, status: 'synced' as const, error: undefined,
    })),
  ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return <section className="panel" aria-labelledby="history-title">
    <h1 id="history-title">Riwayat penjemputan</h1>
    {offline && <p className="notice">Menampilkan riwayat yang tersedia di perangkat.</p>}
    {error && <p className="alert" role="alert">{error}</p>}
    {!rows.length && <p className="empty">Belum ada penjemputan yang ditampilkan.</p>}
    <ul className="task-list">{rows.map(item => <li className="history-item" key={item.id}>
      <div className="history-top"><div><strong>{item.name}</strong><small>{item.period} · {time.format(new Date(item.timestamp))}</small></div>
        <strong>{rupiah.format(item.nominal)}</strong></div>
      <span className={'status ' + item.status}>{statuses[item.status]}</span>
      {item.error && <p className="muted">{item.error}</p>}
    </li>)}</ul>
    {!offline && page < pages && <button className="secondary after-list" type="button" onClick={() => setPage(value => value + 1)}>Muat riwayat lainnya</button>}
  </section>;
}
