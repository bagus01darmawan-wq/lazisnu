import { assertGatewayApiTokens, createApp } from './app.js';
import { openSessionStore } from './session-store.js';
import { installDependencyGuard } from './dependency-guard.js';
import { createBaileysTransportFactory } from './baileys-transport.js';
import { createConnectionManager } from './connection-manager.js';
import { recoverEligibleSessions, superviseMappedReconnect } from './recovery.js';
import { createBranchDirectory } from './branch-directory.js';
import { openDashboardAccounts } from './dashboard-accounts.js';
import { createDashboard } from './dashboard.js';
import { createMessageQueue } from './message-queue.js';
import { isMonitoringEnvironment } from './monitoring.js';
import path from 'node:path';

async function main() {
  const directory = process.env.WA_SESSION_DIR;
  const encodedKey = process.env.WA_SESSION_KEY;
  const token = process.env.WA_GATEWAY_TOKEN;
  const queueToken = process.env.WA_GATEWAY_QUEUE_TOKEN;
  const portValue = process.env.WA_GATEWAY_PORT ?? '3100';
  const experimental = process.env.WA_GATEWAY_EXPERIMENTAL_SOCKET ?? '0';
  const autoRecover = process.env.WA_GATEWAY_AUTO_RECOVER ?? '0';
  const directoryUrl = process.env.WA_GATEWAY_DIRECTORY_URL;
  const directoryToken = process.env.WA_GATEWAY_DIRECTORY_TOKEN;
  const dashboardPortValue = process.env.WA_DASHBOARD_PORT;
  const dashboardDir = process.env.WA_DASHBOARD_DIR;
  const dashboardKeyValue = process.env.WA_DASHBOARD_KEY;
  if (!directory || !encodedKey || !/^[A-Za-z0-9+/]{43}=$/.test(encodedKey) || !token || !/^\d{1,5}$/.test(portValue) || !['0', '1'].includes(experimental) || !['0', '1'].includes(autoRecover) || (autoRecover === '1' && experimental !== '1')) {
    throw new Error('Invalid configuration');
  }
  const monitoringEnvironment = process.env.WA_GATEWAY_MONITOR_ENV;
  if (monitoringEnvironment !== undefined && !isMonitoringEnvironment(monitoringEnvironment)) throw new Error('Invalid monitoring environment');
  assertGatewayApiTokens(token, queueToken, directoryToken);
  if (!!directoryUrl !== !!directoryToken || (directoryToken && directoryToken === token)) throw new Error('Invalid directory configuration');
  const branchDirectory = directoryUrl && directoryToken ? createBranchDirectory(directoryUrl, directoryToken) : undefined;
  const key = Buffer.from(encodedKey, 'base64');
  const port = Number(portValue);
  if (key.length !== 32 || key.toString('base64') !== encodedKey || port < 1 || port > 65535) throw new Error('Invalid configuration');
  const store = await openSessionStore(directory, key);
  let dashboardAccounts: Awaited<ReturnType<typeof openDashboardAccounts>> | undefined;
  let dashboardPort: number | undefined;
  try {
    const requested = !!dashboardPortValue || !!dashboardDir || !!dashboardKeyValue;
    if (requested) {
      if (!dashboardPortValue || !/^\d{1,5}$/.test(dashboardPortValue) || !dashboardDir || !dashboardKeyValue ||
          !/^[A-Za-z0-9+/]{43}=$/.test(dashboardKeyValue) || path.resolve(dashboardDir) === path.resolve(directory)) throw new Error('Invalid dashboard configuration');
      dashboardPort = Number(dashboardPortValue);
      const dashboardKey = Buffer.from(dashboardKeyValue, 'base64');
      try {
        if (dashboardPort < 1 || dashboardPort > 65535 || dashboardPort === port || dashboardKey.length !== 32 ||
            dashboardKey.toString('base64') !== dashboardKeyValue || dashboardKey.equals(key)) throw new Error('Invalid dashboard configuration');
        dashboardAccounts = await openDashboardAccounts(dashboardDir, dashboardKey);
      } finally { dashboardKey.fill(0); }
    }
  } catch (error) { await store.close(); key.fill(0); throw error; }
  let manager: ReturnType<typeof createConnectionManager> | undefined;
  const guard = experimental === '1' ? installDependencyGuard({
    onFatal() {
      void manager?.fenceAll();
      try { process.stderr.write('Gangguan dekripsi library terdeteksi; semua koneksi dihentikan untuk pemeriksaan.\n'); } catch { /* No sensitive output. */ }
    }
  }) : undefined;
  if (guard) manager = createConnectionManager(store, createBaileysTransportFactory(guard));
  const queue = manager && branchDirectory ? createMessageQueue(store, manager, branchDirectory) : undefined;
  const app = createApp(store, token, manager, branchDirectory, queue, queueToken, monitoringEnvironment);
  const dashboard = dashboardAccounts && dashboardPort ? createDashboard(dashboardAccounts, store, branchDirectory, manager, dashboardPort, queue) : undefined;
  let stopping = false;
  const startupAbort = new AbortController();
  const stop = () => {
    if (stopping) return;
    stopping = true;
    startupAbort.abort();
    void (async () => { if (queue) await queue.close(); if (dashboard) await dashboard.close(); await app.close(); })().then(() => {
      guard?.restore();
      key.fill(0);
    }).catch(() => {
      process.stderr.write('Penghentian koneksi gagal; periksa status gateway.\n');
      key.fill(0);
      process.exitCode = 1;
    });
  };
  const unexpected = () => {
    process.exitCode = 1;
    guard?.fatal();
    try { process.stderr.write('Gateway berhenti karena kesalahan; detail sensitif disamarkan.\n'); } catch { /* No sensitive output. */ }
    stop();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.on('uncaughtException', unexpected);
  process.on('unhandledRejection', unexpected);
  try {
    // Loopback only until an authenticated, encrypted deployment is designed.
    await app.listen({ host: '127.0.0.1', port });
    if (dashboard && dashboardPort) await dashboard.listen({ host: '127.0.0.1', port: dashboardPort });
    process.stdout.write(experimental === '1'
      ? 'Gateway berjalan pada loopback; koneksi WhatsApp eksperimental.\n'
      : 'Gateway berjalan pada loopback; koneksi WhatsApp dinonaktifkan.\n');
    if (queue) await queue.start();
    if (startupAbort.signal.aborted) return;
    const currentManager = manager;
    let autoRecoveryStarted = false;
    const startOptionalRecovery = () => {
      if (autoRecover !== '1' || !currentManager || autoRecoveryStarted || startupAbort.signal.aborted) return;
      autoRecoveryStarted = true;
      void recoverEligibleSessions(store, currentManager, { signal: startupAbort.signal }).then((result) => {
        if (startupAbort.signal.aborted) return;
        process.stdout.write(`Pemulihan: dicoba=${result.candidates} dimulai=${result.started} gagal=${result.failed} perlu-pemeriksaan=${result.blocked}.\n`);
      }).catch(() => {
        if (startupAbort.signal.aborted) return;
        void currentManager.fenceAll();
        process.stderr.write('Pemulihan tidak dapat diperiksa; koneksi dihentikan untuk keselamatan.\n');
      });
    };
    if (currentManager && branchDirectory) {
      void superviseMappedReconnect(store, currentManager, branchDirectory, {
        waitForDirectory: true,
        signal: startupAbort.signal,
        timeoutMs: 90_000,
        onStatus(status, detail) {
          process.stdout.write(`Kesiapan direktori: ${status} (percobaan=${detail?.attempts ?? 0}).\n`);
        },
        onCycle(result) {
          if (startupAbort.signal.aborted) return;
          process.stdout.write(`Sambungan nomor ranting: dicoba=${result.candidates} dimulai=${result.started} gagal=${result.failed} dilewati=${result.skipped ?? 0} status=${result.status ?? 'ready'}.\n`);
          if (result.status === 'configuration_error') process.stderr.write('Direktori menolak konfigurasi/token; periksa variabel lingkungan sebelum mencoba lagi.\n');
          if (result.status === 'not_ready') process.stderr.write('Direktori belum siap; koneksi WhatsApp belum dibuktikan dan akan dicoba kembali.\n');
          startOptionalRecovery();
        },
      }).catch(() => {
        if (startupAbort.signal.aborted) return;
        process.stderr.write('Sambungan nomor ranting tidak dapat dimulai.\n');
        startOptionalRecovery();
      });
    } else startOptionalRecovery();
  } catch {
    try { if (dashboard) await dashboard.close(); await app.close(); } finally { guard?.restore(); key.fill(0); }
    throw new Error('Unable to start');
  }
}

main().catch(() => {
  process.stderr.write('Gateway tidak dapat dimulai; periksa konfigurasi dan izin penyimpanan.\n');
  process.exitCode = 1;
});
