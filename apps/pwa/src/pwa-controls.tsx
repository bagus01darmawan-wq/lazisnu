import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { hasPendingWrites, subscribeToWrites } from './app-activity.ts';

type UpdatePhase = 'idle' | 'waiting' | 'activating' | 'reload';

export function usePwaUpdate() {
  const [phase, setPhase] = useState<UpdatePhase>('idle');
  const [error, setError] = useState('');
  const writing = useSyncExternalStore(subscribeToWrites, hasPendingWrites);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const requestedHere = useRef(false);
  const timeout = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const workers = navigator.serviceWorker;
    let active = true;
    let controller = workers.controller;
    let releaseListeners: (() => void) | undefined;

    function controllerChanged() {
      const next = workers.controller;
      if (next && next !== controller && (controller || requestedHere.current)) {
        window.clearTimeout(timeout.current);
        setError('');
        setPhase('reload');
      }
      controller = next;
    }

    workers.addEventListener('controllerchange', controllerChanged);

    const register = () => workers.register('/sw.js', { updateViaCache: 'none' });
    void workers.getRegistration().then(existing => existing ?? register()).then(registered => {
      if (!active) return;
      registration.current = registered;
      let installing: ServiceWorker | null = null;
      let lastCheck = 0;

      function showWaiting() {
        if (registered.waiting && (workers.controller || registered.active)) {
          setPhase(previous => previous === 'idle' ? 'waiting' : previous);
        }
      }

      function workerStateChanged() {
        showWaiting();
      }

      function updateFound() {
        installing?.removeEventListener('statechange', workerStateChanged);
        installing = registered.installing;
        installing?.addEventListener('statechange', workerStateChanged);
        showWaiting();
      }

      function checkForUpdate() {
        if (!navigator.onLine || document.hidden || Date.now() - lastCheck < 30000) return;
        lastCheck = Date.now();
        void registered.update().then(showWaiting).catch(() => {});
      }

      registered.addEventListener('updatefound', updateFound);
      document.addEventListener('visibilitychange', checkForUpdate);
      window.addEventListener('pageshow', checkForUpdate);
      window.addEventListener('online', checkForUpdate);
      const updateTimer = window.setInterval(checkForUpdate, 300000);
      updateFound();
      checkForUpdate();

      releaseListeners = () => {
        installing?.removeEventListener('statechange', workerStateChanged);
        registered.removeEventListener('updatefound', updateFound);
        document.removeEventListener('visibilitychange', checkForUpdate);
        window.removeEventListener('pageshow', checkForUpdate);
        window.removeEventListener('online', checkForUpdate);
        window.clearInterval(updateTimer);
        registration.current = undefined;
      };
    }).catch(() => {});

    return () => {
      active = false;
      window.clearTimeout(timeout.current);
      workers.removeEventListener('controllerchange', controllerChanged);
      releaseListeners?.();
    };
  }, []);

  useEffect(() => {
    if (phase === 'reload' && requestedHere.current && !writing && !hasPendingWrites()) {
      window.location.reload();
    }
  }, [phase, writing]);

  function apply() {
    if (hasPendingWrites() || requestedHere.current) return;
    if (phase === 'reload') {
      window.location.reload();
      return;
    }
    const waiting = registration.current?.waiting;
    if (!waiting) {
      setPhase('reload');
      return;
    }
    requestedHere.current = true;
    setError('');
    setPhase('activating');
    timeout.current = window.setTimeout(() => {
      requestedHere.current = false;
      setPhase(registration.current?.waiting ? 'waiting' : 'reload');
      setError('Pembaruan belum terkonfirmasi. Coba lagi saat aplikasi siap.');
    }, 15000);
    waiting.postMessage({ type: 'ACTIVATE_PWA_UPDATE' });
  }

  const applying = phase === 'activating' || (phase === 'reload' && requestedHere.current);
  return { phase, writing, applying, error, apply };
}

export function UpdateNotice({ update }: { update: ReturnType<typeof usePwaUpdate> }) {
  if (update.phase === 'idle') return null;
  const message = update.applying
    ? 'Menerapkan versi baru…'
    : update.writing ? 'Tunggu penyimpanan selesai.' : 'Simpan pengisian yang masih terbuka sebelum memperbarui.';
  return (
    <aside className="update-notice" aria-label="Pembaruan Lazisnu">
      <div role="status">
        <strong>Versi baru tersedia</strong>
        <p>{update.error || message}</p>
      </div>
      <button className="secondary" type="button" disabled={update.writing || update.applying} onClick={update.apply}>
        {update.applying ? 'Memperbarui…' : update.phase === 'reload' ? 'Muat ulang' : 'Perbarui'}
      </button>
    </aside>
  );
}

function openedFromHomeScreen() {
  const ios = navigator as Navigator & { standalone?: boolean };
  return ios.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

export function InstallGuide() {
  const [installed, setInstalled] = useState(openedFromHomeScreen);
  useEffect(() => {
    const mode = window.matchMedia('(display-mode: standalone)');
    const updated = () => setInstalled(openedFromHomeScreen());
    mode.addEventListener('change', updated);
    return () => mode.removeEventListener('change', updated);
  }, []);

  if (installed) return null;
  return (
    <details className="install-guide">
      <summary>Pasang Lazisnu di iPhone</summary>
      <ol>
        <li>Buka alamat Lazisnu PWA di Safari.</li>
        <li>Pilih <strong>Bagikan</strong>, lalu <strong>Tambah ke Layar Utama</strong>.</li>
        <li>Aktifkan <strong>Buka sebagai app web</strong> jika tersedia, lalu ketuk <strong>Tambah</strong>.</li>
        <li>Buka ikon Lazisnu dan masuk saat internet tersedia agar tugas dapat disiapkan untuk penggunaan offline.</li>
      </ol>
      <p className="muted">Jika pilihan pemasangan tersembunyi, buka <strong>Edit Tindakan</strong> di menu Bagikan.</p>
    </details>
  );
}
