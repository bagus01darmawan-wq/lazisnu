import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, withFieldLock } from './api.ts';
import { canCorrect, failureMessage, mergeFieldHistory, parseNominal, rupiah, skipReasons, time, validCollectionNominal, visitOutcomes } from './domain.ts';
import type { CollectionEntry, CorrectionEntry, HistoryItem, SkipEntry, UncollectedHistoryItem, VisitEntry } from './domain.ts';
import { storage } from './storage.ts';

const statuses = { synced: 'Dikonfirmasi server', queued: 'Menunggu sinkronisasi', review: 'Perlu ditinjau' };

export function CollectionHistory({ account, entries, skips, visits, corrections, offline, refreshKey, canWrite, onCorrection, onEdit, onReopen, period, busy }: {
  account: string; entries: CollectionEntry[]; skips: SkipEntry[]; visits: VisitEntry[]; corrections: CorrectionEntry[];
  offline: boolean; refreshKey: number; canWrite: () => boolean; onCorrection: () => void; onEdit: () => void;
  onReopen: (item: UncollectedHistoryItem) => void; period?: string; busy: boolean;
}) {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<HistoryItem>();
  const [edit, setEdit] = useState<CollectionEntry>();
  const [field, setField] = useState<Awaited<ReturnType<typeof api.fieldHistory>>>();
  const [fieldError, setFieldError] = useState('');
  const [skipPage, setSkipPage] = useState(1);
  const [visitLimit, setVisitLimit] = useState(50);
  useEffect(() => {
    let active = true;
    setField(undefined);
    setFieldError('');
    if (!offline) void api.fieldHistory(account, skipPage, visitLimit).then(result => {
      if (!active) return;
      if (skipPage > Math.max(1, result.pages)) setSkipPage(Math.max(1, result.pages));
      else setField(result);
    }).catch(failure => { if (active) setFieldError(failureMessage(failure)); });
    return () => { active = false; };
  }, [account, offline, refreshKey, skipPage, visitLimit]);
  const visitRows = mergeFieldHistory(offline ? [] : field?.visits ?? [], visits, item => item.offline_id, item => item.offline_id);
  const skipRows = mergeFieldHistory(offline ? [] : field?.skips ?? [], skips, item => item.skip_operation_id, item => item.operation_id);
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

  if (edit) return <PendingNominalForm entry={edit} onBack={() => setEdit(undefined)} onSave={async nominal => {
    await withFieldLock(account, async () => {
      if (!canWrite()) throw new Error('Verifikasi sesi sebelum mengubah nominal.');
      if (!await storage.updatePendingNominal(account, edit.assignment_id, nominal)) {
        throw new Error('Catatan tidak bisa diubah. Jika sudah dicoba dikirim, tunggu konfirmasi lalu gunakan koreksi resmi.');
      }
    });
    setEdit(undefined);
    onEdit();
  }} />;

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
      {entries.filter(source => source.offline_id === item.id && source.state === 'queued'
        && source.attempted === false && canCorrect(source.collected_at)).map(source =>
        <button key={source.offline_id} className="link compact" type="button" onClick={() => setEdit(source)}>Edit nominal lokal</button>)}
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
    {!offline && page < pages && <button className="secondary after-list" type="button" onClick={() => setPage(value => value + 1)}>Muat penjemputan lainnya</button>}
    {fieldError && <p className="alert" role="alert">Riwayat dari server: {fieldError}</p>}
    {(visitRows.length > 0 || !offline) && <section className="setoran-section" aria-labelledby="visits-title">
      <h2 id="visits-title">Riwayat kunjungan</h2>
      {!visitRows.length && <p className="muted">Tidak ada kunjungan yang ditampilkan.</p>}
      <ul className="task-list">{visitRows.map(row => <li className="history-item" key={row.official ? `server-${row.item.id}` : `local-${row.item.offline_id}`}>
        <strong>{row.item.owner_name}</strong><small>{row.item.period} · {time.format(new Date(row.item.visited_at))}</small>
        <p>{visitOutcomes[row.item.outcome]} · {row.official ? statuses.synced : statuses[row.item.state]}</p>
        {!row.official && row.item.error && <p className="muted">{row.item.error}</p>}
      </li>)}</ul>
      {!offline && field && field.visitTotal > visitLimit && (visitLimit < 500
        ? <button className="secondary after-list" type="button" onClick={() => setVisitLimit(value => Math.min(500, value + 50))}>Muat kunjungan lainnya</button>
        : <p className="muted">Menampilkan maksimal 500 kunjungan terbaru dari server.</p>)}
    </section>}
    {(skipRows.length > 0 || !offline) && <section className="setoran-section" aria-labelledby="skip-history-title">
      <h2 id="skip-history-title">Riwayat Tidak Dijemput</h2>
      {!skipRows.length && <p className="muted">Tidak ada catatan yang ditampilkan.</p>}
      <ul className="task-list">{skipRows.map(row => row.official ? <li className="history-item" key={`server-${row.item.id}`}>
        <strong>{row.item.owner_name}</strong><small>{row.item.period} · {time.format(new Date(row.item.updated_at))}</small>
        <p>{row.item.skip_reason_code ? skipReasons[row.item.skip_reason_code] : 'Tugas ditutup sebagai Tidak Dijemput'}</p>
        <span className="status synced">{statuses.synced}</span>
        {!offline && row.item.reopenable && row.item.period === period && <button className="link compact" type="button" disabled={busy}
          onClick={() => onReopen(row.item)}>Buka kembali tugas</button>}
      </li> : <li className="history-item" key={`local-${row.item.operation_id}`}>
        <strong>{row.item.owner_name}</strong><small>{row.item.period} · {time.format(new Date(row.item.created_at))}</small>
        <p>{skipReasons[row.item.reason_code]} · Catatan perangkat</p>
        <span className={'status ' + row.item.state}>{row.item.protocol_version !== 1 && row.item.state === 'queued' ? 'Tersimpan dari prototipe; tidak dikirim' : statuses[row.item.state]}</span>
        {row.item.error && <p className="muted">{row.item.error}</p>}
      </li>)}</ul>
      {!offline && field && (skipPage > 1 || skipPage < field.pages) && <div className="actions">
        <button className="secondary" type="button" disabled={skipPage <= 1} onClick={() => setSkipPage(value => value - 1)}>Tidak Dijemput sebelumnya</button>
        <button className="secondary" type="button" disabled={skipPage >= field.pages} onClick={() => setSkipPage(value => value + 1)}>Tidak Dijemput berikutnya</button>
      </div>}
    </section>}
  </section>;
}

function PendingNominalForm({ entry, onBack, onSave }: {
  entry: CollectionEntry; onBack: () => void; onSave: (nominal: number) => Promise<void>;
}) {
  const [nominal, setNominal] = useState(String(entry.nominal));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    const amount = parseNominal(nominal);
    if (amount === null || !validCollectionNominal(amount, entry.visit_outcome === 'ISI')) {
      setError('Masukkan nominal penjemputan yang valid.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try { await onSave(amount); }
    catch (failure) { setError(failureMessage(failure)); }
    finally { saving.current = false; setBusy(false); }
  }
  return <section className="panel"><h1>Edit nominal lokal</h1><p>{entry.owner_name} · {entry.period}</p>
    <form onSubmit={submit}><label htmlFor="pending-nominal">Nominal (Rp)</label>
      <input id="pending-nominal" inputMode="numeric" required value={nominal} disabled={busy} onChange={event => setNominal(event.target.value)} />
      {error && <p className="alert" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>Simpan perubahan</button>
      <button type="button" className="secondary" disabled={busy} onClick={onBack}>Batal</button>
    </form>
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
