import { openDashboardAccounts } from './dashboard-accounts.js';

// Explicit one-time initializer. No defaults and no automatic reinitialization.
async function main() {
  const directory = process.env.WA_DASHBOARD_DIR;
  const encodedKey = process.env.WA_DASHBOARD_KEY;
  const username = process.env.WA_DASHBOARD_INIT_USERNAME;
  const password = process.env.WA_DASHBOARD_INIT_PASSWORD;
  if (!directory || !encodedKey || !/^[A-Za-z0-9+/]{43}=$/.test(encodedKey) || !username || !password) throw new Error('Invalid setup');
  const key = Buffer.from(encodedKey, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encodedKey) throw new Error('Invalid setup');
  try {
    const store = await openDashboardAccounts(directory, key, { username, password });
    await store.close();
    process.stdout.write('Akun admin awal dibuat. Wajib ganti sandi saat masuk.\n');
  } finally { key.fill(0); }
}
main().catch(() => { process.stderr.write('Inisialisasi gagal; periksa konfigurasi dan direktori. Tidak ada file yang ditimpa.\n'); process.exitCode = 1; });
