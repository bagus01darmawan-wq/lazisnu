import test from 'node:test';
import assert from 'node:assert/strict';
import { createMessageQueue } from '../dist/message-queue.js';

test('queue tidak menjadwalkan timer jika ditutup saat startup menunggu storage', async () => {
  let entered;
  let release;
  const ready = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const store = { async mutateQueue() { entered(); await gate; } };
  const manager = { onReceipt() { return () => {}; }, onReceiptObservation() { return () => {}; } };
  const queue = createMessageQueue(store, manager, {});
  const original = globalThis.setInterval;
  const scheduled = [];
  globalThis.setInterval = (...args) => { const timer = original(...args); scheduled.push(timer); return timer; };
  try {
    const starting = queue.start();
    await ready;
    await queue.close();
    release();
    await starting;
    assert.equal(scheduled.length, 0);
  } finally {
    release();
    globalThis.setInterval = original;
    for (const timer of scheduled) clearInterval(timer);
  }
});
