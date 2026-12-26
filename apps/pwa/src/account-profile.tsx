import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, api } from './api.ts';
import type { PeriodInfo, PushConfig } from './api.ts';
import { accountApi } from './account-api.ts';
import type { BranchSubmissionSummary, DeviceSession, PasswordStatus } from './account-api.ts';
import { failureMessage, roleNames, rupiah, time } from './domain.ts';
import type { PwaUser } from './domain.ts';
import { navigateTo } from './navigation.ts';
import { officeApi } from './office-api.ts';
import { PasswordSheet } from './password-sheet.tsx';
import { PeriodChip } from './period-chip.tsx';
import { formatPeriod } from './period-controls.tsx';
import { InstallGuide } from './pwa-controls.tsx';
import { disablePush, enablePush, readPushDeviceState } from './push.ts';
import type { PushDeviceState } from './push.ts';

function statusUncertain(failure: unknown) {
  return failure instanceof ApiError && (failure.status === 0 || failure.status >= 500);
}

function PasswordPanel({ account, onChanged }: { account: string; onChanged: () => void }) {
  const [status, setStatus] = useState<PasswordStatus>();
  const [revision, setRevision] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');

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

  return (
    <section className="panel" aria-labelledby="password-title">
      <h2 id="password-title">Kata sandi</h2>
      {notice && <p className="notice" role="status">{notice}</p>}
      {loadError && (
        <>
          <p className="alert" role="alert">{loadError}</p>
          <button className="secondary" type="button" onClick={() => setRevision(value => value + 1)}>Muat ulang</button>
        </>
      )}
      {!status && !loadError && <p className="muted" role="status">Memuat status kata sandi…</p>}
      {status && (
        <div className="field-actions">
          {status.password_set_at && (
            <p className="muted">
              Terakhir disimpan {Number.isFinite(Date.parse(status.password_set_at))
                ? time.format(Date.parse(status.password_set_at)) : 'waktu tidak diketahui'}
            </p>
          )}
          {status.masked_phone ? (
            <button className="secondary" type="button" onClick={() => { setNotice(''); setSheetOpen(true); }}>
              {status.password_set ? 'Ubah kata sandi' : 'Buat kata sandi'}
            </button>
          ) : <p className="muted">Nomor WhatsApp akun belum tersedia untuk konfirmasi OTP.</p>}
        </div>
      )}
      {sheetOpen && status?.masked_phone && (
        <PasswordSheet visible account={account} maskedPhone={status.masked_phone} passwordSet={status.password_set}
          onDismiss={() => setSheetOpen(false)}
          onSaved={passwordSetAt => {
            setStatus(current => current
              ? { ...current, password_set: true, password_set_at: passwordSetAt ?? current.password_set_at }
              : current);
            setSheetOpen(false);
            setNotice('Kata sandi tersimpan.');
            onChanged();
          }}
          onReload={() => { setRevision(value => value + 1); onChanged(); }} />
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
                  <small>Terakhir aktif {Number.isFinite(Date.parse(session.last_used_at)) ? time.format(Date.parse(session.last_used_at)) : 'waktu tidak diketahui'}</small>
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

function PushNotificationsPanel({ account, offline }: { account: string; offline: boolean }) {
  const [config, setConfig] = useState<PushConfig>();
  const [device, setDevice] = useState<PushDeviceState>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (offline) return;
    let active = true;
    setConfig(undefined);
    setDevice(undefined);
    setLoadError('');
    void Promise.all([api.pushConfig(account), readPushDeviceState()])
      .then(([nextConfig, nextDevice]) => {
        if (!active) return;
        setConfig(nextConfig);
        setDevice(nextDevice);
      })
      .catch(failure => {
        if (active) setLoadError(failureMessage(failure));
      });
    return () => { active = false; };
  }, [account, offline, revision]);

  async function enable() {
    if (!config || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await enablePush(account, config);
      if (result.status === 'subscribed') {
        setNotice('Notifikasi aktif di perangkat ini.');
        setRevision(value => value + 1);
      } else if (result.status === 'denied') {
        setError('Izin notifikasi ditolak. Izinkan lewat pengaturan browser atau perangkat.');
      } else if (result.status === 'ios-install-required') {
        setError('Pasang Lazisnu ke Layar Utama terlebih dahulu agar notifikasi dapat aktif di iPhone.');
      } else if (result.status === 'server-disabled') {
        setError('Server belum mengaktifkan pengirim notifikasi.');
      } else {
        setError('Browser ini belum mendukung notifikasi perangkat.');
      }
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const result = await disablePush(account);
      if (!result.removed) {
        setNotice('Perangkat ini memang belum berlangganan notifikasi.');
      } else if (result.serverSynced) {
        setNotice('Notifikasi dimatikan di perangkat ini.');
      } else {
        setNotice('Notifikasi dimatikan di perangkat ini; server belum terkonfirmasi.');
      }
      setRevision(value => value + 1);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel profile-push" aria-labelledby="profile-push-title">
      <h2 id="profile-push-title">Notifikasi Perangkat</h2>
      {offline ? (
        <p className="muted">Sambungkan internet untuk mengatur notifikasi perangkat.</p>
      ) : loadError ? (
        <>
          <p className="alert" role="alert">{loadError}</p>
          <button className="secondary" type="button" onClick={() => setRevision(value => value + 1)}>Muat ulang</button>
        </>
      ) : !config || !device ? (
        <p className="muted" role="status">Memuat status notifikasi…</p>
      ) : !config.enabled ? (
        <p className="muted">Notifikasi belum tersedia karena server belum mengisi kunci pengirim.</p>
      ) : device.support === 'ios-install-required' ? (
        <p className="muted">
          Notifikasi di iPhone/iPad hanya dapat aktif setelah Lazisnu dipasang ke Layar Utama
          (Safari → Bagikan → Tambah ke Layar Utama), lalu buka dari ikon tersebut.
        </p>
      ) : device.support === 'unsupported' ? (
        <p className="muted">Browser ini belum mendukung notifikasi sistem. Gunakan Safari iOS dari Layar Utama atau Chrome/Edge terbaru.</p>
      ) : device.permission === 'denied' ? (
        <p className="muted">Izin notifikasi diblokir. Izinkan notifikasi untuk situs ini lewat pengaturan browser/perangkat.</p>
      ) : device.subscribed ? (
        <>
          <p className="notice" role="status">Notifikasi aktif di perangkat ini.</p>
          <div className="profile-push-actions">
            <button className="secondary" type="button" disabled={busy} onClick={() => void disable()}>
              {busy ? 'Memproses…' : 'Matikan Notifikasi'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            Aktifkan untuk menerima pemberitahuan tugas, persetujuan draf, dan berita acara di perangkat ini.
            Isi pemberitahuan bersifat umum; rinciannya dibuka di aplikasi.
          </p>
          <div className="profile-push-actions">
            <button className="primary" type="button" disabled={busy} onClick={() => void enable()}>
              {busy ? 'Memproses…' : 'Aktifkan Notifikasi'}
            </button>
          </div>
        </>
      )}
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
    </section>
  );
}

function InfoRow({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="profile-info-row">
      <span className="profile-info-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d={icon} />
        </svg>
      </span>
      <span className="profile-info-label">{label}</span>
      <strong className="profile-info-value">{value}</strong>
    </div>
  );
}

function ManagerBaSection({ account, offline }: { account: string; offline: boolean }) {
  const [rows, setRows] = useState<BranchSubmissionSummary[]>([]);
  const [period, setPeriod] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busyId, setBusyId] = useState<string>();
  const [pdfReady, setPdfReady] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (offline) return;
    let active = true;
    setLoading(true);
    setError('');
    void api.displayPeriod(account).then(activePeriod => {
      if (active) setPeriod(activePeriod);
      return accountApi.getBranchSubmissions(account, activePeriod);
    }).then(items => {
      if (active) setRows(items);
    }).catch(failure => {
      if (active) setError(failureMessage(failure));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [account, offline, revision]);

  async function generateBa(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError('');
    try {
      await officeApi.generateBranchBaPdf(account, id);
      setPdfReady(current => ({ ...current, [id]: true }));
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  async function downloadBa(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError('');
    try {
      const data = await officeApi.branchBaPdf(account, id);
      const url = new URL(data.download_url);
      if (url.protocol !== 'https:') throw new Error('Alamat unduhan PDF tidak valid.');
      window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusyId(undefined);
    }
  }

  return (
    <section className="panel profile-ba-section" aria-labelledby="profile-ba-title">
      <div className="section-title setoran-heading">
        <div>
          <h2 id="profile-ba-title">Berita Acara</h2>
          {period && <p>{formatPeriod(period)}</p>}
        </div>
        <button className="secondary" type="button" disabled={loading || offline} onClick={() => setRevision(value => value + 1)}>
          Muat ulang
        </button>
      </div>
      {offline && <p className="muted">Sambungkan internet untuk memuat Berita Acara ranting.</p>}
      {loading && <p className="muted" role="status">Memuat Berita Acara…</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {!loading && !error && !rows.length && <p className="muted">Belum ada setoran ranting pada periode berjalan.</p>}
      <ul className="task-list">
        {rows.map(row => {
          const final = row.status === 'FINAL' || row.status === 'FINAL_NOL';
          const ready = Boolean(row.pdf_url) || Boolean(pdfReady[row.id]);
          const rowPeriod = row.period || period;
          const periodLabel = rowPeriod ? formatPeriod(rowPeriod) : 'Periode berjalan';
          return (
            <li className="history-item-card profile-ba-card" key={row.id}>
              <div className="history-card-top">
                <strong>{row.branch_name || periodLabel}</strong>
                <span className={'status ' + (final ? 'synced' : 'queued')}>
                  {final ? 'Sudah diterbitkan' : 'Belum diterbitkan'}
                </span>
              </div>
              <p className="muted">
                {periodLabel} · {rupiah.format(row.total_amount)}{row.ba_number ? ' · ' + row.ba_number : ''}
              </p>
              {!final ? (
                <p className="profile-ba-warn">Belum sah — masih menunggu kedua tanda tangan.</p>
              ) : (
                <div className="profile-ba-actions">
                  <button type="button" className="secondary" disabled={busyId === row.id}
                    onClick={() => void generateBa(row.id)}>
                    {busyId === row.id ? 'Menyiapkan…' : 'Generate PDF'}
                  </button>
                  <button type="button" className="secondary" disabled={busyId === row.id || !ready}
                    onClick={() => void downloadBa(row.id)}>Unduh PDF</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function AccountProfile({ user, offline, onFinishPeriod, period, finishDisabled, onLogout, banner }: {
  user: PwaUser; offline: boolean; onFinishPeriod?: () => void; period?: string;
  finishDisabled?: boolean; onLogout?: () => void; banner?: ReactNode;
}) {
  const [changed, setChanged] = useState(0);
  const [periodInfo, setPeriodInfo] = useState<PeriodInfo>();
  const [maskedPhone, setMaskedPhone] = useState<string | null>(null);
  const [advancedVisible, setAdvancedVisible] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMessage, setUpdateMessage] = useState('');
  const isAr = user.role === 'ADMIN_RANTING';
  const isAk = user.role === 'ADMIN_KECAMATAN';
  // Batch 9: SK (Keuangan) juga membaca + menerbitkan/mengunduh BA ranting dari Profil.
  const isFinance = user.role === 'STAF_KEUANGAN';
  // Batch 10: daftar BA ranting Admin Ranting hidup di tab Rekap (mengikuti mobile
  // Batch 7); Profil hanya menyimpan tautan. AK tetap memakai daftar BA di Profil.
  const webauthnAvailable = typeof window !== 'undefined'
    && 'PublicKeyCredential' in window && !!navigator.credentials;
  const initials = user.full_name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map(part => part[0]).join('').toUpperCase() || 'P';

  useEffect(() => {
    if (offline) {
      setPeriodInfo(undefined);
      return;
    }
    let active = true;
    void api.periodInfo(user.id, period).then(info => {
      if (active) setPeriodInfo(info);
    }).catch(() => {
      if (active) setPeriodInfo(undefined);
    });
    return () => { active = false; };
  }, [user.id, offline, period]);

  useEffect(() => {
    if (user.role !== 'PETUGAS' || offline) return;
    let active = true;
    void accountApi.passwordStatus(user.id).then(status => {
      if (active) setMaskedPhone(status.masked_phone);
    }).catch(() => {
      if (active) setMaskedPhone(null);
    });
    return () => { active = false; };
  }, [user.id, user.role, offline, changed]);

  async function checkUpdates() {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateMessage('');
    try {
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration) {
          await registration.update();
          const waiting = registration.waiting || registration.installing;
          if (waiting) {
            setUpdateMessage('Pembaruan tersedia. Muat ulang aplikasi untuk menerapkannya.');
            return;
          }
        }
      }
      setUpdateMessage('Aplikasi sudah versi terbaru.');
    } catch {
      setUpdateMessage('Gagal memeriksa pembaruan. Coba lagi saat terhubung.');
    } finally {
      setCheckingUpdate(false);
    }
  }

  return (
    <div className="office-stack profile-page">
      <header className="profile-hero">
        <h1 id="profile-title">Profil {roleNames[user.role]}</h1>
        <span className="profile-avatar" aria-hidden="true">{initials}</span>
        <strong className="profile-name">{user.full_name}</strong>
        <span className="profile-role">{roleNames[user.role]}</span>
        <div className="profile-period-chip"><PeriodChip info={periodInfo} onDark /></div>
      </header>

      {banner}

      <section className="panel profile-info-card" aria-labelledby="profile-info-title">
        <h2 id="profile-info-title">Informasi akun</h2>
        <InfoRow icon="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-7 2-7 4v1h14v-1c0-2-3-4-7-4z"
          label="Nama lengkap" value={user.full_name} />
        <InfoRow icon="M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z"
          label="Nomor handphone" value={maskedPhone || 'Belum tersedia dari sesi'} />
        <InfoRow icon="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"
          label="Nama ranting" value={user.branch_name || 'Belum tersedia'} />
        <InfoRow icon="M4 6h16v12H4zM8 10h8m-8 4h5"
          label="Peran akun" value={roleNames[user.role]} />
      </section>

      {isAr && (
        <section className="panel" aria-labelledby="profile-ba-title">
          <h2 id="profile-ba-title">Berita Acara</h2>
          <button type="button" className="dashboard-link-card" onClick={() => navigateTo('rekap')}>
            <span className="dashboard-link-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                <path d="M14 3v5h5M8 13h8m-8 4h8" />
              </svg>
            </span>
            <span className="dashboard-link-text">
              <strong>Berita Acara ranting</strong>
              <small>Lihat daftar, baca, dan unduh PDF di tab Rekap.</small>
            </span>
            <svg className="dashboard-link-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </section>
      )}
      {(isAk || isFinance) && <ManagerBaSection account={user.id} offline={offline} />}

      <section className="panel profile-biometric" aria-labelledby="profile-biometric-title">
        <h2 id="profile-biometric-title">Keamanan Biometrik</h2>
        <div className="profile-biometric-row">
          <span className="profile-info-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 11a3 3 0 0 0-3 3c0 2.5 1 4.5 2 6M12 7a7 7 0 0 0-7 7c0 2 .4 4 1.2 5.5M12 7a7 7 0 0 1 7 7c0 2-.4 4-1.2 5.5M12 11a3 3 0 0 1 3 3c0 2.5-1 4.5-2 6" />
            </svg>
          </span>
          <div>
            <strong>Passkey / WebAuthn</strong>
            <p className="muted">
              {webauthnAvailable
                ? 'Perangkat ini mendukung WebAuthn/passkey, tetapi pendaftaran passkey belum diaktifkan karena server belum menyediakan endpoint verifikasi WebAuthn. Gunakan kata sandi atau OTP WhatsApp.'
                : 'Browser ini tidak mendukung WebAuthn/passkey. Gunakan kata sandi atau OTP WhatsApp.'}
            </p>
          </div>
        </div>
      </section>

      <PushNotificationsPanel account={user.id} offline={offline} />

      <div className="security-notice">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
        <p>Akun ini digunakan untuk mencatat penjemputan. Jangan berikan akses kepada orang lain.</p>
      </div>

      {user.role === 'PETUGAS' && (
        offline ? null : <PasswordPanel account={user.id} onChanged={() => setChanged(value => value + 1)} />
      )}
      {offline ? (
        <p className="notice">Sambungkan internet untuk mengelola kata sandi dan sesi perangkat.</p>
      ) : (
        <SessionsPanel account={user.id} changed={changed} />
      )}

      <section className="panel danger-area">
        <button type="button" className="danger-toggle" aria-expanded={advancedVisible}
          onClick={() => setAdvancedVisible(value => !value)}>
          <span>Danger Area</span>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
            style={{ transform: advancedVisible ? 'rotate(90deg)' : undefined }}>
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
        {advancedVisible && (
          <div className="danger-content">
            {onFinishPeriod && period && (
              <div className="danger-complete-period">
                <p className="muted">
                  Selesai Periode {period} mencakup tugas Aktif periode ini dan sebelumnya.
                  Antrean perangkat lain yang masih offline tidak terlihat di sini.
                </p>
                <button className="secondary danger-action" type="button" disabled={finishDisabled}
                  onClick={onFinishPeriod}>Selesai Periode</button>
              </div>
            )}
            {onLogout && (
              <button className="danger-outline" type="button" onClick={onLogout}>Keluar dari Akun</button>
            )}
          </div>
        )}
      </section>

      <div className="profile-version-row">
        <span>Lazisnu Collector • Versi {__APP_VERSION__}</span>
        <button className="link" type="button" disabled={checkingUpdate || offline}
          onClick={() => void checkUpdates()}>
          {checkingUpdate ? 'Memeriksa…' : 'Periksa Pembaruan'}
        </button>
      </div>
      {updateMessage && <p className="notice" role="status">{updateMessage}</p>}

      <InstallGuide />
    </div>
  );
}
