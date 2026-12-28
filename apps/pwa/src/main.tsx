import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { FormEvent } from 'react';
import { ApiError, api, connectionFailed, withFieldLock } from './api.ts';
import { StalePeriodBar, StackHeader } from './app-header.tsx';
import { Login } from './auth.tsx';
import { canRestoreOffline, failureMessage as message, isQr, parseNominal, roleNames, rupiah, skipBlocksTask, time, validCollectionNominal } from './domain.ts';
import type { CollectionEntry, Condition, CorrectionEntry, PwaUser, SkipEntry, SkipReason, SyncTarget, Task, UncollectedHistoryItem, VisitEntry, VisitOutcome, Workspace } from './domain.ts';
import { Scanner } from './scanner.tsx';
import { ScanResultCard } from './scan-result-card.tsx';
import { KalengInfoCard } from './kaleng-info-card.tsx';
import { SkipReasonSheet } from './skip-reason-sheet.tsx';
import { StatusBadge } from './status-badge.tsx';
import type { StatusTone } from './status-badge.tsx';
import { SyncBanner } from './sync-banner.tsx';
import type { SyncBannerStatus } from './sync-banner.tsx';
import { SyncIssuesSheet, SyncStatusModal } from './sync-modals.tsx';
import { CollectionHistory } from './history.tsx';
import { DashboardPage, RangePage } from './dashboard.tsx';
import { TaskDetail } from './field-tasks.tsx';
import { SyncRecovery } from './sync-recovery.tsx';
import { fieldPages, fieldTab, navigateTo, pageForRole, useRequestedPage } from './navigation.ts';
import type { FieldTab, PwaPage } from './navigation.ts';
import { UpdateNotice, usePwaUpdate } from './pwa-controls.tsx';
import { storage } from './storage.ts';
import { SetoranPage } from './setoran.tsx';
import { AccountProfile } from './account-profile.tsx';
import { ApprovalPage } from './approvals.tsx';
import { AdminRecapPage } from './admin-recap.tsx';
import { PageBoundary } from './page-boundary.tsx';
import {
  consumeNotificationLaunch,
  notificationDestination,
  notificationPayloadFrom,
  releasePushSubscription,
  syncPushSubscription,
} from './push.ts';
import type { NotificationPayload } from './push.ts';
import './styles.css';

const markerKey = 'lazisnu.pwa.petugas';
const logoutKey = 'lazisnu.pwa.logout';
const logoutAccountKey = 'lazisnu.pwa.logout.account';
type Session = { user: PwaUser; verifiedAt: number };
const tabs = Object.keys(fieldPages) as FieldTab[];
const taskDateLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
const QR_ERROR_MESSAGES: Record<string, string> = {
  QR_INVALID: 'Kode QR tidak valid. Periksa kembali kode kaleng.',
  CAN_NOT_FOUND: 'Kaleng dengan kode ini belum terdaftar.',
  CAN_RETURNED: 'Kaleng ini sudah ditandai dikembalikan dan menunggu penerimaan admin.',
  QR_NOT_ASSIGNED: 'Kaleng ini belum ditugaskan kepada Anda untuk periode berjalan.',
  QR_ALREADY_SUBMITTED: 'Tugas untuk kaleng ini sudah diselesaikan pada periode berjalan.',
  QR_WRONG_PERIOD: 'Kaleng ini bukan bagian dari periode tugas yang aktif.',
  QR_PERIOD_CLOSED: 'Periode tugas kaleng ini sudah ditutup.',
  NETWORK_ERROR: 'Koneksi bermasalah saat memeriksa kode QR. Coba lagi saat terhubung.',
};

function qrErrorMessage(failure: unknown) {
  if (failure instanceof ApiError && failure.code && QR_ERROR_MESSAGES[failure.code]) {
    return QR_ERROR_MESSAGES[failure.code];
  }
  return message(failure);
}

function formatTaskDate(value?: string | null) {
  if (!value) return '';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? taskDateLabel.format(parsed) : '';
}

function storedSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(markerKey) ?? 'null') as Session | null;
    if (!saved?.user.id) return null;
    // Older local sessions were restricted to the petugas role.
    if (!saved.user.role) return { ...saved, user: { ...saved.user, role: 'PETUGAS' } };
    return Object.hasOwn(roleNames, saved.user.role) ? saved : null;
  } catch {
    return null;
  }
}

function recordSession(user: PwaUser): Session {
  const session = { user, verifiedAt: Date.now() };
  localStorage.setItem(markerKey, JSON.stringify(session));
  return session;
}

let endingSession: Promise<void> | undefined;

function finishLogout(): Promise<void> {
  if (endingSession) return endingSession;
  const finish = async () => {
    if (!localStorage.getItem(logoutKey)) return;
    const logoutAccount = localStorage.getItem(logoutAccountKey);
    if (logoutAccount) {
      try {
        await releasePushSubscription(logoutAccount);
      } catch {
        // Pelepasan notifikasi tidak boleh menahan keluar dari akun.
      }
      localStorage.removeItem(logoutAccountKey);
    }
    await api.logout();
    localStorage.removeItem(logoutKey);
  };
  const run = navigator.locks ? navigator.locks.request('lazisnu-session', finish) : finish();
  endingSession = run.then(() => undefined).finally(() => { endingSession = undefined; });
  return endingSession;
}

function useNotificationNavigation(user: PwaUser | null) {
  const [pending, setPending] = useState<NotificationPayload | null>(() => consumeNotificationLaunch());
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin && event.origin !== window.location.origin) return;
      if (event.data?.type !== 'NOTIFICATION_OPEN') return;
      const payload = notificationPayloadFrom(event.data);
      if (payload) setPending(payload);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => {
    if (!pending || !user) return;
    const target = notificationDestination(pending, user.role, user.id);
    setPending(null);
    if (target) navigateTo(target);
    else if (pending.recipient_user_id !== user.id) navigateTo(pageForRole(user.role));
  }, [pending, user]);
}

function OfficeApp({ user, page, onLogout }: { user: PwaUser; page: PwaPage; onLogout: () => void }) {
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const home = pageForRole(user.role);
  const label: TabIconKey = home === 'persetujuan' ? 'Setujui' : home === 'rekap' ? 'Rekap' : 'Laporan';
  return <div className="field-app">
    <PageBoundary key={page}>
      {page === 'profil' ? <AccountProfile user={user} offline={offline} onLogout={onLogout} />
        : page === 'persetujuan' ? <ApprovalPage account={user.id} offline={offline} role={user.role} />
        : user.role === 'STAF_KEUANGAN' ? <SetoranPage user={user} offline={offline} />
        : user.role === 'STAF_PENGUMPULAN' ? <ApprovalPage account={user.id} offline={offline} role={user.role} />
        : <AdminRecapPage account={user.id} district={user.role === 'ADMIN_KECAMATAN'} offline={offline} />}
    </PageBoundary>
    <nav className="floating-tab-wrap" aria-label="Navigasi akun">
      <div className="floating-tab-bar office-nav">
        <button type="button" aria-current={page === home ? 'page' : undefined} onClick={() => navigateTo(home)}>
          <Icon name={label} size={24} /><span className="tab-label">{label}</span>
        </button>
        {user.role === 'STAF_KEUANGAN' && (
          <button type="button" aria-current={page === 'persetujuan' ? 'page' : undefined} onClick={() => navigateTo('persetujuan')}>
            <Icon name="Setujui" size={24} /><span className="tab-label">Draft</span>
          </button>
        )}
        <button type="button" aria-current={page === 'profil' ? 'page' : undefined} onClick={() => navigateTo('profil')}>
          <Icon name="Profil" size={24} /><span className="tab-label">Profil</span>
        </button>
      </div>
    </nav>
  </div>;
}

type TabIconKey = FieldTab | 'Profil' | 'Setujui' | 'Laporan' | 'Rekap';
const TAB_ICONS: Record<TabIconKey, readonly string[]> = {
  Beranda: ['M3 11l9-7 9 7', 'M5 10v10h5v-6h4v6h5V10'],
  Tugas: ['M8 5H5v16h14V5h-3', 'M9 3h6v4H9z', 'M8 12h8m-8 4h8'],
  Scan: ['M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5', 'M3 12h18'],
  Riwayat: ['M3 12a9 9 0 1 1 2.6 6.4M3 8v4h4m5-5v5l3 2'],
  Setoran: ['M5 4h14v16l-3-2-4 2-4-2-3 2z', 'M8 8h8m-8 4h8'],
  Profil: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-7 2-7 4v1h14v-1c0-2-3-4-7-4z'],
  Setujui: ['M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2', 'M9 4h6v3H9z', 'M9 13l2 2 4-4'],
  Laporan: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 12h5m-5 4h5'],
  Rekap: ['M4 20V10h4v10H4zm6 0V4h4v16h-4zm6 0v-7h4v7h-4z'],
};

function Icon({ name, size = 22 }: { name: TabIconKey; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {TAB_ICONS[name].map(path => <path key={path} d={path} />)}
  </svg>;
}

function TaskSearchBar({ value, onChange, onClear }: {
  value: string; onChange: (value: string) => void; onClear: () => void;
}) {
  return (
    <div className="task-list-controls task-search">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <input type="search" placeholder="Cari nama, alamat, atau RT/RW..." aria-label="Cari tugas"
        value={value} onChange={event => onChange(event.target.value)} autoCapitalize="none" autoCorrect="off" />
      {value.length > 0 && (
        <button type="button" className="search-clear" aria-label="Bersihkan pencarian" onClick={onClear}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M9 9l6 6m0-6l-6 6" />
          </svg>
        </button>
      )}
    </div>
  );
}

function TaskItem({ item, busy, onCopy, onPress }: {
  item: Task; busy?: boolean; onCopy: (code: string) => void; onPress: () => void;
}) {
  const badge: { label: string; tone: StatusTone } = item.condition === 'DIKEMBALIKAN' || item.status === 'DIKEMBALIKAN'
    ? { label: 'Nonaktif', tone: 'offline' }
    : item.kind === 'VISIT' || item.condition === 'NON_AKTIF'
      ? { label: 'Masa jeda', tone: 'warning' }
      : item.status === 'UNCOLLECTED'
        ? { label: 'Terlewat', tone: 'warning' }
        : item.status === 'COMPLETED'
          ? { label: 'Selesai', tone: 'success' }
          : { label: 'Belum', tone: 'pending' };
  const addressParts = [item.owner_address, item.dukuh_name];
  if (item.rt || item.rw) {
    addressParts.push([item.rt && `RT ${item.rt}`, item.rw && `RW ${item.rw}`].filter(Boolean).join(' / '));
  }
  const address = addressParts.map(part => (part || '').trim()).filter(Boolean).join(' · ') || 'Alamat belum tersedia';
  const lastCollection = item.last_collection;
  const lastVisit = !lastCollection ? formatTaskDate(item.last_visit) : '';
  return (
    <article className="task-item task-item-card">
      <div className="task-item-head">
        <button type="button" className="task-item-main" disabled={busy} onClick={onPress}>
          <strong>{item.owner_name}</strong>
          <small>{address}</small>
        </button>
        <StatusBadge tone={badge.tone} label={badge.label} />
      </div>
      <div className="task-item-meta">
        <button type="button" className="qr-chip" aria-label={`Salin kode QR ${item.owner_name}`}
          onClick={() => onCopy(item.qr_code)}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z" />
          </svg>
          <span>{item.qr_code}</span>
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15V5a2 2 0 0 1 2-2h8" />
          </svg>
        </button>
        <span className="period-chip">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M8 3v4m8-4v4M3 10h18" />
          </svg>
          {item.period}
        </span>
      </div>
      {lastCollection ? (
        <p className="last-collection">
          <span>Penjemputan terakhir</span>
          <strong>{rupiah.format(lastCollection.nominal)}{formatTaskDate(lastCollection.date) ? ` · ${formatTaskDate(lastCollection.date)}` : ''}</strong>
        </p>
      ) : lastVisit ? (
        <p className="last-collection">
          <span>Kunjungan terakhir</span>
          <strong>{lastVisit}</strong>
        </p>
      ) : null}
      {badge.label === 'Terlewat' && (
        <p className="uncollected-badge">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5m0 3h.01" />
          </svg>
          Terlewat
        </p>
      )}
    </article>
  );
}

function CollectionForm({ task, onBack, onSave }: {
  task: Task; onBack: () => void;
  onSave: (nominal: number, condition: Condition, outcome: 'BERISI' | 'KOSONG') => Promise<void>;
}) {
  const visit = task.kind === 'VISIT';
  const [nominal, setNominal] = useState('');
  const [condition, setCondition] = useState<Condition>(task.physical_condition);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ outcome: 'BERISI' | 'KOSONG'; nominal: number }>();
  const confirmEmpty = confirm?.outcome === 'KOSONG';
  const [error, setError] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const amount = parseNominal(nominal);
    if (amount === null || !validCollectionNominal(amount, visit)) {
      setError(visit && amount === 0 ? 'Nominal kaleng isi harus lebih dari Rp0.' : 'Masukkan nominal rupiah maksimal Rp10 juta.');
      return;
    }
    setError('');
    setConfirm(amount === 0 ? { outcome: 'KOSONG', nominal: 0 } : { outcome: 'BERISI', nominal: amount });
  }

  async function save(amount: number, outcome: 'BERISI' | 'KOSONG') {
    setSaving(true);
    setError('');
    try {
      await onSave(amount, condition, outcome);
    } catch (failure) {
      setError(message(failure));
      setSaving(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="collection-title">
      <StackHeader title={visit ? 'Catat kaleng isi' : 'Catat penjemputan'} titleId="collection-title" disabled={saving} onBack={onBack} />
      <KalengInfoCard task={task} showPeriod />
      <form className="form" onSubmit={submit}>
        <label htmlFor="nominal">Nominal (Rp)</label>
        <input id="nominal" type="text" inputMode="numeric" pattern="[0-9]+" required
          value={nominal} onChange={event => { setNominal(event.target.value); setError(''); }}
          maxLength={16} placeholder="0" disabled={saving} />
        <div className="collection-actions">
          <button className="secondary" type="button" disabled={saving}
            onClick={() => { setError(''); setConfirm({ outcome: 'KOSONG', nominal: 0 }); }}>Kosong</button>
          <button className="primary" type="submit" disabled={saving}>
            {saving ? 'Menyimpan…' : 'Simpan Penjemputan'}
          </button>
        </div>
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
      {confirm && (
        <div className="confirm-backdrop" role="presentation" onClick={() => !saving && setConfirm(undefined)}>
          <section className="confirm-card" role="dialog" aria-modal="true" aria-labelledby="confirm-title"
            onClick={event => event.stopPropagation()}>
            <h2 id="confirm-title">{confirmEmpty ? 'Konfirmasi Kaleng Kosong' : 'Konfirmasi Penjemputan'}</h2>
            <p className="muted">
              {confirmEmpty
                ? 'Periksa kondisi fisik kaleng sebelum menyimpan hasil kosong.'
                : `Pastikan nominal ${rupiah.format(confirm.nominal)} dan kondisi fisik kaleng sudah benar.`}
            </p>
            <p className="confirm-label" id="confirm-condition-label">Kondisi fisik kaleng</p>
            <div className="condition-segment" role="radiogroup" aria-labelledby="confirm-condition-label">
              {([['BAIK', 'Aktif'], ['RUSAK', 'Rusak'], ['HILANG', 'Hilang']] as const).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={condition === value}
                  className={condition === value ? 'active' : undefined} disabled={saving}
                  onClick={() => setCondition(value)}>{label}</button>
              ))}
            </div>
            <div className="field-actions confirm-actions">
              <button type="button" className="secondary" disabled={saving} onClick={() => setConfirm(undefined)}>Batal</button>
              <button type="button" className="primary" disabled={saving}
                onClick={() => void save(confirm.nominal, confirm.outcome)}>
                {saving ? 'Menyimpan…' : 'Konfirmasi & Simpan'}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function FieldApp({ session, page, onSignOut, onVerify, initiallyOffline }: {
  session: Session; page: PwaPage; onSignOut: (notice?: string) => void;
  onVerify: (user: PwaUser) => void; initiallyOffline: boolean;
}) {
  const { user } = session;
  const tab = fieldTab(page);
  const [profileOpen, setProfileOpen] = useState(page === 'profil');
  const [periodSynced, setPeriodSynced] = useState(false);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [entries, setEntries] = useState<CollectionEntry[]>([]);
  const [visits, setVisits] = useState<VisitEntry[]>([]);
  const [skips, setSkips] = useState<SkipEntry[]>([]);
  const [corrections, setCorrections] = useState<CorrectionEntry[]>([]);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncIssuesOpen, setSyncIssuesOpen] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [showRange, setShowRange] = useState(false);
  const [search, setSearch] = useState('');
  const [taskOrder, setTaskOrder] = useState<{ period: string; ids: string[] }>();
  const [ordering, setOrdering] = useState(false);
  const [moving, setMoving] = useState(false);
  const [task, setTask] = useState<Task>();
  const [collecting, setCollecting] = useState(false);
  const [scanResult, setScanResult] = useState<Task>();
  const [scanSkipTarget, setScanSkipTarget] = useState<Task>();
  const [savedCollection, setSavedCollection] = useState<{ task: Task; outcome: 'BERISI' | 'KOSONG'; nominal: number }>();
  const [taskLimit, setTaskLimit] = useState(20);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState(false);
  const [changingTasks, setChangingTasks] = useState(false);
  const changingTasksLock = useRef(false);
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(initiallyOffline);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const syncLock = useRef(false);
  const syncRequested = useRef(false);
  const saveLock = useRef(false);
  const scanLock = useRef(false);
  const mounted = useRef(false);
  const account = user.id;
  const period = workspace?.period;

  function setTab(next: FieldTab) {
    navigateTo(fieldPages[next]);
  }

  useEffect(() => {
    setTask(undefined);
    setScanResult(undefined);
    setScanSkipTarget(undefined);
    setSavedCollection(undefined);
    setRecoveryOpen(false);
    setShowRange(false);
    setOrdering(false);
    setProfileOpen(page === 'profil');
  }, [page]);

  useEffect(() => {
    if (!period) return;
    let active = true;
    void storage.taskOrder(account, period).then(ids => {
      if (active) setTaskOrder({ period, ids });
    }).catch(() => {
      if (active) setTaskOrder({ period, ids: [] });
    });
    return () => { active = false; };
  }, [account, period, historyRevision]);

  const loadEntries = useCallback(async () => {
    const [items, changes, activity, skipped] = await Promise.all([
      storage.entries(account), storage.corrections(account), storage.visits(account), storage.skips(account),
    ]);
    if (mounted.current) {
      setEntries(items);
      setCorrections(changes);
      setVisits(activity);
      setSkips(skipped);
    }
  }, [account]);

  const sync = useCallback(async function syncCollections(target?: SyncTarget) {
    if (!mounted.current) return;
    if (syncLock.current) {
      syncRequested.current = true;
      return;
    }
    syncLock.current = true;
    setWorking(true);
    setError('');
    try {
      const verified = await api.session(account);
      if (!mounted.current) return;
      if (verified.id !== account || storedSession()?.user.id !== account) {
        onSignOut('Akun telah berubah. Masuk kembali untuk membuka antrean Anda.');
        return;
      }
      onVerify(verified);
      setOffline(false);
      await withFieldLock(account, async () => {
        await api.sync(account, target);
        const result = await api.workspace(account);
        await loadEntries();
        if (mounted.current) {
          setWorkspace(result);
          setPeriodSynced(true);
          setHistoryRevision(value => value + 1);
        }
      });
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof ApiError && [401, 403].includes(failure.status)) {
        onSignOut('Sesi perlu diverifikasi ulang. Data penjemputan tetap tersimpan di perangkat.');
      } else {
        if (connectionFailed(failure)) setOffline(true);
        setError(connectionFailed(failure)
          ? 'Server belum dapat dihubungi. Data yang sudah disimpan tetap di perangkat.'
          : message(failure));
      }
      await loadEntries().catch(() => {});
    } finally {
      syncLock.current = false;
      if (mounted.current) setWorking(false);
      if (syncRequested.current) {
        syncRequested.current = false;
        if (mounted.current && navigator.onLine) void syncCollections();
      }
    }
  }, [account, loadEntries, onSignOut, onVerify]);

  useEffect(() => {
    mounted.current = true;
    void Promise.all([storage.workspace(account), loadEntries()]).then(([cached]) => {
      if (mounted.current) {
        setWorkspace(cached);
        setReady(true);
        if (navigator.onLine && !initiallyOffline) void sync();
      }
    }).catch(() => {
      if (mounted.current) {
        setReady(true);
        setError('Penyimpanan perangkat gagal dibuka. Coba buka ulang aplikasi.');
      }
    });
    const online = () => { void sync(); };
    const onOffline = () => setOffline(true);
    const visible = () => {
      if (document.hidden) return;
      if (navigator.onLine) void sync();
      else if (!canRestoreOffline(storedSession()?.verifiedAt ?? 0)) {
        onSignOut('Sesi offline berakhir. Sambungkan internet untuk masuk kembali.');
      }
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', visible);
    const sessionTimer = window.setInterval(() => {
      if (!canRestoreOffline(storedSession()?.verifiedAt ?? 0)) visible();
    }, 60000);
    return () => {
      mounted.current = false;
      window.removeEventListener('online', online);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', visible);
      window.clearInterval(sessionTimer);
    };
  }, [account, initiallyOffline, loadEntries, onSignOut, sync]);

  function openTask(next: Task) {
    const skipped = skips.some(item => skipBlocksTask(item, next));
    if (entries.some(item => item.assignment_id === next.id) || visits.some(item => !item.archived && item.assignment_id === next.id) || skipped) {
      setTab('Riwayat');
      setError('Tugas ini sudah dicatat di perangkat. Periksa Riwayat atau Tinjau antrean.');
      return;
    }
    setError('');
    setNotice('');
    setScanResult(undefined);
    setSavedCollection(undefined);
    setTask(next);
    setCollecting(false);
  }

  async function find(code: string, source?: 'scan' | 'list') {
    if (scanLock.current) return;
    if (!isQr(code)) {
      setError('Kode kaleng tidak valid. Periksa kembali QR atau kode yang dimasukkan.');
      return;
    }
    scanLock.current = true;
    setBusy(true);
    setError('');
    const address = window.location.hash;
    try {
      let found: Task | undefined;
      const allowOffline = canWrite();
      if (navigator.onLine) {
        try {
          found = await api.scan(code, account);
        } catch (failure) {
          if (!connectionFailed(failure) || !allowOffline) throw failure;
          if (mounted.current) setOffline(true);
        }
      }
      if (!found && allowOffline) found = workspace?.tasks.find(item => item.qr_code === code);
      if (!found) throw new Error('Kaleng belum ada dalam daftar tugas offline. Sambungkan internet untuk memeriksanya.');
      if (mounted.current && address === window.location.hash) {
        if (source === 'scan') {
          setTask(undefined);
          setCollecting(false);
          setSavedCollection(undefined);
          setScanResult(found);
        } else {
          openTask(found);
        }
      }
    } catch (failure) {
      if (mounted.current && address === window.location.hash) setError(qrErrorMessage(failure));
    } finally {
      scanLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function enqueueTask(
    outcome: { nominal: number; condition: Condition } | { reason: SkipReason; notes: string } | VisitOutcome,
    target: Task | undefined = task,
    options: { stay?: boolean } = {},
  ) {
    if (!target || saveLock.current) return;
    if (!canWrite()) {
      throw new Error('Verifikasi sesi dan tugas penjemputan sebelum menyimpan.');
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const base = { account, assignment_id: target.id, owner_name: target.owner_name, period: target.period, state: 'queued' as const };
    let entry: CollectionEntry | SkipEntry | VisitEntry;
    if (target.kind === 'VISIT' && !target.updated_at) {
      throw new Error('Revisi tugas belum tersedia. Sinkronkan daftar tugas terlebih dahulu.');
    }
    if (typeof outcome === 'string') {
      if (target.kind !== 'VISIT') throw new Error('Tugas ini bukan kunjungan.');
      entry = { ...base, protocol_version: 1, can_id: target.can_id, offline_id: id, visited_at: now, outcome,
        assignment_updated_at: target.updated_at };
    } else if ('reason' in outcome) {
      if (target.kind === 'VISIT' || !target.updated_at) throw new Error('Revisi tugas belum tersedia. Sinkronkan daftar tugas terlebih dahulu.');
      entry = { ...base, protocol_version: 1, operation_id: id, assignment_updated_at: target.updated_at,
        qr_code: target.qr_code, created_at: now, reason_code: outcome.reason, notes: outcome.notes };
    } else {
      entry = { ...base, can_id: target.can_id, offline_id: id, collected_at: now, nominal: outcome.nominal,
        physical_condition: outcome.condition, attempted: false, payload_version: 2,
        ...(target.kind === 'VISIT' ? { visit_outcome: 'ISI' as const, assignment_updated_at: target.updated_at } : {}) };
    }
    saveLock.current = true;
    try {
      await withFieldLock(account, async () => {
        if (!canWrite()) throw new Error('Akun aktif berubah. Masuk kembali untuk mencatat tugas.');
        await storage.enqueue(entry, target.updated_at);
      });
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === 'ConstraintError') {
        throw new Error('Hasil tugas ini sudah dicatat di perangkat.');
      }
      throw failure;
    } finally {
      saveLock.current = false;
    }
    if (!mounted.current) return;
    setScanResult(undefined);
    setScanSkipTarget(undefined);
    setTask(undefined);
    if (!options.stay) {
      setTab('Riwayat');
      setNotice(('reason_code' in entry ? 'Tidak Dijemput' : 'outcome' in entry ? 'Kunjungan' : 'Penjemputan') + ' tersimpan di perangkat dan belum dikonfirmasi server.');
    }
    await loadEntries().catch(() => setError('Riwayat belum dapat dibuka ulang.'));
    if (navigator.onLine) void sync();
  }

  async function saveScanOutcome(outcome: VisitOutcome, target: Task | undefined, confirmText?: string) {
    if (!target || saveLock.current) return;
    if (confirmText && !window.confirm(confirmText)) return;
    try {
      await enqueueTask(outcome, target);
    } catch (failure) {
      setError(message(failure));
    }
  }

  function canWrite() {
    const current = storedSession();
    return current?.user.id === account && current.user.role === 'PETUGAS' && canRestoreOffline(current.verifiedAt);
  }

  function showTaskList() {
    setTab('Tugas');
  }
  async function copyCanNumber(code: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = code;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.append(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
      setNotice('Nomor kaleng ' + code + ' disalin.');
    } catch {
      setNotice('Gagal menyalin nomor kaleng.');
    }
  }

  async function moveTask(item: Task, neighbor: Task | undefined, direction: 'up' | 'down') {
    if (!neighbor || !workspace || taskOrder?.period !== workspace.period || moving) return;
    const { period, tasks } = workspace;
    setMoving(true);
    setError('');
    try {
      const ids = await storage.moveTask(account, period, tasks.map(task => task.id), item.id, neighbor.id, direction);
      if (mounted.current) setTaskOrder({ period, ids });
    } catch {
      if (mounted.current) setError('Urutan tugas gagal disimpan. Coba lagi.');
    } finally {
      if (mounted.current) setMoving(false);
    }
  }

  async function changeTasks(action: () => Promise<'acknowledged' | 'reconciled'>,
    affects: (item: Task) => boolean, notices: [string, string]) {
    if (changingTasksLock.current || offline || !navigator.onLine) return;
    changingTasksLock.current = true;
    setChangingTasks(true);
    setNotice('');
    setError('');
    try {
      await withFieldLock(account, async () => {
        if (!navigator.onLine || !canWrite()) throw new Error('Hubungkan internet dan verifikasi sesi sebelum mengubah tugas.');
        try {
          const result = await action();
          if (mounted.current) setNotice(notices[result === 'acknowledged' ? 0 : 1]);
        } catch (failure) {
          if (mounted.current) setError(message(failure));
        }
        try {
          const next = await api.workspace(account);
          if (mounted.current) {
            setWorkspace(next);
            setPeriodSynced(true);
          }
        } catch {
          // Do not present an affected cached task as current if the write
          // may have succeeded but we could not fetch authoritative state.
          await storage.removeCachedTasks(account, affects).catch(() => {});
          if (mounted.current) {
            setWorkspace(previous => previous && { ...previous, tasks: previous.tasks.filter(item => !affects(item)) });
            setError(previous => (previous ? previous + ' ' : '') + 'Daftar tugas belum dapat dimuat ulang.');
          }
        }
        await loadEntries();
        if (mounted.current) setHistoryRevision(value => value + 1);
      });
    } catch (failure) {
      if (mounted.current) setError(message(failure));
    } finally {
      changingTasksLock.current = false;
      if (mounted.current) setChangingTasks(false);
    }
  }

  function reopenTask(item: UncollectedHistoryItem) {
    if (offline || !navigator.onLine || item.period !== period
      || !window.confirm(`Buka kembali tugas ${item.owner_name} untuk periode ${item.period}?`)) return;
    void changeTasks(() => api.reopenAssignment(account, item), task => task.id === item.id,
      ['Tugas dibuka kembali.', 'Server menampilkan tugas ini sebagai Aktif.']);
  }

  function finishPeriod() {
    if (!period || offline || !navigator.onLine || !window.confirm(
      `Selesaikan periode ${period}? Semua tugas Aktif pada periode ini dan periode sebelumnya akan ditandai Tidak Dijemput. Aksi ini tidak menandatangani BA. Pastikan catatan di perangkat lain sudah disinkronkan.`)) return;
    void changeTasks(() => api.completePeriod(account, period), item => item.period <= period,
      ['Penutupan periode dikonfirmasi server.', 'Server tidak lagi menampilkan tugas Aktif dalam cakupan penutupan.']);
  }

  function pendingForPeriod(period: string) {
    return [...entries, ...visits, ...skips].filter(item => item.period === period && item.state !== 'synced').length
      + corrections.filter(item => item.source.period === period && item.state !== 'synced').length;
  }

  const queued = entries.filter(entry => entry.state === 'queued').length
    + corrections.filter(entry => entry.state === 'queued').length
    + visits.filter(entry => entry.state === 'queued').length
    + skips.filter(entry => entry.state === 'queued').length;
  const pendingReview = entries.filter(entry => entry.state === 'review').length
    + corrections.filter(entry => entry.state === 'review').length
    + visits.filter(entry => entry.state === 'review').length
    + skips.filter(entry => entry.state === 'review').length;
  const totalSyncIssues = queued + pendingReview;

  function openSync() {
    if (totalSyncIssues > 0) setSyncModalOpen(true);
    else void sync();
  }

  function openProfile() {
    setProfileOpen(true);
    setTask(undefined);
    setRecoveryOpen(false);
    setShowRange(false);
    setOrdering(false);
    setNotice('');
    setError('');
    navigateTo('profil');
  }
  const recorded = new Set([...entries, ...visits.filter(entry => !entry.archived)].map(entry => entry.assignment_id));
  const query = ordering ? '' : search.trim().toLocaleLowerCase('id');
  const skipByTask = new Map<string, SkipEntry[]>();
  for (const entry of skips) {
    const list = skipByTask.get(entry.assignment_id);
    if (list) list.push(entry);
    else skipByTask.set(entry.assignment_id, [entry]);
  }
  const available = (workspace?.tasks ?? []).filter(item => !recorded.has(item.id)
    && !skipByTask.get(item.id)?.some(entry => skipBlocksTask(entry, item)));
  const pickups = available.filter(item => item.kind === 'PICKUP');
  const tasksOfKind = available;
  const orderedIds = taskOrder && taskOrder.period === period ? taskOrder.ids : undefined;
  const ranks = new Map((orderedIds ?? []).map((id, index) => [id, index]));
  const unranked = orderedIds?.length ?? 0;
  const tasks = tasksOfKind
    .filter(item => [item.owner_name, item.dukuh_name, item.qr_code, item.owner_address, item.rt, item.rw]
      .some(value => (value || '').toLocaleLowerCase('id').includes(query)))
    .sort((first, second) => (ranks.get(first.id) ?? unranked) - (ranks.get(second.id) ?? unranked));
  const visibleTasks = ordering ? tasks : tasks.slice(0, taskLimit);
  const online = !offline && navigator.onLine;

  useEffect(() => {
    setTaskLimit(20);
  }, [query, ordering, period]);

  useEffect(() => {
    if (ordering || tasks.length <= taskLimit) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setTaskLimit(limit => Math.min(tasks.length, limit + 20));
      }
    }, { rootMargin: '160px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ordering, tasks.length, taskLimit, query, period]);

  function goHome() {
    setSavedCollection(undefined);
    setTask(undefined);
    setScanResult(undefined);
    setCollecting(false);
    setTab('Beranda');
  }

  const syncStatus: SyncBannerStatus = pendingReview > 0 ? 'failed' : offline ? 'offline' : working ? 'syncing' : 'synced';
  const syncBanner = (
    <>
      <SyncBanner status={syncStatus} count={totalSyncIssues}
        subtext={`${queued} menunggu${pendingReview > 0 ? ' · ' + pendingReview + ' perlu ditinjau' : ''}`}
        onPress={openSync} />
      {(queued > 0 || pendingReview > 0) && !recoveryOpen && (
        <button className="link compact" type="button" onClick={() => setRecoveryOpen(true)}>Tinjau antrean</button>
      )}
    </>
  );
  const heroView = profileOpen || (!recoveryOpen && !savedCollection && !scanResult && !task
    && ((tab === 'Beranda' && !showRange) || tab === 'Tugas' || tab === 'Riwayat'));

  return (
    <div className="field-app">
      <StalePeriodBar stalePeriod={Boolean(workspace) && !periodSynced} offline={offline} />
      <PageBoundary key={page}>
            {!heroView && syncBanner}
            {notice && <p className="notice" role="status">{notice}</p>}
            {error && <p className="alert" role="alert">{error}</p>}
            {profileOpen ? <AccountProfile user={user} offline={offline} onFinishPeriod={finishPeriod} period={period} finishDisabled={offline || working || changingTasks} onLogout={() => onSignOut()} banner={syncBanner} /> : recoveryOpen ? (
              <SyncRecovery entries={entries} visits={visits} skips={skips} corrections={corrections}
                online={navigator.onLine} busy={working} onClose={() => setRecoveryOpen(false)}
                onRetry={target => void sync(target)} />
            ) : savedCollection ? (
              <section className="panel collection-success" aria-labelledby="collection-success-title">
                <div className="success-view">
                  <span className="success-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="42" height="42" fill="none" stroke="currentColor"
                      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5L20 7" />
                    </svg>
                  </span>
                  <h1 id="collection-success-title">
                    {savedCollection.outcome === 'KOSONG' ? 'Hasil Kosong Tersimpan' : 'Penjemputan Tersimpan'}
                  </h1>
                  <p className="muted">Data tersimpan di perangkat dan belum dikonfirmasi server. Sinkronkan saat terhubung.</p>
                  <dl className="amount-list">
                    <div><dt>Kode QR</dt><dd>{savedCollection.task.qr_code}</dd></div>
                    <div><dt>Pemilik</dt><dd>{savedCollection.task.owner_name}</dd></div>
                    <div>
                      <dt>{savedCollection.outcome === 'KOSONG' ? 'Hasil' : 'Nominal'}</dt>
                      <dd>{savedCollection.outcome === 'KOSONG' ? 'Kaleng kosong' : rupiah.format(savedCollection.nominal)}</dd>
                    </div>
                  </dl>
                  <button type="button" className="primary" onClick={goHome}>Kembali ke Beranda</button>
                </div>
              </section>
            ) : scanResult ? (
              <ScanResultCard task={scanResult} visiting={busy}
                onContinue={() => { setTask(scanResult); setCollecting(true); setScanResult(undefined); }}
                onSkip={() => { setScanSkipTarget(scanResult); setScanResult(undefined); }}
                onVisit={outcome => void saveScanOutcome(outcome, scanResult)}
                onReturned={() => void saveScanOutcome('DIKEMBALIKAN', scanResult, 'Tandai kaleng dikembalikan?')}
                onVisitSkip={() => void saveScanOutcome('TIDAK_DIKUNJUNGI', scanResult, 'Tandai kaleng tidak dikunjungi?')} />
            ) : task ? (
              collecting ? (
                <CollectionForm key={task.id} task={task} onBack={() => setCollecting(false)}
                  onSave={async (nominal, condition, outcome) => {
                    const target = task;
                    if (!target) return;
                    const visitKosong = target.kind === 'VISIT' && outcome === 'KOSONG';
                    await enqueueTask(visitKosong ? 'KOSONG' : { nominal, condition }, target, { stay: true });
                    if (mounted.current) setSavedCollection({ task: target, outcome, nominal });
                  }} />
              ) : (
                <TaskDetail key={task.id} account={account} offline={!online} task={task} onBack={() => setTask(undefined)} onCollect={() => setCollecting(true)}
                  onSkip={(reason, notes) => enqueueTask({ reason, notes })} onVisit={enqueueTask} />
              )
            ) : tab === 'Beranda' ? (
              showRange ? (
                <RangePage account={account} offline={!online} revision={historyRevision} onBack={() => setShowRange(false)} />
              ) : (
                <DashboardPage account={account} offline={!online} ready={ready} syncing={working} revision={historyRevision}
                  period={period} pickupCount={pickups.length} userName={user.full_name}
                  onProfile={openProfile} syncPending={queued} syncReview={pendingReview} onSync={openSync}
                  onTasks={showTaskList} onRange={() => setShowRange(true)} onSetoran={() => setTab('Setoran')} banner={syncBanner} />
              )
            ) : tab === 'Tugas' ? (
              <section className="tasks-page">
                <header className="tasks-hero">
                  <div className="tasks-hero-top">
                    <div>
                      <h1>Daftar Tugas</h1>
                      <p>{!ready ? 'Memuat penugasan…' : `${tasks.length} tugas ditampilkan`}</p>
                    </div>
                    <div className="tasks-hero-actions">
                      {working && <span className="hero-spinner" role="status" aria-label="Menyinkronkan" />}
                      <button type="button" className="hero-icon-button" aria-label="Sinkronisasi" onClick={openSync}>
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
                          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M18 10a6 6 0 0 0-11.3-2.8A4.5 4.5 0 0 0 7 16h10.5A3.5 3.5 0 0 0 18 10z" />
                          {totalSyncIssues > 0 ? <path d="M12 9.5v4m0 2h.01" /> : <path d="M9 12l2 2 4-4" />}
                        </svg>
                        {totalSyncIssues > 0 && <span className="sync-badge">{totalSyncIssues}</span>}
                      </button>
                    </div>
                  </div>
                  {!ordering && <TaskSearchBar value={search} onChange={setSearch} onClear={() => setSearch('')} />}
                </header>
                {syncBanner}
                {(ordering || tasksOfKind.length > 1) && (
                  <div className="task-list-controls task-list-toolbar">
                    <button className="secondary" type="button" disabled={!orderedIds || moving}
                      aria-pressed={ordering} onClick={() => setOrdering(value => !value)}>
                      {ordering ? 'Selesai atur urutan' : 'Atur urutan'}
                    </button>
                  </div>
                )}
                {!ready ? <p className="muted">Menyiapkan tugas…</p> : !workspace ? (
                  <p className="empty">Belum ada tugas yang tersedia offline. Sinkronkan selagi terhubung.</p>
                ) : tasks.length === 0 ? (
                  query ? (
                    <div className="empty task-empty">
                      <strong>Tugas tidak ditemukan.</strong>
                      <p>Coba kata kunci lain.</p>
                    </div>
                  ) : (
                    <div className="empty task-empty">
                      <span className="empty-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor"
                          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                          <path d="M9 3h6v4H9zM9 13l2 2 4-4" />
                        </svg>
                      </span>
                      <strong>Semua tugas selesai</strong>
                      <p>Tidak ada penjemputan yang masih menunggu.</p>
                    </div>
                  )
                ) : (
                  <>
                    <ul className="task-list">
                      {visibleTasks.map((item, index) => <li key={item.id}>
                        {ordering ? (
                          <div className="task-item task-order-item">
                            <span><strong>{item.owner_name}</strong><small>{item.dukuh_name || item.qr_code}</small></span>
                            <div className="task-order-buttons">
                              <button className="secondary" type="button" aria-label={'Salin nomor kaleng ' + item.qr_code}
                                onClick={() => void copyCanNumber(item.qr_code)}>Salin</button>
                              <button className="secondary" type="button" aria-label={'Naikkan urutan ' + item.owner_name}
                                disabled={moving || index === 0} onClick={() => void moveTask(item, visibleTasks[index - 1], 'up')}>↑</button>
                              <button className="secondary" type="button" aria-label={'Turunkan urutan ' + item.owner_name}
                                disabled={moving || index === visibleTasks.length - 1} onClick={() => void moveTask(item, visibleTasks[index + 1], 'down')}>↓</button>
                            </div>
                          </div>
                        ) : (
                          <TaskItem item={item} busy={busy} onCopy={code => void copyCanNumber(code)}
                            onPress={() => item.kind === 'VISIT' ? openTask(item) : void find(item.qr_code, 'list')} />
                        )}
                      </li>)}
                    </ul>
                    {tasks.length > taskLimit && (
                      <div ref={loadMoreRef} className="task-load-more" role="status">Memuat tugas lainnya…</div>
                    )}
                  </>
                )}
              </section>
            ) : tab === 'Scan' ? (
              <section className="panel">
                <h1>Pindai kaleng</h1>
                <Scanner busy={busy} onCode={code => void find(code, 'scan')} />
              </section>
            ) : tab === 'Setoran' ? (
              <SetoranPage user={user} offline={offline} pendingForPeriod={pendingForPeriod} refreshKey={historyRevision} />
            ) : (
              <CollectionHistory account={account} entries={entries} skips={skips} visits={visits} corrections={corrections}
                offline={offline} refreshKey={historyRevision} canWrite={canWrite}
                period={period} busy={working || changingTasks} onReopen={reopenTask}
                onRetry={() => (navigator.onLine ? sync() : Promise.resolve())} banner={syncBanner}
                onEdit={() => { void loadEntries().catch(() => setError('Riwayat perangkat belum dapat dimuat.')); }}
                onCorrection={() => { void loadEntries().catch(() => setError('Riwayat perangkat belum dapat dimuat.')); if (navigator.onLine) void sync(); }} />
            )}
      </PageBoundary>
      <SkipReasonSheet visible={Boolean(scanSkipTarget)} mode="skip" qrCode={scanSkipTarget?.qr_code}
        loading={busy} onDismiss={() => setScanSkipTarget(undefined)}
        onConfirm={(reason, notes) => {
          const target = scanSkipTarget;
          setScanSkipTarget(undefined);
          if (!target) return;
          void enqueueTask({ reason, notes }, target).catch(failure => setError(message(failure)));
        }} />
      <SyncStatusModal visible={syncModalOpen} waiting={queued} review={pendingReview}
        onClose={() => setSyncModalOpen(false)}
        onRetry={() => { setSyncModalOpen(false); void sync(); }}
        onDetail={() => { setSyncModalOpen(false); setSyncIssuesOpen(true); }} />
      <SyncIssuesSheet visible={syncIssuesOpen} entries={entries} visits={visits} skips={skips} corrections={corrections}
        online={navigator.onLine} busy={working || changingTasks}
        onClose={() => setSyncIssuesOpen(false)}
        onRetry={target => { void sync(target); }}
        onRetryAll={() => void sync()}
        onDismiss={async target => {
          try {
            await storage.discard(account, target);
            await loadEntries();
          } catch (failure) {
            setError(message(failure));
          }
        }} />
      <nav className="floating-tab-wrap" aria-label="Navigasi petugas">
        <div className="floating-tab-bar">
          {tabs.filter(item => item !== 'Setoran').map(item => {
            const isScan = item === 'Scan';
            const active = profileOpen ? item === 'Profil' : tab === item;
            return <button key={item} type="button" className={isScan ? 'fab-tab' : undefined}
              aria-label={item} aria-current={active ? 'page' : undefined}
              onClick={() => { setProfileOpen(item === 'Profil'); if (item !== 'Profil') setTab(item); setTask(undefined); setScanResult(undefined); setScanSkipTarget(undefined); setSavedCollection(undefined); setRecoveryOpen(false); setShowRange(false); setOrdering(false); setNotice(''); setError(''); if (item === 'Profil') navigateTo('profil'); }}>
              {isScan ? <span className="fab"><Icon name={item} size={26} /></span> : <Icon name={item} size={24} />}
              <span className="tab-label">{item}</span>
            </button>;
          })}
        </div>
      </nav>
    </div>
  );
}

function App() {
  const requested = useRequestedPage();
  const update = usePwaUpdate();
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [initiallyOffline, setInitiallyOffline] = useState(false);
  const [notice, setNotice] = useState('');
  useNotificationNavigation(session?.user ?? null);

  const verify = useCallback((user: PwaUser) => {
    setSession(recordSession(user));
    setNotice('');
  }, []);

  const signOut = useCallback((reason?: string) => {
    const account = session?.user.id;
    try {
      if (account) localStorage.setItem(logoutAccountKey, account);
      localStorage.setItem(logoutKey, 'pending');
      localStorage.removeItem(markerKey);
    } finally {
      setSession(null);
      setInitiallyOffline(false);
      setNotice(reason ?? '');
      void finishLogout().catch(() => {});
    }
  }, [session?.user.id]);

  useEffect(() => {
    if (!session?.user.id) return;
    void syncPushSubscription(session.user.id);
  }, [session?.user.id]);

  useEffect(() => {
    let active = true;
    const cached = storedSession();
    async function restore() {
      try {
        await finishLogout();
        const user = await api.session(cached?.user.id);
        if (active) verify(user);
      } catch (failure) {
        if (!active) return;
        if (connectionFailed(failure) && cached?.user.role === 'PETUGAS' && !localStorage.getItem(logoutKey) && canRestoreOffline(cached.verifiedAt)) {
          setInitiallyOffline(true);
          setSession(cached);
        } else if (cached) {
          setNotice('Masuk kembali untuk membuka data pada perangkat ini.');
        }
      } finally {
        if (active) setInitializing(false);
      }
    }
    void restore();
    const syncAccount = (event: StorageEvent) => {
      if (event.key !== markerKey && event.key !== logoutKey) return;
      if (event.key === logoutKey) return;
      try {
        const before = event.oldValue ? JSON.parse(event.oldValue)?.user : undefined;
        const after = event.newValue ? JSON.parse(event.newValue)?.user : undefined;
        if (before?.id !== after?.id || (before?.role ?? 'PETUGAS') !== (after?.role ?? 'PETUGAS')) {
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    };
    window.addEventListener('storage', syncAccount);
    return () => {
      active = false;
      window.removeEventListener('storage', syncAccount);
    };
  }, [verify]);

  const destination = session ? pageForRole(session.user.role, requested) : 'beranda';

  return (
    <>
      <UpdateNotice update={update} />
      <div inert={update.applying}>
        {initializing ? (
          <main className="startup" role="status">Membuka Lazisnu…</main>
        ) : session?.user.role === 'PETUGAS' ? (
          <FieldApp key={session.user.id} session={session} page={destination} onSignOut={signOut}
            onVerify={verify} initiallyOffline={initiallyOffline} />
        ) : session ? (
          <OfficeApp key={session.user.id + ':' + session.user.role} user={session.user} page={destination} onLogout={() => signOut()} />
        ) : (
          <>
            {notice && <p className="session-notice" role="status">{notice}</p>}
            <Login onSignIn={verify} lockPending={finishLogout} />
          </>
        )}
      </div>
    </>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Root aplikasi tidak ditemukan.');
createRoot(root).render(<App />);
