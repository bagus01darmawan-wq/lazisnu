import test from 'node:test';
import assert from 'node:assert/strict';
import { makeOfflineNodeProcessor } from '../node_modules/@whiskeysockets/baileys/lib/Utils/offline-node-processor.js';

// No socket or WhatsApp account: exercise the pinned dependency's real queue.
test('handler antrean offline tetap berjalan setelah socket palsu dinyatakan tertutup', async () => {
  let open = true;
  let release;
  let started;
  let finished;
  const gate = new Promise((resolve) => { release = resolve; });
  const ready = new Promise((resolve) => { started = resolve; });
  const done = new Promise((resolve) => { finished = resolve; });
  const errors = [];
  const processor = makeOfflineNodeProcessor(new Map([['message', async () => {
    started();
    await gate;
    finished();
  }]]), { isWsOpen: () => open, onUnexpectedError: (error) => errors.push(error), yieldToEventLoop: async () => {} });
  try {
    processor.enqueue('message', {});
    await ready;
    open = false;
    let completed = false;
    void done.then(() => { completed = true; });
    await Promise.resolve();
    assert.equal(completed, false);
    release();
    await done;
    assert.deepEqual(errors, []);
  } finally {
    release();
  }
});
