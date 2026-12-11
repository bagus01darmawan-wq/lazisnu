import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from './api.ts';
import { accountApi } from './account-api.ts';
import type { DeviceSession, PasswordStatus } from './account-api.ts';
import { failureMessage, roleNames, time } from './domain.ts';
import type { PwaUser } from './domain.ts';
import { InstallGuide } from './pwa-controls.tsx';

function statusUncertain(failure: unknown) {
  return failure instanceof ApiError && (failure.status === 0 || failure.status >= 500);
}

function PasswordPanel({ account, onChanged }: { account: string; onChanged: () => void }) {
  const [status, setStatus] = useState<PasswordStatus>();
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [expiresAt, setExpiresAt] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState<'sending' | 'saving'>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const locked = useRef(false);

  useEffect(() => {
    let active = true;
    setLoadError('');
    void accountApi.passwordStatus(account).then(data => {
      if (active) setStatus(data);
    }).catch(failure => {
      if (active) setLoadError(failureMessage(failure));
    });
    return () => { active = false; };
  }, [account, revision]);

  useEffect(() => {
    if ((!retryAt && !expiresAt) || Math.max(retryAt, expiresAt) <= Date.now()) return;
    const timer = window.setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick >= Math.max(retryAt, expiresAt)) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt, retryAt]);

  function reset() {
    setEditing(false);
    setOtp('');
    setPassword('');
    setRepeated('');
    setExpiresAt(0);
  }

  async function sendCode() {
    if (!status?.masked_phone || locked.current || Date.now() < retryAt) return;
    locked.current = true;
    setBusy('sending');
    setNotice('');
    setError('');
    try {
      const data = await accountApi.requestPasswordOtp(account);
      const started = Date.now();
      setNow(started);
      setOtp('');
      setExpiresAt(started + data.expires_in * 1000);
      setRetryAt(started + data.retry_after_seconds * 1000);
      setNotice('Kode diminta melalui WhatsApp ' + status.masked_phone + '.');
    } catch (failure) {
      if (failure instanceof ApiError && failure.retryAfterSeconds && failure.retryAfterSeconds > 0) {
        const started = Date.now();
        setNow(started);
        setRetryAt(started + failure.retryAfterSeconds * 1000);
      }
      setError(failureMessage(failure));
    } finally {
      locked.current = false;
      setBusy(undefined);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!status || locked.current || Date.now() >= expiresAt || !/^[0-9]{6}$/.test(otp)) return;
    if (password.length === 0 || repeated !== password) {
      setError('Ketik ulang kata sandi baru dengan nilai yang sama.');
      return;
    }
    locked.current = true;
    setBusy('saving');
    setNotice('');
    setError('');
    try {
      const data = await accountApi.savePassword(account, otp, password);
      setStatus({ ...status, password_set: true, password_set_at: data.password_set_at });
      reset();
      setNotice('Kata sandi tersimpan.');
      onChanged();
    } catch (failure) {
      if (statusUncertain(failure)) {
        reset();
        setRevision(value => value + 1);
        onChanged();
        setError('Hasil penyimpanan belum terkonfirmasi. Periksa status kata sandi sebelum mencoba lagi.');
      } else {
        if (failure instanceof ApiError && failure.code === 'OTP_TOO_MANY_ATTEMPTS') {
          setExpiresAt(0);
          setOtp('');
        }
        setError(failureMessage(failure));
      }
    } finally {
      locked.current = false;
      setBusy(undefined);
    }
  }

  const retryIn = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const codeActive = expiresAt > now;

  return (
    <section className="panel" aria-labelledby="password-title">
      <h2 id="password-title">Kata sandi</h2>
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {loadError && (
        <>
          <p className="alert" role="alert">{loadError}</p>
          <button className="secondary" type="button" onClick={() => setRevision(value => value + 1)}>Muat ulang</button>
        </>
      )}
      {!status && !loadError && <p className="muted" role="status">Memuat status kata sandi…</p>}
      {status && !editing && (
        <div className="field-actions">
          {status.password_set_at && <p className="muted">Terakhir disimpan {time.format(Date.parse(status.password_set_at))}</p>}
          {status.masked_phone ? (
            <button className="secondary" type="button" onClick={() => { setError(''); setNotice(''); setEditing(true); }}>
              {status.password_set ? 'Ubah kata sandi' : 'Buat kata sandi'}
            </button>
          ) : <p className="muted">Nomor WhatsApp akun belum tersedia untuk konfirmasi OTP.</p>}
        </div>
      )}
      {status && editing && (
        <form className="form" onSubmit={save}>
          <p className="muted">Konfirmasi melalui WhatsApp {status.masked_phone}. Penyimpanan kata sandi mencabut sesi perangkat lain.</p>
          <button className="secondary" type="button" disabled={!!busy || retryIn > 0} onClick={() => void sendCode()}>
            {busy === 'sending' ? 'Meminta kode…' : retryIn > 0 ? 'Kirim ulang (' + retryIn + ' dtk)' : expiresAt ? 'Kirim ulang kode' : 'Kirim kode OTP'}
          </button>
          {codeActive && (
            <>
              <label htmlFor="password-otp">Kode OTP</label>
              <input id="password-otp" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}"
                maxLength={6} value={otp} disabled={!!busy} onChange={event => setOtp(event.target.value.replace(/\D/g, ''))} />
              <label htmlFor="new-password">Kata sandi baru</label>
              <input id="new-password" autoComplete="new-password" type="password" required value={password}
                disabled={!!busy} onChange={event => setPassword(event.target.value)} />
              <label htmlFor="repeat-password">Ulangi kata sandi baru</label>
              <input id="repeat-password" autoComplete="new-password" type="password" required value={repeated}
                disabled={!!busy} onChange={event => setRepeated(event.target.value)} />
              <button className="primary" type="submit" disabled={!!busy}>
                {busy === 'saving' ? 'Menyimpan…' : 'Simpan kata sandi'}
              </button>
            </>
          )}
          {!codeActive && expiresAt > 0 && <p className="muted">Kode sudah kedaluwarsa. Minta kode baru.</p>}
          <button className="link" type="button" disabled={!!busy} onClick={() => { reset(); setError(''); setNotice(''); }}>Batal</button>
        </form>
      )}
    </section>
  );
}

function SessionsPanel({ account, changed }: { account: string; changed: number }) {
  const [sessions, setSessions] = useState<DeviceSession[]>();
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<DeviceSession | 'all'>();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const locked = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    void accountApi.sessions(account).then(items => {
      if (active) setSessions([...items].sort((a, b) => (
        Number(!!b.is_current) - Number(!!a.is_current) || Date.parse(b.last_used_at) - Date.parse(a.last_used_at)
      )));
    }).catch(failure => {
      if (active) {
        setSessions(undefined);
        setLoadError(failureMessage(failure));
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [account, revision, changed]);

  async function revoke() {
    if (!selected || locked.current) return;
    locked.current = true;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      if (selected === 'all') {
        const result = await accountApi.revokeOtherSessions(account);
        setNotice(result.revoked_count + ' sesi perangkat lain dicabut.');
      } else {
        const result = await accountApi.revokeSession(account, selected.id);
        setNotice(result.message);
      }
    } catch (failure) {
      setError(statusUncertain(failure)
        ? 'Pencabutan sesi belum terkonfirmasi. Periksa daftar yang dimuat ulang.'
        : failureMessage(failure));
    } finally {
      setSelected(undefined);
      setRevision(value => value + 1);
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="sessions-title">
      <div className="section-title setoran-heading">
        <h2 id="sessions-title">Sesi aktif</h2>
        <button className="secondary" type="button" disabled={loading || busy} onClick={() => setRevision(value => value + 1)}>
          Muat ulang
        </button>
      </div>
      {loading && <p className="muted" role="status">Memuat sesi perangkat…</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {loadError && <p className="alert" role="alert">{loadError}</p>}
      {!loading && sessions?.length === 0 && <p className="muted">Belum ada sesi perangkat yang tercatat.</p>}
      {sessions && (
        <ul className="task-list">
          {sessions.map(session => (
            <li className="history-item" key={session.id}>
              <div className="history-top">
                <div>
                  <strong>{session.device_label || 'Perangkat tanpa nama'}</strong>
                  <small>Terakhir aktif {time.format(Date.parse(session.last_used_at))}</small>
                </div>
                {session.is_current && <span className="status synced">Perangkat ini</span>}
              </div>
              {session.is_current === false && (
                <button className="link compact" type="button" disabled={loading || busy || !!selected}
                  onClick={() => setSelected(session)}>Cabut sesi</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions?.some(session => session.is_current !== true) && !selected && (
        <button className="secondary after-list" type="button" disabled={loading || busy} onClick={() => setSelected('all')}>
          Cabut semua sesi lain
        </button>
      )}
      {selected && (
        <div className="field-actions">
          <p>{selected === 'all' ? 'Cabut sesi dari semua perangkat lain?' : 'Cabut sesi ' + (selected.device_label || 'perangkat tanpa nama') + '?'}</p>
          <button className="primary" type="button" disabled={busy} onClick={() => void revoke()}>{busy ? 'Memproses…' : 'Ya, cabut sesi'}</button>
          <button className="secondary" type="button" disabled={busy} onClick={() => setSelected(undefined)}>Batal</button>
        </div>
      )}
    </section>
  );
}

export function AccountProfile({ user, offline }: { user: PwaUser; offline: boolean }) {
  const [changed, setChanged] = useState(0);
  return (
    <div className="office-stack">
      <section className="panel" aria-labelledby="profile-title">
        <h1 id="profile-title">Profil</h1>
        <dl className="amount-list">
          <div><dt>Nama</dt><dd>{user.full_name}</dd></div>
          <div><dt>Peran</dt><dd>{roleNames[user.role]}</dd></div>
          {user.branch_name && <div><dt>Ranting atau program</dt><dd>{user.branch_name}</dd></div>}
        </dl>
      </section>
      {offline ? (
        <p className="notice">Sambungkan internet untuk mengelola kata sandi dan sesi perangkat.</p>
      ) : (
        <>
          {user.role === 'PETUGAS' && <PasswordPanel account={user.id} onChanged={() => setChanged(value => value + 1)} />}
          <SessionsPanel account={user.id} changed={changed} />
        </>
      )}
      <InstallGuide />
    </div>
  );
}
