import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { FormEvent } from 'react';
import { ApiError, api, connectionFailed, withFieldLock } from './api.ts';
import { Login } from './auth.tsx';
import { AccountProfile } from './account-profile.tsx';
import { ApprovalPage } from './approvals.tsx';
import { AdminRecapPage } from './admin-recap.tsx';
import { canRestoreOffline, failureMessage as message, isQr, parseNominal, roleNames, skipBlocksTask, time, validCollectionNominal } from './domain.ts';
import type { CollectionEntry, Condition, CorrectionEntry, PwaUser, SkipEntry, SkipReason, SyncTarget, Task, VisitEntry, VisitOutcome, Workspace } from './domain.ts';
import { Scanner } from './scanner.tsx';
import { CollectionHistory } from './history.tsx';
import { DashboardPage, RangePage } from './dashboard.tsx';
import { PeriodCompletion, TaskContext, TaskDetail } from './field-tasks.tsx';
import { UncollectedHistory, VisitHistory } from './field-history.tsx';
import { SyncRecovery } from './sync-recovery.tsx';
import { SetoranPage } from './setoran.tsx';
import { submissionApi } from './submissions-api.ts';
import { fieldPages, fieldTab, navigateTo, pageForRole, useRequestedPage } from './navigation.ts';
import type { FieldTab, PwaPage } from './navigation.ts';
import { InstallGuide, UpdateNotice, usePwaUpdate } from './pwa-controls.tsx';
import { storage } from './storage.ts';
import './styles.css';

const markerKey = 'lazisnu.pwa.petugas';
const logoutKey = 'lazisnu.pwa.logout';
type Session = { user: PwaUser; verifiedAt: number };
const tabs = Object.keys(fieldPages) as FieldTab[];
const historyViews = ['Terjemput', 'Tidak dijemput', 'Kunjungan'] as const;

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
    await api.logout();
    localStorage.removeItem(logoutKey);
  };
  const run = navigator.locks ? navigator.locks.request('lazisnu-session', finish) : finish();
  endingSession = run.then(() => undefined).finally(() => { endingSession = undefined; });
  return endingSession;
}

function AppHeader({ user, onLogout, onProfile }: { user: PwaUser; onLogout: () => void; onProfile?: () => void }) {
  const identity = <><strong>{user.full_name}</strong><span>{user.branch_name ?? roleNames[user.role]}</span></>;
  return (
    <header className="app-header">
      <div className="header-inner">
        <img src="/logo.png" alt="Lazisnu" />
        {onProfile ? (
          <button type="button" className="account account-link" aria-label="Buka profil akun" onClick={onProfile}>{identity}</button>
        ) : (
          <div className="account">{identity}</div>
        )}
        <button className="link" type="button" onClick={onLogout}>Keluar</button>
      </div>
    </header>
  );
}

function OfficeApp({ user, page, onLogout }: { user: PwaUser; page: PwaPage; onLogout: () => void }) {
  const [offline, setOffline] = useState(!navigator.onLine);
  const { id: account, role } = user;
  const showProfile = page === 'profil';
  const sectionLabel = role === 'STAF_PENGUMPULAN' ? 'Persetujuan' : role === 'STAF_KEUANGAN' ? 'Setoran' : 'Rekap';
  useEffect(() => {
    const online = () => setOffline(false);
    const disconnected = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', disconnected);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', disconnected);
    };
  }, []);

  return (
    <div className="field-app">
      <AppHeader user={user} onLogout={onLogout} />
      <main className="app-content">
        {showProfile ? (
          <AccountProfile user={user} offline={offline} />
        ) : role === 'STAF_PENGUMPULAN' ? (
          <ApprovalPage account={account} offline={offline} />
        ) : role === 'STAF_KEUANGAN' ? (
          <SetoranPage user={user} offline={offline} />
        ) : (
          <AdminRecapPage account={account} district={role === 'ADMIN_KECAMATAN'} offline={offline} />
        )}
      </main>
      <nav className="bottom-nav office-nav" aria-label="Navigasi akun">
        <button type="button" aria-current={!showProfile ? 'page' : undefined} onClick={() => navigateTo(pageForRole(role).page)}>{sectionLabel}</button>
        <button type="button" aria-current={showProfile ? 'page' : undefined} onClick={() => navigateTo('profil')}>Profil</button>
      </nav>
    </div>
  );
}

function Icon({ tab }: { tab: FieldTab }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {tab === 'Beranda' && <path d="M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10" />}
    {tab === 'Tugas' && <path d="M8 5H5v16h14V5h-3M9 3h6v4H9zM8 12h8m-8 4h8" />}
    {tab === 'Scan' && <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 12h18" />}
    {tab === 'Riwayat' && <path d="M3 12a9 9 0 1 1 2.6 6.4M3 8v4h4m5-5v5l3 2" />}
    {tab === 'Setoran' && <path d="M5 4h14v16l-3-2-4 2-4-2-3 2zM8 8h8m-8 4h8" />}
  </svg>;
}

function CollectionForm({ task, onBack, onSave }: {
  task: Task; onBack: () => void; onSave: (nominal: number, condition: Condition) => Promise<void>;
}) {
  const visit = task.kind === 'VISIT';
  const [nominal, setNominal] = useState('');
  const [condition, setCondition] = useState(task.physical_condition);
  const [saving, setSaving] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [error, setError] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const amount = parseNominal(nominal);
    if (amount === null || !validCollectionNominal(amount, visit)) {
      setError(visit && amount === 0 ? 'Nominal kaleng isi harus lebih dari Rp0.' : 'Masukkan nominal rupiah maksimal Rp10 juta.');
      return;
    }
    if (amount === 0) {
      setError('');
      setConfirmEmpty(true);
      return;
    }
    void save(amount);
  }

  async function save(amount: number) {
    setSaving(true);
    setError('');
    try {
      await onSave(amount, condition);
    } catch (failure) {
      setError(message(failure));
      setSaving(false);
    }
  }

  return (
    <section className="panel">
      <button className="link back" type="button" disabled={saving} onClick={onBack}>‹ Kembali</button>
      <h1>{visit ? 'Catat kaleng isi' : 'Catat penjemputan'}</h1>
      <TaskContext task={task} />
      <form className="form" onSubmit={submit}>
        <label htmlFor="nominal">Nominal (Rp)</label>
        <input id="nominal" type="text" inputMode="numeric" pattern="[0-9]+" required
          value={nominal} onChange={event => { setNominal(event.target.value); setConfirmEmpty(false); setError(''); }}
          maxLength={16} placeholder="0" disabled={saving} />
        <label htmlFor="condition">Kondisi fisik kaleng</label>
        <select id="condition" value={condition} onChange={event => setCondition(event.target.value as Condition)}>
          <option value="BAIK">Baik</option>
          <option value="RUSAK">Rusak</option>
          <option value="HILANG">Hilang</option>
        </select>
        {confirmEmpty ? (
          <section className="notice" aria-labelledby="confirm-empty-title">
            <p id="confirm-empty-title">Nominal Rp0. Apakah kaleng benar-benar kosong?</p>
            <div className="field-actions">
              <button className="primary" type="button" disabled={saving} onClick={() => void save(0)}>Ya, simpan Rp0</button>
              <button className="secondary" type="button" disabled={saving} onClick={() => setConfirmEmpty(false)}>Batal konfirmasi</button>
            </div>
          </section>
        ) : <button className="primary" type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan penjemputan'}</button>}
      </form>
      {error && <p className="alert" role="alert">{error}</p>}
    </section>
  );
}

function FieldApp({ session, page, onSignOut, onVerify, initiallyOffline }: {
  session: Session; page: PwaPage; onSignOut: (notice?: string) => void;
  onVerify: (user: PwaUser) => void; initiallyOffline: boolean;
}) {
  const { user } = session;
  const tab = fieldTab(page);
  const [workspace, setWorkspace] = useState<Workspace>();
  const [entries, setEntries] = useState<CollectionEntry[]>([]);
  const [visits, setVisits] = useState<VisitEntry[]>([]);
  const [skips, setSkips] = useState<SkipEntry[]>([]);
  const [corrections, setCorrections] = useState<CorrectionEntry[]>([]);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [showRange, setShowRange] = useState(false);
  const [search, setSearch] = useState('');
  const [taskOrder, setTaskOrder] = useState<{ period: string; ids: string[] }>();
  const [ordering, setOrdering] = useState(false);
  const [moving, setMoving] = useState(false);
  const [taskKind, setTaskKind] = useState<'PICKUP' | 'VISIT'>('PICKUP');
  const [historyView, setHistoryView] = useState<(typeof historyViews)[number]>('Terjemput');
  const [task, setTask] = useState<Task>();
  const [collecting, setCollecting] = useState(false);
  const [changingTask, setChangingTask] = useState(false);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState(false);
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(initiallyOffline);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const syncLock = useRef(false);
  const syncRequested = useRef(false);
  const saveLock = useRef(false);
  const actionLock = useRef(false);
  const scanLock = useRef(false);
  const mounted = useRef(false);
  const account = user.id;
  const period = workspace?.period;

  function setTab(next: FieldTab) {
    navigateTo(fieldPages[next]);
  }

  useEffect(() => {
    setTask(undefined);
    setRecoveryOpen(false);
    setShowRange(false);
    setOrdering(false);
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
    if (syncLock.current || actionLock.current) {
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
        await loadEntries();
        const result = await api.workspace(account);
        if (mounted.current) {
          setWorkspace(result);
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
    if (entries.some(item => item.assignment_id === next.id) || visits.some(item => item.assignment_id === next.id) || skipped) {
      setTab('Riwayat');
      setHistoryView(skipped ? 'Tidak dijemput' : visits.some(item => item.assignment_id === next.id) ? 'Kunjungan' : 'Terjemput');
      setError('Tugas ini sudah dicatat di perangkat. Lihat statusnya di Riwayat.');
      return;
    }
    setError('');
    setNotice('');
    setTask(next);
    setCollecting(false);
  }

  async function find(code: string) {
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
      if (mounted.current && address === window.location.hash) openTask(found);
    } catch (failure) {
      if (mounted.current && address === window.location.hash) setError(message(failure));
    } finally {
      scanLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function enqueueTask(outcome: { nominal: number; condition: Condition } | VisitOutcome | { reason: SkipReason; notes: string }) {
    if (!task || saveLock.current) return;
    if (!canWrite()) {
      throw new Error('Verifikasi sesi sebelum menyimpan. Sambungkan internet dan sinkronkan.');
    }
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const base = {
      account, assignment_id: task.id, owner_name: task.owner_name, period: task.period, state: 'queued' as const,
    };
    const collection = { ...base, can_id: task.can_id, offline_id: id };
    let entry: CollectionEntry | VisitEntry | SkipEntry;
    if (typeof outcome === 'string') {
      entry = { ...collection, outcome, visited_at: now };
    } else if ('reason' in outcome) {
      if (task.kind === 'VISIT' || !task.updated_at) throw new Error('Revisi tugas belum tersedia. Muat ulang daftar dengan koneksi aktif.');
      entry = { ...base, operation_id: id, assignment_updated_at: task.updated_at, qr_code: task.qr_code,
        reason_code: outcome.reason, notes: outcome.notes, created_at: now };
    } else {
      entry = { ...collection, collected_at: now, nominal: outcome.nominal, physical_condition: outcome.condition,
        attempted: false, ...(task.kind === 'VISIT' ? { visit_outcome: 'ISI' as const } : {}) };
    }
    saveLock.current = true;
    try {
      await withFieldLock(account, async () => {
        if (!canWrite()) throw new Error('Akun aktif berubah. Masuk kembali untuk mencatat tugas.');
        await storage.enqueue(entry, task.updated_at);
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
    setTask(undefined);
    setTab('Riwayat');
    setHistoryView('reason_code' in entry ? 'Tidak dijemput' : 'outcome' in entry ? 'Kunjungan' : 'Terjemput');
    setNotice('reason_code' in entry ? 'Tidak Dijemput tersimpan di perangkat; menunggu konfirmasi server.'
      : 'outcome' in entry ? 'Kunjungan tersimpan di perangkat.' : 'Penjemputan tersimpan di perangkat.');
    await loadEntries().catch(() => setError('Riwayat belum dapat dibuka ulang.'));
    if (navigator.onLine) void sync();
  }

  async function updateField(work: () => Promise<void>, unknown: string) {
    if (!canWrite() || offline || !navigator.onLine) {
      throw new Error('Sambungkan internet dan verifikasi sesi sebelum mengubah status tugas.');
    }
    if (actionLock.current || syncLock.current || saveLock.current) {
      throw new Error('Tunggu proses sinkronisasi atau penyimpanan selesai, lalu coba lagi.');
    }
    actionLock.current = true;
    setChangingTask(true);
    setNotice('');
    setError('');
    try {
      await withFieldLock(account, async () => {
        if (!canWrite()) throw new Error('Akun aktif berubah. Masuk kembali untuk melanjutkan.');
        await work();
      });
    } catch (failure) {
      if (connectionFailed(failure)) throw new Error(unknown);
      throw failure;
    } finally {
      actionLock.current = false;
      setChangingTask(false);
      if (mounted.current && navigator.onLine) {
        syncRequested.current = false;
        void sync();
      }
    }
  }

  async function hideCachedTasks(exclude: (item: Task) => boolean) {
    setWorkspace(previous => previous && { ...previous, tasks: previous.tasks.filter(item => !exclude(item)) });
    await storage.removeCachedTasks(account, exclude)
      .catch(() => setError('Perubahan tersimpan di server. Daftar offline akan dimuat ulang saat sinkronisasi.'));
  }

  async function reopenTask(item: Task) {
    await updateField(async () => {
      if (item.period !== await api.displayPeriod(account)) {
        throw new Error('Periode aksi telah berubah. Buka ulang daftar tugas untuk melihat periode yang aktif.');
      }
      const finalSubmissions = await submissionApi.signedHistory(account);
      if (finalSubmissions.some(submission => submission.period === item.period)) {
        throw new Error('Setoran periode ini sudah final. Hubungi admin jika periode perlu dibuka kembali.');
      }
      const result = await api.reopenAssignment(account, item);
      if (result?.id !== item.id || result.status !== 'ACTIVE') {
        throw new Error('Konfirmasi tugas belum lengkap. Muat ulang daftar tugas sebelum mengulangi.');
      }
      setNotice('Tugas diaktifkan kembali dan akan muncul di daftar Tugas.');
    }, 'Status tugas belum terkonfirmasi. Periksa daftar Tugas atau Riwayat sebelum mengulangi.');
  }

  async function completePeriod(period: string) {
    await updateField(async () => {
      if (period !== await api.displayPeriod(account)) {
        throw new Error('Periode aksi telah berubah. Tinjau daftar terbaru sebelum menyelesaikan periode.');
      }
      const [items, activity, skipped] = await Promise.all([storage.entries(account), storage.visits(account), storage.skips(account)]);
      if ([...items, ...activity, ...skipped].some(item => item.period <= period && item.state === 'queued')) {
        throw new Error('Sinkronkan catatan lapangan yang masih menunggu sebelum menyelesaikan periode.');
      }
      const result = await api.completePeriod(account, period);
      if (result?.period !== period || typeof result.message !== 'string') {
        throw new Error('Konfirmasi periode belum lengkap. Muat ulang daftar tugas sebelum mengulangi.');
      }
      await hideCachedTasks(item => item.period <= period);
      setNotice(result.message);
    }, 'Penyelesaian periode belum terkonfirmasi. Periksa Tugas dan Riwayat sebelum mengulangi.');
  }

  function canWrite() {
    const current = storedSession();
    return current?.user.id === account && current.user.role === 'PETUGAS' && canRestoreOffline(current.verifiedAt);
  }

  function afterCorrection() {
    void loadEntries().catch(() => setError('Riwayat perangkat belum dapat dimuat.'));
    if (navigator.onLine) void sync();
  }

  function showTaskList(kind: 'PICKUP' | 'VISIT') {
    setTaskKind(kind);
    setSearch('');
    setOrdering(false);
    setTab('Tugas');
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

  function pendingForPeriod(period: string) {
    return entries.filter(entry => entry.period === period && entry.state !== 'synced').length
      + corrections.filter(entry => entry.source.period === period && entry.state !== 'synced').length
      + visits.filter(entry => entry.period === period && entry.state !== 'synced').length
      + skips.filter(entry => entry.period === period && entry.state !== 'synced').length;
  }

  const queued = entries.filter(entry => entry.state === 'queued').length
    + corrections.filter(entry => entry.state === 'queued').length
    + visits.filter(entry => entry.state === 'queued').length
    + skips.filter(entry => entry.state === 'queued').length;
  const pendingReview = entries.filter(entry => entry.state === 'review').length
    + corrections.filter(entry => entry.state === 'review').length
    + visits.filter(entry => entry.state === 'review').length
    + skips.filter(entry => entry.state === 'review').length;
  const recorded = new Set([...entries, ...visits].map(entry => entry.assignment_id));
  const query = ordering ? '' : search.trim().toLocaleLowerCase('id');
  const skipByTask = new Map<string, SkipEntry[]>();
  for (const entry of skips) {
    const list = skipByTask.get(entry.assignment_id);
    if (list) list.push(entry);
    else skipByTask.set(entry.assignment_id, [entry]);
  }
  const available = (workspace?.tasks ?? []).filter(item => !recorded.has(item.id)
    && !skipByTask.get(item.id)?.some(entry => skipBlocksTask(entry, item)));
  const pickups = available.filter(item => item.kind !== 'VISIT');
  const visitTasks = available.filter(item => item.kind === 'VISIT');
  const tasksOfKind = taskKind === 'PICKUP' ? pickups : visitTasks;
  const orderedIds = taskOrder && taskOrder.period === period ? taskOrder.ids : undefined;
  const ranks = new Map((orderedIds ?? []).map((id, index) => [id, index]));
  const unranked = orderedIds?.length ?? 0;
  const tasks = tasksOfKind
    .filter(item => [item.owner_name, item.dukuh_name, item.qr_code].some(value => value.toLocaleLowerCase('id').includes(query)))
    .sort((first, second) => (ranks.get(first.id) ?? unranked) - (ranks.get(second.id) ?? unranked));
  const online = !offline && navigator.onLine;

  return (
    <div className="field-app">
      <AppHeader user={user} onLogout={() => onSignOut()} onProfile={() => navigateTo('profil')} />
      <main className="app-content">
        {page === 'profil' ? <AccountProfile user={user} offline={!navigator.onLine} /> : (
          <>
            <aside className="sync-bar" aria-label="Status sinkronisasi">
              <div>
                <span className={offline ? 'dot offline' : 'dot'} aria-hidden="true" />
                <strong>{offline ? 'Offline' : 'Terhubung'}</strong>
                <small>{queued} menunggu{pendingReview > 0 ? ' · ' + pendingReview + ' perlu ditinjau' : ''}</small>
              </div>
              <button className="secondary" type="button" disabled={working || changingTask} onClick={() => void sync()}>
                {working ? 'Menyinkronkan…' : 'Sinkronkan'}
              </button>
            </aside>

            {(queued > 0 || pendingReview > 0) && !recoveryOpen && (
              <button className="link compact" type="button" onClick={() => setRecoveryOpen(true)}>Tinjau antrean</button>
            )}
            {notice && <p className="notice" role="status">{notice}</p>}
            {error && <p className="alert" role="alert">{error}</p>}
            {recoveryOpen ? (
              <SyncRecovery entries={entries} visits={visits} skips={skips} corrections={corrections}
                online={navigator.onLine} busy={working || changingTask} onClose={() => setRecoveryOpen(false)}
                onRetry={target => void sync(target)} />
            ) : task ? (
              collecting ? (
                <CollectionForm key={task.id} task={task} onBack={() => setCollecting(false)}
                  onSave={(nominal, condition) => enqueueTask({ nominal, condition })} />
              ) : (
                <TaskDetail key={task.id} account={account} task={task} online={online} onBack={() => setTask(undefined)}
                  onCollect={() => setCollecting(true)} onVisit={enqueueTask} onSkip={(reason, notes) => enqueueTask({ reason, notes })} />
              )
            ) : tab === 'Beranda' ? (
              showRange ? (
                <RangePage account={account} offline={!online} revision={historyRevision} onBack={() => setShowRange(false)} />
              ) : (
                <>
                  <DashboardPage account={account} offline={!online} ready={ready} syncing={working} revision={historyRevision}
                    period={period} pickupCount={pickups.length} visitCount={visitTasks.length} onTasks={showTaskList}
                    onRange={() => setShowRange(true)} onSetoran={() => setTab('Setoran')} />
                  <InstallGuide />
                </>
              )
            ) : tab === 'Tugas' ? (
              <section>
                <div className="section-title">
                  <h1>Tugas lapangan</h1>
                  {workspace && <p>Periode {workspace.period} · diperbarui {time.format(workspace.fetchedAt)}</p>}
                </div>
                <div className="mode-switch" role="group" aria-label="Jenis tugas">
                  <button type="button" aria-pressed={taskKind === 'PICKUP'} onClick={() => setTaskKind('PICKUP')}>Penjemputan</button>
                  <button type="button" aria-pressed={taskKind === 'VISIT'} onClick={() => setTaskKind('VISIT')}>Kaleng nonaktif</button>
                </div>
                <div className="task-list-controls">
                  {!ordering && (
                    <>
                      <label className="sr-only" htmlFor="search">Cari nama, dukuh, atau kode kaleng</label>
                      <input id="search" type="search" placeholder="Cari nama, dukuh, atau kode kaleng"
                        value={search} onChange={event => setSearch(event.target.value)} />
                    </>
                  )}
                  {(ordering || tasksOfKind.length > 1) && (
                    <button className="secondary" type="button" disabled={!orderedIds || moving}
                      aria-pressed={ordering} onClick={() => setOrdering(value => !value)}>
                      {ordering ? 'Selesai atur urutan' : 'Atur urutan'}
                    </button>
                  )}
                </div>
                {!ready ? <p className="muted">Menyiapkan tugas…</p> : !workspace ? (
                  <p className="empty">Belum ada tugas yang tersedia offline. Sinkronkan selagi terhubung.</p>
                ) : tasks.length === 0 ? (
                  <p className="empty">{query ? 'Tugas tidak ditemukan.' : 'Tidak ada tugas tersisa di daftar ini.'}</p>
                ) : (
                  <ul className="task-list">
                    {tasks.map((item, index) => <li key={item.id}>
                      {ordering ? (
                        <div className="task-item task-order-item">
                          <span><strong>{item.owner_name}</strong><small>{item.dukuh_name || item.qr_code}</small></span>
                          <div className="task-order-buttons">
                            <button className="secondary" type="button" aria-label={'Naikkan urutan ' + item.owner_name}
                              disabled={moving || index === 0} onClick={() => void moveTask(item, tasks[index - 1], 'up')}>↑</button>
                            <button className="secondary" type="button" aria-label={'Turunkan urutan ' + item.owner_name}
                              disabled={moving || index === tasks.length - 1} onClick={() => void moveTask(item, tasks[index + 1], 'down')}>↓</button>
                          </div>
                        </div>
                      ) : (
                        <button className="task-item" type="button" disabled={changingTask || busy}
                          onClick={() => { if (item.kind === 'VISIT') openTask(item); else void find(item.qr_code); }}>
                          <span><strong>{item.owner_name}</strong><small>{item.dukuh_name || item.period}</small></span>
                          <span className="code">{item.qr_code}</span>
                        </button>
                      )}
                    </li>)}
                  </ul>
                )}
                {workspace && !ordering && available.length > 0 && (
                  <PeriodCompletion key={workspace.period} period={workspace.period} enabled={online && !working}
                    busy={changingTask} onClose={() => completePeriod(workspace.period)} />
                )}
              </section>
            ) : tab === 'Scan' ? (
              <section className="panel">
                <h1>Pindai kaleng</h1>
                <Scanner busy={busy} onCode={code => void find(code)} />
              </section>
            ) : tab === 'Setoran' ? (
              <SetoranPage user={user} offline={offline} pendingForPeriod={pendingForPeriod} refreshKey={historyRevision} />
            ) : (
              <>
                <div className="mode-switch history-switch" role="group" aria-label="Jenis riwayat">
                  {historyViews.map(view => <button key={view} type="button" aria-pressed={historyView === view}
                    disabled={changingTask} onClick={() => setHistoryView(view)}>{view}</button>)}
                </div>
                {historyView === 'Terjemput' ? (
                  <CollectionHistory account={account} entries={entries} corrections={corrections} offline={offline}
                    refreshKey={historyRevision} canWrite={canWrite} afterSave={afterCorrection} />
                ) : historyView === 'Tidak dijemput' ? (
                  <UncollectedHistory account={account} period={workspace?.period} offline={offline}
                    entries={skips} revision={historyRevision} onReopen={reopenTask} />
                ) : (
                  <VisitHistory account={account} entries={visits} offline={offline} revision={historyRevision} />
                )}
              </>
            )}
          </>
        )}
      </main>
      <nav className="bottom-nav" aria-label="Navigasi petugas">
        {tabs.map(item => <button key={item} type="button" className={item === 'Scan' ? 'nav-scan' : undefined} aria-current={page !== 'profil' && tab === item ? 'page' : undefined} disabled={changingTask}
          onClick={() => { setTab(item); setTask(undefined); setRecoveryOpen(false); setShowRange(false); setOrdering(false); setNotice(''); setError(''); }}>
          <Icon tab={item} /><span>{item}</span>
        </button>)}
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

  const verify = useCallback((user: PwaUser) => {
    setSession(recordSession(user));
    setNotice('');
  }, []);

  const signOut = useCallback((reason?: string) => {
    try {
      localStorage.setItem(logoutKey, 'pending');
      localStorage.removeItem(markerKey);
    } finally {
      setSession(null);
      setInitiallyOffline(false);
      setNotice(reason ?? '');
      void finishLogout().catch(() => {});
    }
  }, []);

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
        if (connectionFailed(failure) && cached && !localStorage.getItem(logoutKey) && canRestoreOffline(cached.verifiedAt)) {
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

  const destination = session && pageForRole(session.user.role, requested);

  return (
    <>
      <UpdateNotice update={update} />
      <div inert={update.applying}>
        {initializing ? (
          <main className="startup" role="status">Membuka Lazisnu…</main>
        ) : session && destination ? (
          <>
            {destination.denied && <p className="session-notice" role="status">Tautan ini tidak tersedia untuk peran akun Anda.</p>}
            {session.user.role === 'PETUGAS' ? (
              <FieldApp key={session.user.id} session={session} page={destination.page} onSignOut={signOut}
                onVerify={verify} initiallyOffline={initiallyOffline} />
            ) : (
              <OfficeApp key={session.user.id + ':' + session.user.role} user={session.user}
                page={destination.page} onLogout={() => signOut()} />
            )}
          </>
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
