import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { beginWrite } from './app-activity.ts';
import { api } from './api.ts';
import { CanDetailsRows } from './can-details.tsx';
import { canCorrect, failureMessage, parseNominal, rupiah, time, validCollectionNominal } from './domain.ts';
import type { CanDetails, CollectionEntry, CorrectionEntry, HistoryItem } from './domain.ts';
import { storage } from './storage.ts';

type Target = { kind: 'local'; item: CollectionEntry } | { kind: 'server'; item: HistoryItem };

const statusLabels = {
  synced: 'Dikonfirmasi server',
  queued: 'Menunggu sinkronisasi',
  review: 'Perlu ditinjau',
};

function CorrectionForm({ target, onCancel, onSave }: {
  target: Target; onCancel: () => void; onSave: (nominal: number, reason: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(target.item.nominal));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    const nominal = parseNominal(amount);
    if (nominal === null || nominal === target.item.nominal || !validCollectionNominal(nominal)) {
      setError('Masukkan nominal rupiah baru maksimal Rp10 juta.');
      return;
    }
    if (target.kind === 'local' && target.item.visit_outcome === 'ISI' && nominal === 0) {
      setError('Nominal kaleng isi harus lebih dari Rp0.');
      return;
    }
    const note = reason.trim();
    if (target.kind === 'server' && note.length < 5) {
      setError('Alasan koreksi minimal lima karakter.');
      return;
    }
    setError('');
    saving.current = true;
    setBusy(true);
    const finishWrite = beginWrite();
    try {
      await onSave(nominal, note);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      finishWrite();
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="correction-title">
      <button className="link back" type="button" disabled={busy} onClick={onCancel}>‹ Kembali ke riwayat</button>
      <h1 id="correction-title">Koreksi penjemputan</h1>
      <p className="task-context"><strong>{target.item.owner_name}</strong>Nominal semula {rupiah.format(target.item.nominal)}</p>
      <form className="form" onSubmit={submit}>
        <label htmlFor="correction-nominal">Nominal baru (Rp)</label>
        <input id="correction-nominal" inputMode="numeric" pattern="[0-9]+" required maxLength={16}
          value={amount} onChange={event => setAmount(event.target.value)} />
        {target.kind === 'server' && (
          <>
            <label htmlFor="correction-reason">Alasan koreksi</label>
            <textarea id="correction-reason" required minLength={5} rows={3} value={reason}
              onChange={event => setReason(event.target.value)} />
          </>
        )}
        <button className="primary" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan koreksi'}</button>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
    </section>
  );
}

function historyView(entries: CollectionEntry[], history: HistoryItem[], corrections: CorrectionEntry[]) {
  const confirmed = new Map(history.map(item => [item.assignment_id, item]));
  for (const entry of entries) {
    if (entry.state === 'synced' && entry.server_id && !confirmed.has(entry.assignment_id)) {
      confirmed.set(entry.assignment_id, { ...entry, id: entry.server_id, submit_sequence: 1 });
    }
  }
  for (const correction of corrections) {
    const source = correction.source;
    const current = confirmed.get(source.assignment_id);
    const sequence = correction.submit_sequence ?? source.submit_sequence + 1;
    if (correction.state === 'synced' && correction.server_id && (current?.submit_sequence ?? 0) < sequence) {
      confirmed.set(source.assignment_id, { ...source, id: correction.server_id, nominal: correction.nominal, submit_sequence: sequence });
    } else if (!current) {
      confirmed.set(source.assignment_id, source);
    }
  }

  const local = entries.filter(entry => {
    const server = confirmed.get(entry.assignment_id);
    if (entry.state === 'synced') return !server;
    return server?.offline_id !== entry.offline_id;
  });
  const rows = [
    ...local.map(item => ({
      key: item.offline_id, item, state: item.state, error: item.error,
      target: item.state === 'queued' && item.attempted === false ? { kind: 'local' as const, item } : null,
      uncertain: item.state === 'queued' && item.attempted !== false,
      corrections: [] as CorrectionEntry[],
    })),
    ...[...confirmed.values()].map(item => ({
      key: item.id, item, state: 'synced' as const, error: undefined,
      target: { kind: 'server' as const, item }, uncertain: false,
      corrections: corrections.filter(correction => correction.source.assignment_id === item.assignment_id
        && correction.state !== 'synced'),
    })),
  ];
  return rows.sort((first, second) => second.item.collected_at.localeCompare(first.item.collected_at));
}

export function CollectionHistory({ account, entries, corrections, offline, refreshKey, canWrite, afterSave }: {
  account: string; entries: CollectionEntry[]; corrections: CorrectionEntry[]; offline: boolean; refreshKey: number;
  canWrite: () => boolean; afterSave: () => void;
}) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [details, setDetails] = useState(new Map<string, CanDetails>());
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  const version = useRef(0);

  const load = useCallback(async (nextPage: number) => {
    const request = ++version.current;
    setBusy(true);
    setError('');
    if (nextPage === 1 || offline) setDetails(new Map());
    try {
      const cached = await storage.history(account);
      if (request !== version.current) return;
      setHistory(cached);
      if (offline || !navigator.onLine) return;
      const result = await api.history(account, nextPage);
      const current = await storage.history(account);
      if (request !== version.current) return;
      setPage(nextPage);
      setPages(result.pages);
      setHistory(current);
      setDetails(previous => nextPage === 1 ? result.details : new Map([...previous, ...result.details]));
    } catch (failure) {
      if (request === version.current) setError(failureMessage(failure));
    } finally {
      if (request === version.current) setBusy(false);
    }
  }, [account, offline]);

  useEffect(() => {
    void load(1);
    return () => { version.current++; };
  }, [load, refreshKey]);

  async function save(nominal: number, reason: string) {
    if (!target || !canWrite()) throw new Error('Verifikasi sesi sebelum menyimpan koreksi.');
    const correctedAt = Date.now();
    if (!canCorrect(target.item.collected_at, correctedAt)) {
      throw new Error('Batas koreksi 24 jam sejak penjemputan sudah lewat.');
    }
    if (target.kind === 'local') {
      const changed = await storage.updatePendingNominal(account, target.item.assignment_id, nominal);
      if (!changed) throw new Error('Pengiriman sudah dimulai. Periksa status transaksi sebelum mengoreksi.');
      setNotice('Nominal di perangkat diperbarui.');
    } else {
      try {
        await storage.enqueueCorrection({
          account, source: target.item, operation_id: crypto.randomUUID(), nominal,
          alasan_resubmit: reason, corrected_at: new Date(correctedAt).toISOString(), state: 'queued',
        });
      } catch (failure) {
        if (failure instanceof DOMException && failure.name === 'ConstraintError') {
          throw new Error('Koreksi untuk versi transaksi ini sudah dicatat.');
        }
        throw failure;
      }
      setNotice('Koreksi tersimpan dan menunggu konfirmasi server.');
    }
    setTarget(null);
    afterSave();
  }

  if (target) return <CorrectionForm target={target} onCancel={() => setTarget(null)} onSave={save} />;

  const rows = historyView(entries, history, corrections);
  return (
    <section aria-labelledby="history-title">
      <div className="section-title">
        <h1 id="history-title">Riwayat penjemputan</h1>
        <p>Riwayat server dan catatan perangkat</p>
      </div>
      {offline && <p className="muted">Kontak dan alamat hanya tersedia saat terhubung.</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {rows.length === 0 ? (
        <p className="empty">{busy ? 'Memuat riwayat…' : 'Belum ada riwayat yang tersedia.'}</p>
      ) : (
        <ul className="task-list">{rows.map(row => {
          const corrections = row.corrections;
          const hasOpenCorrection = corrections.some(item => item.state === 'queued' || item.source.id === row.key);
          const target = row.target;
          const detail = !offline && row.state === 'synced' ? details.get(row.key) : undefined;
          return (
            <li className="history-item" key={row.key}>
              <div className="history-top">
                <div><strong>{row.item.owner_name}</strong><small>{time.format(Date.parse(row.item.collected_at))}{row.item.period ? ' · ' + row.item.period : ''}</small></div>
                <strong>{rupiah.format(row.item.nominal)}</strong>
              </div>
              <span className={'status ' + row.state}>{statusLabels[row.state]}</span>
              {detail && (
                <details className="history-can-details">
                  <summary aria-label={'Detail kaleng ' + row.item.owner_name}>Detail kaleng</summary>
                  <CanDetailsRows details={detail} showCode />
                </details>
              )}
              {row.error && <p className="muted">{row.error}</p>}
              {row.uncertain && <p className="muted">Koreksi tersedia setelah status pengiriman dikonfirmasi.</p>}
              {corrections.map(correction => (
                <p key={correction.operation_id} className={correction.state === 'review' ? 'alert' : 'muted'}>
                  {correction.state === 'queued'
                    ? 'Koreksi ' + rupiah.format(correction.nominal) + ' menunggu sinkronisasi.'
                    : 'Koreksi perlu ditinjau. ' + (correction.error ?? '')}
                </p>
              ))}
              {target && canCorrect(row.item.collected_at) && !hasOpenCorrection && (
                <button type="button" className="link compact" onClick={() => { setNotice(''); setTarget(target); }}>Koreksi nominal</button>
              )}
            </li>
          );
        })}</ul>
      )}
      {!offline && page < pages && (
        <button type="button" className="secondary after-list" disabled={busy}
          onClick={() => void load(page + 1)}>Muat riwayat sebelumnya</button>
      )}
    </section>
  );
}
