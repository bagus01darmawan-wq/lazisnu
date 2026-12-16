import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { isApprovedOfflinePatch } from '../scripts/offline-batch-patch.mjs';

const exec = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/verify-baileys-inventory.mjs', import.meta.url));
test('verifikasi inventaris mendeteksi perubahan isi dan daftar file tanpa memperbarui baseline', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wa-inventory-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const pkg = path.join(dir, 'pkg');
  const inventory = path.join(dir, 'inventory.json');
  const file = path.join(pkg, 'lib', 'source.js');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(path.join(pkg, 'package.json'), JSON.stringify({ version: '7.0.0-rc14' }));
  await writeFile(file, 'original');
  await writeFile(inventory, JSON.stringify({ version: '7.0.0-rc14', files: [{ file: 'lib/source.js', sha256: createHash('sha256').update('original').digest('hex') }] }));
  const verify = () => exec(process.execPath, [script, pkg, inventory]);
  await verify();
  await writeFile(file, 'modified');
  await assert.rejects(verify());
  await writeFile(file, 'original');
  await writeFile(path.join(pkg, 'lib', 'new.js'), 'extra');
  await assert.rejects(verify());
  await rm(path.join(pkg, 'lib', 'new.js'));
  await verify();
});

test('inventaris hanya menerima hash persis dari backport offline yang disetujui', async () => {
  const source = await readFile(new URL('../node_modules/@whiskeysockets/baileys/lib/Socket/socket.js', import.meta.url), 'utf8');
  assert.equal(isApprovedOfflinePatch(source), true);
});
