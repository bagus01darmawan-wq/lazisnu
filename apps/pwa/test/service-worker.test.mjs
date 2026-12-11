import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../src/service-worker.js', import.meta.url), 'utf8');

test('service worker hanya menerima aktivasi dari halaman satu origin', async () => {
  const origin = 'https://pwa.example.test';
  const listeners = new Map();
  let activations = 0;
  runInNewContext(source, {
    self: {
      location: { origin },
      addEventListener: (type, listener) => listeners.set(type, listener),
      skipWaiting: async () => { activations++; },
    },
  });
  const observed = [];
  const deliver = (senderOrigin, clientType, type = 'ACTIVATE_PWA_UPDATE') => listeners.get('message')({
    origin: senderOrigin,
    source: clientType ? { type: clientType } : null,
    data: { type },
    waitUntil: work => observed.push(work),
  });

  deliver('https://other.example.test', 'window');
  deliver(origin, 'worker');
  deliver(origin, null);
  deliver(origin, 'window', 'UNRECOGNIZED');
  assert.equal(activations, 0);
  assert.equal(observed.length, 0);

  deliver(origin, 'window');
  await Promise.all(observed);
  assert.equal(activations, 1);
  assert.equal(observed.length, 1);
});
