import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { failureMessage, skipReasons, time, visitOutcomes } from './domain.ts';
import type { SkipEntry, Task, VisitEntry, VisitHistoryItem } from './domain.ts';

export function UncollectedHistory({ account, period, offline, revision, entries, onReopen }: {
  account: string;
  period?: string;
  offline: boolean;
  entries: SkipEntry[];
  revision: number;
  onReopen: (task: Task) => Promise<void>;
}) {
  const [items, setItems] = useState<Task[]>([]);
  const [page, setPage] = useState(0);
  const [allPeriods, setAllPeriods] = useState(false);
  const [pages, setPages] = useState(1);
  const [busy, setBusy] = useState(false);
  const [reopening, setReopening] = useState('');
  const [error, setError] = useState('');
  const request = useRef(0);

  const load = useCallback(async (next: number) => {
    const token = ++request.current;
    setBusy(true);
    setError('');
    try {
      const result = await api.uncollected(account, next, allPeriods ? undefined : period);
      if (token !== request.current) return;
      setItems(previous => next === 1 ? result.items : [
        ...new Map([...previous, ...result.items].map(item => [item.id, item])).values(),
      ]);
      setPage(next);
      setPages(result.pages);
    } catch (failure) {
      if (token === request.current) setError(failureMessage(failure));
    } finally {
      if (token === request.current) setBusy(false);
    }
  }, [account, allPeriods, period]);

  useEffect(() => {
    if (offline) {
      setBusy(false);
      return;
    }
    void load(1);
    return () => { request.current++; };
  }, [load, offline, revision]);

  async function reopen(task: Task) {
    setReopening(task.id);
    setError('');
    try {
      await onReopen(task);
      setItems(previous => previous.filter(item => item.id !== task.id));
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setReopening('');
    }
  }

  const samePeriod = (value: string) => allPeriods || !period || value === period;
  const localByAssignment = new Map<string, SkipEntry>();
  for (const entry of entries) {
    if (entry.state === 'synced' && ((!offline && page > 0) || !samePeriod(entry.period))) continue;
    const previous = localByAssignment.get(entry.assignment_id);
    if (!previous || previous.created_at <= entry.created_at) localByAssignment.set(entry.assignment_id, entry);
  }
  const local = [...localByAssignment.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const remote = items.filter(item => samePeriod(item.period) && !localByAssignment.has(item.id));
  return (
    <section aria-labelledby="uncollected-title">
      <div className="section-title"><h1 id="uncollected-title">Tidak dijemput</h1></div>
      {period && (
        <div className="mode-switch" role="group" aria-label="Filter periode">
          <button type="button" aria-pressed={!allPeriods} disabled={offline || busy}
            onClick={() => setAllPeriods(false)}>Periode {period}</button>
          <button type="button" aria-pressed={allPeriods} disabled={offline || busy}
            onClick={() => setAllPeriods(true)}>Semua periode</button>
        </div>
      )}
      {offline && <p className="notice">Sambungkan internet untuk memuat ulang riwayat atau membuka tugas.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {busy && !items.length && <p role="status" className="muted">Memuat riwayat…</p>}
      {!busy && !local.length && !remote.length && !offline && !error && <p className="empty">Belum ada tugas yang ditandai tidak dijemput.</p>}
      <ul className="task-list">
        {local.map(entry => (
          <li className="history-item" key={entry.operation_id}>
            <div className="history-top">
              <div><strong>{entry.owner_name}</strong><small>{entry.qr_code} · {entry.period}</small></div>
            </div>
            <p className="muted">{skipReasons[entry.reason_code]}</p>
            <span className={'status ' + entry.state}>
              {entry.state === 'synced' ? 'Dikonfirmasi server' : entry.state === 'queued' ? 'Menunggu sinkronisasi' : 'Perlu ditinjau'}
            </span>
            {entry.error && <p className="muted">{entry.error}</p>}
          </li>
        ))}
        {remote.map(task => (
          <li className="history-item" key={task.id}>
            <div className="history-top">
              <div><strong>{task.owner_name}</strong><small>{task.qr_code} · {task.period}</small></div>
            </div>
            <p className="muted">{(task.skip_reason_code && skipReasons[task.skip_reason_code]) || 'Diselesaikan tanpa penjemputan'}</p>
            <span className="status synced">Dikonfirmasi server</span>
            {task.period === period && (
              <button className="link compact" type="button" disabled={offline || !!reopening}
                onClick={() => void reopen(task)}>
                {reopening === task.id ? 'Membuka…' : 'Buka kembali tugas'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!offline && page < pages && (
        <button className="secondary after-list" type="button" disabled={busy} onClick={() => void load(page + 1)}>
          {page ? 'Muat lebih banyak' : 'Muat riwayat'}
        </button>
      )}
    </section>
  );
}

export function VisitHistory({ account, entries, offline, revision }: {
  account: string;
  entries: VisitEntry[];
  offline: boolean;
  revision: number;
}) {
  const [items, setItems] = useState<VisitHistoryItem[]>([]);
  const [limit, setLimit] = useState(50);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (offline) {
      setBusy(false);
      return;
    }
    let active = true;
    setBusy(true);
    setError('');
    void api.visits(account, limit).then(result => {
      if (!active) return;
      setItems(result.items);
      setTotal(result.pagination.total);
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [account, limit, offline, revision]);

  const known = new Set(items.map(item => item.offline_id));
  const rows = [
    ...items.map(item => ({ ...item, state: 'synced' as const, error: undefined })),
    ...entries.filter(item => !known.has(item.offline_id)).map(item => ({ ...item, id: item.offline_id })),
  ].sort((first, second) => second.visited_at.localeCompare(first.visited_at));

  return (
    <section aria-labelledby="visit-history-title">
      <div className="section-title"><h1 id="visit-history-title">Riwayat kunjungan</h1></div>
      {offline && <p className="notice">Kunjungan di perangkat tetap tersedia. Sambungkan internet untuk memuat riwayat server.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {!rows.length && <p className="empty">{busy ? 'Memuat riwayat…' : 'Belum ada hasil kunjungan tanpa nominal.'}</p>}
      <ul className="task-list">{rows.map(row => (
        <li className="history-item" key={row.id}>
          <div className="history-top">
            <div><strong>{row.owner_name}</strong><small>{time.format(Date.parse(row.visited_at))} · {row.period}</small></div>
          </div>
          <p>{visitOutcomes[row.outcome]}</p>
          <span className={'status ' + row.state}>
            {row.state === 'synced' ? 'Dikonfirmasi server' : row.state === 'queued' ? 'Menunggu sinkronisasi' : 'Perlu ditinjau'}
          </span>
          {row.error && <p className="muted">{row.error}</p>}
        </li>
      ))}</ul>
      {!offline && limit < Math.min(total, 500) && (
        <button className="secondary after-list" type="button" disabled={busy} onClick={() => setLimit(Math.min(limit + 50, 500))}>
          Muat lebih banyak
        </button>
      )}
    </section>
  );
}
