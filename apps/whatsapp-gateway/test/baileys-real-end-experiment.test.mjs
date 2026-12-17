import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import pino from 'pino';
import makeWASocket, { initAuthCreds } from '@whiskeysockets/baileys';
import { WebSocketClient } from '../node_modules/@whiskeysockets/baileys/lib/Socket/Client/websocket.js';

// Characterization of the pinned dependency, not a gateway shutdown guarantee.
// Replace WebSocket connect/close before constructing the real Baileys socket.
// No network, real account, or persisted credentials.
function fakeSocket(t, readyState, close) {
  t.mock.method(WebSocketClient.prototype, 'connect', function () {
    this.socket = { readyState };
  });
  t.mock.method(WebSocketClient.prototype, 'close', close);
  return makeWASocket({
    logger: pino({ level: 'silent' }),
    auth: { creds: initAuthCreds(), keys: { async get() { return {}; }, async set() {} } },
    shouldSyncHistoryMessage: () => false,
  });
}

test('Baileys end kedua tidak menunggu penutupan transport pertama', async (t) => {
  const gate = Promise.withResolvers();
  let closeCalls = 0;
  const socket = fakeSocket(t, 1, async function () {
    closeCalls += 1;
    await gate.promise;
    this.socket = null;
  });
  let firstDone = false;
  let secondDone = false;
  const first = socket.end(undefined).then(() => { firstDone = true; });
  let second;
  try {
    assert.equal(closeCalls, 1);
    second = socket.end(undefined).then(() => { secondDone = true; });
    await setImmediate();
    assert.equal(secondDone, true);
    assert.equal(firstDone, false);
    assert.equal(closeCalls, 1);
  } finally {
    gate.resolve();
    await Promise.all([first, second]);
  }
  assert.equal(firstDone, true);
});

test('Baileys end tidak memanggil close lagi jika transport sudah closing', async (t) => {
  let closeCalls = 0;
  const socket = fakeSocket(t, 2, async () => { closeCalls += 1; });
  await socket.end(undefined);
  assert.equal(closeCalls, 0);
  assert.equal(socket.ws.isClosing, true);
});
