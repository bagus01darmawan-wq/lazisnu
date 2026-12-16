import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BAILEYS_VERSION,
  SOCKET_RELATIVE_PATH,
  isApprovedOfflinePatch,
  patchOfflineBatchSource,
} from './offline-batch-patch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageRoot = path.join(root, 'node_modules/@whiskeysockets/baileys');
const metadata = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
if (metadata.version !== BAILEYS_VERSION) throw new Error('Baileys version mismatch; offline-sync patch was not applied');

const socketPath = path.join(packageRoot, SOCKET_RELATIVE_PATH);
const source = await readFile(socketPath, 'utf8');
if (isApprovedOfflinePatch(source)) {
  process.stdout.write(`Verified the pinned Baileys offline-sync patch (${BAILEYS_VERSION}).\n`);
} else {
  const patched = patchOfflineBatchSource(source);
  await writeFile(socketPath, patched);
  process.stdout.write(`Applied the reviewed Baileys offline-sync patch (${BAILEYS_VERSION}).\n`);
}
