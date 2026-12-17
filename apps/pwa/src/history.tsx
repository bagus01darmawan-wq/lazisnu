import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, withFieldLock } from './api.ts';
import { canCorrect, failureMessage, parseNominal, rupiah, skipReasons, time, validCollectionNominal, visitOutcomes } from './domain.ts';
import type { CollectionEntry, CorrectionEntry, HistoryItem, SkipEntry, VisitEntry } from './domain.ts';
import { storage } from './storage.ts';

const statuses = { synced: 'Dikonfirmasi server', queued: 'Menunggu sinkronisasi', review: 'Perlu ditinjau' };

export function CollectionHistory({ account, entries, skips, visits, corrections, offline, refreshKey, canWrite, onCorrection }: {
  account: string; entries: CollectionEntry[]; skips: SkipEntry[]; visits: VisitEntry[]; corrections: CorrectionEntry[];
  offline: boolean; refreshKey: number; canWrite: () => boolean; onCorrection: () => void;
}) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<HistoryItem>();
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
    ...entries.filter(item => !confirmedOffline.has(item.offline_id)
      && (!item.server_id || !confirmedIds.has(item.server_id))).map(item => ({
      id: item.offline_id, name: item.owner_name, period: item.period, nominal: item.nominal,
      timestamp: item.collected_at, status: item.state, error: item.error,
    })),
    ...history.map(item => ({
      id: item.id, name: item.owner_name, period: item.period, nominal: item.nominal,
      timestamp: item.collected_at, status: 'synced' as const, error: undefined,
    })),
  ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  async function saveCorrection(item: HistoryItem, nominal: number, reason: string) {
    if (!canCorrect(item.collected_at)) throw new Error('Batas koreksi 24 jam sudah lewat.');
    await withFieldLock(account, async () => {
      if (!canWrite()) throw new Error('Verifikasi sesi sebelum menyimpan koreksi.');
      await storage.enqueueCorrection({
        account, source: item, protocol_version: 1, operation_id: crypto.randomUUID(),
        nominal, alasan_resubmit: reason, corrected_at: new Date().toISOString(), state: 'queued',
      });
    });
    setTarget(undefined);
    onCorrection();
  }

  if (target) return <CorrectionForm key={target.id} item={target} contact={offline ? undefined : <OwnerContact account={account} id={target.id} />}
    onBack={() => setTarget(undefined)}
    onSave={(nominal, reason) => saveCorrection(target, nominal, reason)} />;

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
      {history.filter(source => source.id === item.id && canCorrect(source.collected_at)
        && !corrections.some(correction => correction.source.id === source.id
          || (correction.state === 'queued' && correction.source.assignment_id === source.assignment_id)))
        .map(source => <button key={source.id} className="link compact" type="button" onClick={() => setTarget(source)}>Koreksi nominal</button>)}
    </li>)}</ul>
    {corrections.length > 0 && <section className="setoran-section" aria-labelledby="corrections-title">
      <h2 id="corrections-title">Koreksi nominal</h2>
      <ul className="task-list">{corrections.map(item => <li className="history-item" key={item.operation_id}>
        <strong>{item.source.owner_name}</strong><p>{rupiah.format(item.nominal)} · {statuses[item.state]}</p>
        {item.error && <p className="muted">{item.error}</p>}
      </li>)}</ul>
    </section>}
    {visits.length > 0 && <section className="setoran-section" aria-labelledby="visits-title">
      <h2 id="visits-title">Kunjungan di perangkat</h2>
      <ul className="task-list">{visits.map(item => <li className="history-item" key={item.offline_id}>
        <strong>{item.owner_name}</strong><p>{visitOutcomes[item.outcome]} · {statuses[item.state]}</p>
        {item.error && <p className="muted">{item.error}</p>}
      </li>)}</ul>
    </section>}
    {!offline && page < pages && <button className="secondary after-list" type="button" onClick={() => setPage(value => value + 1)}>Muat riwayat lainnya</button>}
    {skips.length > 0 && <section className="setoran-section" aria-labelledby="skip-history-title">
      <h2 id="skip-history-title">Catatan Tidak Dijemput di perangkat</h2>
      <ul className="task-list">{[...skips].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(item => (
        <li className="history-item" key={item.operation_id}>
          <div className="history-top"><div><strong>{item.owner_name}</strong><small>{item.period} · {time.format(new Date(item.created_at))}</small></div></div>
          <p>{skipReasons[item.reason_code]}</p>
          <span className={'status ' + item.state}>{item.protocol_version !== 1 && item.state === 'queued' ? 'Tersimpan dari prototipe; tidak dikirim' : statuses[item.state]}</span>
          {item.error && <p className="muted">{item.error}</p>}
        </li>
      ))}</ul>
    </section>}
  </section>;
}

function OwnerContact({ account, id }: { account: string; id: string }) {
  const [original, setOriginal] = useState<string>();
  const [number, setNumber] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const activeSubmission = useRef(false);

  async function load() {
    if (activeSubmission.current) return;
    activeSubmission.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.collectionOwnerWhatsapp(account, id);
      if (typeof result?.owner_whatsapp !== 'string') throw new Error('Nomor belum tersedia.');
      setOriginal(result.owner_whatsapp);
      setNumber(result.owner_whatsapp);
    } catch (failure) {
      setOriginal(undefined);
      setNumber('');
      setError(failureMessage(failure));
    } finally {
      activeSubmission.current = false;
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (original === undefined || !number.trim() || activeSubmission.current || !navigator.onLine) return;
    activeSubmission.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.updateCollectionOwnerWhatsapp(account, id, number.trim(), original);
      if (!result?.owner_whatsapp) throw new Error('Perubahan belum dikonfirmasi. Muat ulang nomor sebelum mencoba lagi.');
      setOriginal(result.owner_whatsapp);
      setNumber(result.owner_whatsapp);
      setMessage('Nomor pemilik diperbarui untuk transaksi berikutnya.');
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      activeSubmission.current = false;
      setBusy(false);
    }
  }

  return <section className="can-details" aria-labelledby="contact-title">
    <h2 id="contact-title">Nomor WhatsApp pemilik</h2>
    <button className="secondary" type="button" disabled={busy} onClick={() => void load()}>
      {original === undefined ? 'Muat nomor pemilik' : 'Muat ulang nomor pemilik'}
    </button>
    {original !== undefined && <form className="form" onSubmit={save}>
      <label htmlFor="owner-contact">Nomor WhatsApp</label>
      <input id="owner-contact" type="tel" autoComplete="off" required maxLength={32} disabled={busy}
        value={number} onChange={event => { setNumber(event.target.value); setMessage(''); }} />
      <p className="muted">Perubahan ini tidak mengubah nominal atau mengirim ulang pesan lama.</p>
      <button className="secondary" type="submit" disabled={busy || !number.trim() || number.trim() === original.trim()}>Simpan nomor pemilik</button>
    </form>}
    {message && <p role="status">{message}</p>}
    {error && <p className="alert" role="alert">{error}</p>}
  </section>;
}

function CorrectionForm({ item, contact, onBack, onSave }: {
  item: HistoryItem; contact?: ReactNode; onBack: () => void; onSave: (nominal: number, reason: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(item.nominal));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    const value = parseNominal(amount);
    const note = reason.trim();
    if (value === null || value === 0 || value === item.nominal || !validCollectionNominal(value) || note.length < 5) {
      setError('Masukkan nominal baru Rp1–Rp10 juta dan alasan minimal lima karakter.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave(value, note);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <section className="panel" aria-labelledby="correction-title">
    <button className="link back" type="button" disabled={busy} onClick={onBack}>‹ Kembali</button>
    <h1 id="correction-title">Koreksi nominal</h1>
    <p>{item.owner_name} · Nominal sebelumnya {rupiah.format(item.nominal)}</p>
    {contact}
    <form className="form" onSubmit={submit}>
      <label htmlFor="correction-amount">Nominal baru (Rp)</label>
      <input id="correction-amount" inputMode="numeric" required pattern="[0-9]+" maxLength={10}
        value={amount} disabled={busy} onChange={event => setAmount(event.target.value)} />
      <label htmlFor="correction-reason">Alasan koreksi</label>
      <textarea id="correction-reason" required minLength={5} rows={3} value={reason}
        disabled={busy} onChange={event => setReason(event.target.value)} />
      <button className="primary" type="submit" disabled={busy}>Simpan koreksi di perangkat</button>
      {error && <p className="alert" role="alert">{error}</p>}
    </form>
  </section>;
}
