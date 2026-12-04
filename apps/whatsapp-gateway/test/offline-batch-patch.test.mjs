import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  BAILEYS_VERSION,
  ORIGINAL_SOCKET_SHA256,
  PATCHED_SOCKET_SHA256,
  patchOfflineBatchSource,
} from '../scripts/offline-batch-patch.mjs';

test('backport pinned Baileys source requests every batch and stops after catch-up or close', async () => {
  const source = await readFile(new URL('../node_modules/@whiskeysockets/baileys/lib/Socket/socket.js', import.meta.url), 'utf8');
  assert.equal(BAILEYS_VERSION, '7.0.0-rc14');
  assert.equal(patchOfflineBatchSource(source), source);
  assert.match(source, /offlineStanzas >= 100/);
  assert.match(source, /offline catch-up not finished yet/);
  assert.match(source, /offlineDone = true/);
  assert.match(source, /clearInterval\(offlineTimer\)/);
});

test('backport is idempotent and rejects any modification of the pinned source', async () => {
  const patched = await readFile(new URL('../node_modules/@whiskeysockets/baileys/lib/Socket/socket.js', import.meta.url), 'utf8');
  assert.notEqual(ORIGINAL_SOCKET_SHA256, PATCHED_SOCKET_SHA256);
  assert.equal(patchOfflineBatchSource(patched), patched);
  assert.throws(() => patchOfflineBatchSource(patched.replace('offlineStanzas >= 100', 'offlineStanzas >= 101')));
});
