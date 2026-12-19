import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react';
import { api } from './api.ts';
import { AuthHeader } from './app-header.tsx';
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
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [requestedPhone, setRequestedPhone] = useState('');
  const [digits, setDigits] = useState<string[]>(() => Array(6).fill(''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const verifying = useRef(false);
  const countdown = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const code = digits.join('');
  const minutes = Math.floor(countdown / 60);
  const seconds = String(countdown % 60).padStart(2, '0');

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  useEffect(() => {
    if (!requestedPhone) return;
    otpRefs.current[0]?.focus();
  }, [requestedPhone]);

  useEffect(() => {
    if (!requestedPhone || code.length !== 6 || busy || verifying.current) return;
    verifying.current = true;
    void verifyCode(code);
  }, [code, requestedPhone, busy]);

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

  async function verifyCode(value: string) {
    setError('');
    setBusy(true);
    try {
      await lockPending();
      await onSignIn(await api.verifyOtp(requestedPhone, value, deviceId()));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Permintaan belum berhasil.');
      setDigits(Array(6).fill(''));
      verifying.current = false;
      window.setTimeout(() => otpRefs.current[0]?.focus(), 0);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (mode === 'password') {
      void run(async () => onSignIn(await api.login(identifier.trim(), password, deviceId())));
    } else {
      requestCode(phone.trim());
    }
  }

  function requestCode(number: string) {
    void run(async () => {
      const result = await api.requestOtp(number);
      const start = Date.now();
      setRetryAt(start + (result.retry_after_seconds ?? 300) * 1000);
      setNow(start);
      setRequestedPhone(number);
      setDigits(Array(6).fill(''));
      verifying.current = false;
    });
  }

  function updateDigit(index: number, raw: string) {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      setDigits(current => current.map((digit, position) => position === index ? '' : digit));
      return;
    }
    if (clean.length > 1) {
      const next = [...digits];
      let cursor = index;
      for (const character of clean) {
        if (cursor > 5) break;
        next[cursor] = character;
        cursor += 1;
      }
      setDigits(next);
      otpRefs.current[Math.min(cursor, 5)]?.focus();
      return;
    }
    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (index < 5) otpRefs.current[index + 1]?.focus();
  }

  function onOtpKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      setDigits(current => current.map((digit, position) => position === index - 1 ? '' : digit));
      otpRefs.current[index - 1]?.focus();
    }
  }

  function pasteDigits(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const clean = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!clean) return;
    const next = Array(6).fill('');
    for (let index = 0; index < clean.length; index += 1) next[index] = clean[index];
    setDigits(next);
    otpRefs.current[Math.max(0, clean.length - 1)]?.focus();
  }

  function backToLogin() {
    setRequestedPhone('');
    setDigits(Array(6).fill(''));
    setError('');
    verifying.current = false;
  }

  return (
    <main className="login">
      <AuthHeader title="Lembaga Amil Zakat" subtitle="Infak dan Sedekah Nahdlatul Ulama" />
      <section className="login-card" aria-labelledby="login-title">
        {requestedPhone ? (
          <div className="otp-panel">
            <div className="otp-message-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.1A8 8 0 1 1 20 11.5z" />
                <path d="M9 9.5c.3 1.2 1.3 2.2 2.5 2.5" />
              </svg>
            </div>
            <h1 id="login-title">Masukkan kode OTP</h1>
            <p className="muted otp-subtitle">Kode enam digit dikirim ke <strong>{requestedPhone}</strong>.</p>
            <div className="otp-row" role="group" aria-label="Kode OTP enam digit">
              {digits.map((digit, index) => (
                <input key={index} ref={element => { otpRefs.current[index] = element; }}
                  className={'otp-cell' + (digit ? ' filled' : '')} value={digit}
                  inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} maxLength={1}
                  aria-label={`Digit ${index + 1}`} disabled={busy}
                  onChange={event => updateDigit(index, event.target.value)}
                  onKeyDown={event => onOtpKeyDown(index, event)}
                  onPaste={pasteDigits}
                  onFocus={event => event.currentTarget.select()} />
              ))}
            </div>
            {error && <p className="alert" role="alert">{error}</p>}
            <p className="otp-timer">{countdown > 0 ? `Kode berlaku ${minutes}:${seconds}` : 'Kode telah kedaluwarsa'}</p>
            <button className="primary otp-submit" type="button" disabled={busy || code.length !== 6}
              onClick={() => { verifying.current = true; void verifyCode(code); }}>
              {busy ? 'Memverifikasi…' : 'Verifikasi'}
            </button>
            {countdown === 0 && (
              <button className="secondary" type="button" disabled={busy} onClick={() => requestCode(requestedPhone)}>
                Kirim Ulang OTP
              </button>
            )}
            <button className="link otp-change" type="button" disabled={busy} onClick={backToLogin}>Ganti nomor</button>
            <p className="muted otp-help">Jangan berikan kode OTP kepada siapa pun.</p>
          </div>
        ) : (
          <>
            <h1 id="login-title">Masuk ke akun</h1>
            <div className="mode-switch segmented" role="group" aria-label="Metode masuk">
              <button type="button" aria-pressed={mode === 'password'} disabled={busy}
                onClick={() => { setMode('password'); setError(''); }}>Kata Sandi</button>
              <button type="button" aria-pressed={mode === 'otp'} disabled={busy}
                onClick={() => { setMode('otp'); setError(''); }}>OTP WhatsApp</button>
            </div>
            <form className="form" onSubmit={submit}>
              {mode === 'password' ? (
                <>
                  <label htmlFor="identifier">Nomor handphone atau email</label>
                  <input id="identifier" autoComplete="username" autoCapitalize="none"
                    minLength={3} required value={identifier} onChange={event => setIdentifier(event.target.value)} />
                  <label htmlFor="password">Kata sandi</label>
                  <div className="input-wrap">
                    <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required
                      value={password} onChange={event => setPassword(event.target.value)} />
                    <button type="button" className="input-toggle"
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                      {showPassword ? (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 3l18 18" />
                          <path d="M10.6 6.2A10.7 10.7 0 0 1 12 6c6.5 0 10 6 10 6a17.6 17.6 0 0 1-3.1 3.9M6.3 7.3C3.7 9 2 12 2 12s3.5 6 10 6c1.2 0 2.3-.2 3.3-.5" />
                          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
                          <circle cx="12" cy="12" r="2.5" />
                        </svg>
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <label htmlFor="phone">Nomor handphone</label>
                  <input id="phone" type="tel" autoComplete="tel" required pattern="[0-9]{10,15}"
                    value={phone} onChange={event => setPhone(event.target.value.replace(/\D/g, '').slice(0, 15))} />
                </>
              )}
              {error && <p className="alert" role="alert">{error}</p>}
              <button className="primary" type="submit" disabled={busy}>
                {busy ? 'Memproses…' : mode === 'otp' ? 'Kirim Kode OTP' : 'Masuk'}
              </button>
            </form>
          </>
        )}
      </section>
      <footer className="login-footer">
        <p>Hubungi admin ranting jika akun Anda belum terdaftar.</p>
        <p className="login-version">Versi {__APP_VERSION__}</p>
      </footer>
      <InstallGuide />
    </main>
  );
}
