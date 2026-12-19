import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from './api.ts';
import { accountApi } from './account-api.ts';
import { failureMessage } from './domain.ts';

function statusUncertain(failure: unknown) {
  return failure instanceof ApiError && (failure.status === 0 || failure.status >= 500);
}

export function PasswordSheet({ visible, account, maskedPhone, passwordSet, onDismiss, onSaved, onReload }: {
  visible: boolean;
  account: string;
  maskedPhone: string;
  passwordSet: boolean;
  onDismiss: () => void;
  onSaved: (passwordSetAt?: string) => void;
  onReload: () => void;
}) {
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [expiresAt, setExpiresAt] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState<'sending' | 'saving'>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const locked = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setOtp('');
    setPassword('');
    setRepeated('');
    setOtpSent(false);
    setExpiresAt(0);
    setRetryAt(0);
    setBusy(undefined);
    setNotice('');
    setError('');
  }, [visible]);

  useEffect(() => {
    if (!visible || (!retryAt && !expiresAt)) return;
    if (Math.max(retryAt, expiresAt) <= Date.now()) return;
    const timer = window.setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick >= Math.max(retryAt, expiresAt)) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [visible, expiresAt, retryAt]);

  if (!visible) return null;

  const retryIn = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const codeActive = expiresAt > now;
  const canSave = codeActive && /^[0-9]{6}$/.test(otp) && password.length > 0
    && repeated === password && !busy;

  async function sendCode() {
    if (locked.current || Date.now() < retryAt) return;
    locked.current = true;
    setBusy('sending');
    setNotice('');
    setError('');
    try {
      const data = await accountApi.requestPasswordOtp(account);
      const started = Date.now();
      setNow(started);
      setOtp('');
      setOtpSent(true);
      setExpiresAt(started + data.expires_in * 1000);
      setRetryAt(started + data.retry_after_seconds * 1000);
      setNotice('Kode diminta melalui WhatsApp ' + maskedPhone + '.');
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
    if (locked.current || !canSave) return;
    locked.current = true;
    setBusy('saving');
    setNotice('');
    setError('');
    try {
      const data = await accountApi.savePassword(account, otp, password);
      onSaved(data.password_set_at);
    } catch (failure) {
      if (statusUncertain(failure)) {
        onReload();
        setOtp('');
        setPassword('');
        setRepeated('');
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

  return (
    <div className="sheet-overlay" role="presentation" onClick={onDismiss}>
      <section className="password-sheet" role="dialog" aria-modal="true" aria-labelledby="password-sheet-title"
        onClick={event => event.stopPropagation()}>
        <span className="sheet-handle" aria-hidden="true" />
        <div className="modal-heading">
          <div>
            <h2 id="password-sheet-title">{passwordSet ? 'Ubah Kata Sandi' : 'Buat Kata Sandi'}</h2>
            <p className="muted">Konfirmasi melalui WhatsApp {maskedPhone}.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onDismiss}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <form className="form" onSubmit={save}>
          <span className="step-label">1. Kode OTP via WhatsApp ke {maskedPhone}</span>
          <button className={otpSent ? 'secondary' : 'primary'} type="button"
            disabled={!!busy || retryIn > 0} onClick={() => void sendCode()}>
            {busy === 'sending' ? 'Meminta kode…' : retryIn > 0 ? `Kirim ulang (${retryIn} dtk)` : otpSent ? 'Kirim Ulang Kode' : 'Kirim Kode OTP'}
          </button>
          {notice && <p className="step-note" role="status">{notice}</p>}

          <label htmlFor="password-otp" className="step-label">2. Masukkan kode OTP</label>
          <input id="password-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
            maxLength={6} placeholder="6 digit" required value={otp} disabled={!!busy || !otpSent}
            onChange={event => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} />

          <label htmlFor="new-password" className="step-label">3. Kata sandi baru</label>
          <input id="new-password" autoComplete="new-password" type="password" required
            value={password} disabled={!!busy || !otpSent}
            onChange={event => setPassword(event.target.value)} />

          <label htmlFor="repeat-password" className="step-label">4. Ulangi kata sandi</label>
          <input id="repeat-password" autoComplete="new-password" type="password" required
            value={repeated} disabled={!!busy || !otpSent}
            onChange={event => setRepeated(event.target.value)} />
          {repeated.length > 0 && repeated !== password && (
            <p className="field-error">Kata sandi tidak sama.</p>
          )}
          <p className="muted password-hint">
            Sandi ini alternatif masuk selain OTP. Perangkat lain akan diminta masuk ulang setelah sandi diubah.
          </p>
          {otpSent && !codeActive && expiresAt > 0 && (
            <p className="field-error">Kode sudah kedaluwarsa. Minta kode baru.</p>
          )}
          {error && <p className="alert" role="alert">{error}</p>}
          <div className="field-actions modal-actions">
            <button type="button" className="secondary" disabled={!!busy} onClick={onDismiss}>Batal</button>
            <button type="submit" className="primary" disabled={!canSave}>
              {busy === 'saving' ? 'Menyimpan…' : 'Simpan'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
