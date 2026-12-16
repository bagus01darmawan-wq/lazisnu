import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from './api.ts';
import type { PwaUser } from './domain.ts';
import { InstallGuide } from './pwa-controls.tsx';

const deviceKey = 'lazisnu.pwa.device';

function deviceId() {
  let id = localStorage.getItem(deviceKey);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(deviceKey, id);
  }
  return id;
}

export function Login({ onSignIn, lockPending }: {
  onSignIn: (user: PwaUser) => void; lockPending: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [requestedPhone, setRequestedPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const retryIn = Math.max(0, Math.ceil((retryAt - now) / 1000));

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await lockPending();
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Permintaan belum berhasil.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (mode === 'password') {
      void run(async () => onSignIn(await api.login(identifier.trim(), password, deviceId())));
    } else if (!requestedPhone) {
      requestCode(phone.trim());
    } else {
      void run(async () => onSignIn(await api.verifyOtp(requestedPhone, otp, deviceId())));
    }
  }

  function requestCode(number: string) {
    void run(async () => {
      const result = await api.requestOtp(number);
      const start = Date.now();
      setRetryAt(start + (result.retry_after_seconds ?? 300) * 1000);
      setNow(start);
      setRequestedPhone(number);
      setOtp('');
    });
  }

  return (
    <main className="login">
      <div className="login-brand"><img src="/logo.png" alt="Lazisnu" /><span>Aplikasi petugas</span></div>
      <section className="login-card" aria-labelledby="login-title">
        <p className="login-eyebrow">LAZISNU · PETUGAS</p>
        <h1 id="login-title">Masuk ke akun</h1>
        <p className="login-intro">Gunakan akun Anda untuk membuka tugas dan mencatat penjemputan.</p>
        <div className="mode-switch" aria-label="Metode masuk">
          <button type="button" aria-pressed={mode === 'password'} disabled={busy}
            onClick={() => { setMode('password'); setError(''); }}>Kata sandi</button>
          <button type="button" aria-pressed={mode === 'otp'} disabled={busy}
            onClick={() => { setMode('otp'); setError(''); }}>OTP WhatsApp</button>
        </div>
        <form className="form" onSubmit={submit}>
          {mode === 'password' ? (
            <>
              <label htmlFor="identifier">Nomor HP atau email</label>
              <input id="identifier" autoComplete="username" autoCapitalize="none"
                minLength={3} required value={identifier} onChange={e => setIdentifier(e.target.value)} />
              <label htmlFor="password">Kata sandi</label>
              <input id="password" type="password" autoComplete="current-password" required
                value={password} onChange={e => setPassword(e.target.value)} />
            </>
          ) : requestedPhone ? (
            <>
              <p className="muted">Masukkan kode enam digit dari WhatsApp.</p>
              <label htmlFor="otp">Kode OTP</label>
              <input id="otp" type="text" inputMode="numeric" autoComplete="one-time-code"
                required pattern="[0-9]{6}" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              <div className="otp-actions">
                <button className="link" type="button" disabled={busy}
                  onClick={() => { setRequestedPhone(''); setOtp(''); setError(''); }}>Ganti nomor</button>
                <button className="link" type="button" disabled={busy || retryIn > 0}
                  onClick={() => requestCode(requestedPhone)}>
                  {retryIn > 0 ? 'Kirim ulang (' + retryIn + ' dtk)' : 'Kirim ulang'}
                </button>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="phone">Nomor WhatsApp petugas</label>
              <input id="phone" type="tel" autoComplete="tel" required pattern="[0-9]{10,15}"
                value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 15))} />
            </>
          )}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Memproses…' : mode === 'otp' && !requestedPhone ? 'Kirim kode OTP' : 'Masuk'}
          </button>
        </form>
        {error && <p className="alert" role="alert">{error}</p>}
      </section>
      <InstallGuide />
    </main>
  );
}
