// Detect drift from a reviewed inventory; it does not establish provenance or
// completeness of the inventory. This command never rewrites the baseline.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isApprovedOfflinePatch, SOCKET_RELATIVE_PATH } from './offline-batch-patch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageRoot = path.resolve(process.argv[2] ?? path.join(root, 'node_modules/@whiskeysockets/baileys'));
const inventoryPath = path.resolve(process.argv[3] ?? path.join(root, 'audit/baileys-async-inventory.json'));
const inventory = JSON.parse(await readFile(inventoryPath, 'utf8'));
const pkg = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
if (pkg.version !== inventory.version || pkg.version !== '7.0.0-rc14') throw new Error('Baileys version mismatch');
if (!Array.isArray(inventory.files) || !inventory.files.length) throw new Error('Inventory is empty');
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const lists = await Promise.all(entries.map((entry) => {
    const target = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Unexpected symbolic link in package');
    return entry.isDirectory() ? files(target) : entry.isFile() && entry.name.endsWith('.js') ? [target] : [];
  }));
  return lists.flat();
}
const expected = new Map();
for (const entry of inventory.files) {
  if (typeof entry.file !== 'string' || !/^lib\/(?!.*(?:^|\/)\.\.(?:\/|$)).+\.js$/.test(entry.file) || !/^[a-f0-9]{64}$/.test(entry.sha256) || expected.has(entry.file)) throw new Error('Invalid inventory');
  expected.set(entry.file, entry.sha256);
}
const actual = await files(path.join(packageRoot, 'lib'));
if (actual.length !== expected.size) throw new Error('Baileys file set differs from inventory');
for (const file of actual) {
  const name = path.relative(packageRoot, file).split(path.sep).join('/');
  const digest = createHash('sha256').update(await readFile(file)).digest('hex');
  if (expected.get(name) !== digest && !(name === SOCKET_RELATIVE_PATH && isApprovedOfflinePatch(await readFile(file, 'utf8')))) {
    throw new Error(`Baileys source differs: ${name}`);
  }
}
process.stdout.write(`Verified ${actual.length} JavaScript files against the pinned inventory and approved local patch; audit coverage is not verified.\n`);
