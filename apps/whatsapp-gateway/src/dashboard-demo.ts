import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDashboardAccounts } from './dashboard-accounts.js';
import { openSessionStore } from './session-store.js';
import { createDashboard } from './dashboard.js';
import type { BranchDirectory } from './branch-directory.js';

// Deliberately isolated throwaway demonstration: no network except loopback,
// no WhatsApp transport, no external backend, no real account or session path.
async function main() {
  const portString = process.env.WA_DASHBOARD_DEMO_PORT ?? '3175';
  if (!/^\d{1,5}$/.test(portString)) throw new Error('Invalid port');
  const port = Number(portString); if (port < 1 || port > 65535) throw new Error('Invalid port');
  const root = await mkdtemp(path.join(tmpdir(), 'wa-gateway-demo-'));
  const accountDir = path.join(root, 'accounts'); const sessionDir = path.join(root, 'sessions');
  const accountKey = randomBytes(32); const sessionKey = randomBytes(32);
  let accounts: Awaited<ReturnType<typeof openDashboardAccounts>> | undefined;
  let store: Awaited<ReturnType<typeof openSessionStore>> | undefined;
  let dashboard: ReturnType<typeof createDashboard> | undefined;
  let stopping = false;
  async function cleanup() {
    if (stopping) return; stopping = true;
    try {
      if (dashboard) await dashboard.close(); else if (accounts) await accounts.close();
      if (store) await store.close();
      await rm(root, { recursive: true, force: true });
    } finally { accountKey.fill(0); sessionKey.fill(0); }
  }
  try {
    await mkdir(accountDir, { mode: 0o700 }); await mkdir(sessionDir, { mode: 0o700 });
    accounts = await openDashboardAccounts(accountDir, accountKey, { username: 'admin.demo', password: 'contoh-sandi-awal-admin' });
    const bootstrap = await accounts.authenticate('admin.demo', 'contoh-sandi-awal-admin');
    if (!bootstrap) throw new Error('Demo setup failed');
    await accounts.changePassword(bootstrap.id, bootstrap.version, 'contoh-sandi-admin-123', false);
    const admin = await accounts.authenticate('admin.demo', 'contoh-sandi-admin-123');
    if (!admin) throw new Error('Demo setup failed');
    const branches = [
      { id: randomUUID(), name: 'Ranting Contoh A', code: 'CONTOH-A' },
      { id: randomUUID(), name: 'Ranting Contoh B', code: 'CONTOH-B' },
    ];
    await accounts.create(admin, { username: 'ranting.demo', password: 'contoh-sandi-ranting-123', role: 'branch', branchId: branches[0].id });
    const directory: BranchDirectory = { async list() { return branches; }, async find(id) { return branches.find((item) => item.id === id); } };
    store = await openSessionStore(sessionDir, sessionKey);
    const sessions: string[] = [];
    for (const number of ['10000000001', '10000000002', '10000000003']) {
      const id = await store.create(); const creds = await store.loadCredentials(id);
      Object.assign(creds, { registered: true, me: { id: `${number}@s.whatsapp.net` }, account: {} });
      await store.saveCredentials(id, creds); sessions.push(id);
    }
    await store.setBranchMapping(branches[0].id, { primary: sessions[0], backup: sessions[1] });
    await store.setBranchMapping(branches[1].id, { primary: sessions[2], backup: null });
    dashboard = createDashboard(accounts, store, directory, undefined, port);
    await dashboard.listen({ host: '127.0.0.1', port });
    process.stdout.write(`DEMO LOKAL, DATA PALSU — buka http://127.0.0.1:${port}\n` +
      'Admin contoh: admin.demo / contoh-sandi-admin-123\n' +
      'Pengurus contoh: ranting.demo / contoh-sandi-ranting-123 (wajib ganti saat masuk)\n' +
      'Tidak terhubung ke WhatsApp atau backend. Tekan Ctrl+C untuk mengakhiri dan menghapus data demo.\n');
    const stop = () => { void cleanup().catch(() => { process.stderr.write('Demo tidak berhenti bersih; data contoh mungkin tertinggal.\n'); process.exitCode = 1; }); };
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
  } catch (error) { await cleanup(); throw error; }
}
main().catch(() => { process.stderr.write('Demo tidak dapat dimulai; periksa apakah port tersedia.\n'); process.exitCode = 1; });
