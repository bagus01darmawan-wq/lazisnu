import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { rupiah, time } from './domain.ts';
import type { CanDetails, Task } from './domain.ts';

export function CanDetailsRows({ details, showCode = false }: { details: CanDetails; showCode?: boolean }) {
  const area = [details.rt?.trim() && 'RT ' + details.rt.trim(), details.rw?.trim() && 'RW ' + details.rw.trim()]
    .filter(Boolean).join(' / ');
  const last = details.last_collection;
  return (
    <dl className="amount-list">
      {showCode && <div><dt>Kode kaleng</dt><dd>{details.qr_code?.trim() || 'Belum tersedia'}</dd></div>}
      <div><dt>Nomor HP / WhatsApp</dt><dd>{details.owner_whatsapp?.trim() || 'Belum tersedia'}</dd></div>
      <div><dt>Alamat</dt><dd>{details.owner_address?.trim() || 'Belum tersedia'}</dd></div>
      {area && <div><dt>Wilayah</dt><dd>{area}</dd></div>}
      {last === null ? <div><dt>Penjemputan terakhir</dt><dd>Belum ada</dd></div>
        : last && Number.isFinite(last.nominal) && Number.isFinite(Date.parse(last.date))
          ? <div><dt>Penjemputan terakhir</dt><dd>{rupiah.format(last.nominal)} · {time.format(Date.parse(last.date))}</dd></div>
          : null}
    </dl>
  );
}

export function OnlineTaskCanDetails({ account, task }: { account: string; task: Task }) {
  const [details, setDetails] = useState<CanDetails>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const { id, can_id } = task;

  useEffect(() => {
    let active = true;
    setDetails(undefined);
    setFailed(false);
    void api.taskDetails(account, { id, can_id }).then(result => {
      if (active) setDetails(result);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [account, id, can_id, revision]);

  return (
    <section className="can-details" aria-label="Informasi kaleng">
      {details ? <CanDetailsRows details={details} /> : failed ? (
        <>
          <p className="muted" role="status">Detail kaleng belum dapat dimuat.</p>
          <button className="link compact" type="button" onClick={() => setRevision(value => value + 1)}>Muat ulang detail</button>
        </>
      ) : <p className="muted" role="status">Memuat detail kaleng…</p>}
    </section>
  );
}
