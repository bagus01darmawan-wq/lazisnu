import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { decodeBinaryNode, encodeBinaryNode } from '@whiskeysockets/baileys';
import { applyDeliveryReceipt, jobReceipt, receiptFromMessageAck, receiptFromStatus } from '../dist/delivery-receipts.js';
import { openSessionStore } from '../dist/session-store.js';

const makeJob = (status = 'waiting_retry') => ({ id:'job', branch:'branch', phone:'628123456789', text:'uji', kind:'text', created:1, expires:10000, status, nextAt:100, activeSession:'session-a', activeCount:1, visited:[], eventSignature:'', eventSeen:false, attempts:[{id:'attempt',session:'session-a',messageId:'message-a',started:1,result:'unknown'}] });

test('Baileys status mapping distinguishes server, delivery and read', () => {
  assert.equal(receiptFromStatus(2), 'server'); assert.equal(receiptFromStatus(3), 'delivered');
  assert.equal(receiptFromStatus(4), 'read'); assert.equal(receiptFromStatus(5), undefined);
  for (const status of [0, 1, undefined, null, 6, '3']) assert.equal(receiptFromStatus(status), undefined);
});

test('decoded message ACKs distinguish acceptance and rejection without treating other nodes as ACKs', async () => {
  const attrs = { class: 'message', id: 'message-a' };
  const decode = (tag, attributes) => decodeBinaryNode(encodeBinaryNode({ tag, attrs: attributes }));
  assert.equal(receiptFromMessageAck(await decode('ack', attrs)), 'server');
  assert.equal(receiptFromMessageAck(await decode('ack', { ...attrs, error: '0' })), 'server');
  assert.equal(receiptFromMessageAck(await decode('ack', { ...attrs, error: '463' })), 'rejected');
  assert.equal(receiptFromMessageAck(await decode('ack', { ...attrs, error: 'unknown' })), undefined);
  assert.equal(receiptFromMessageAck(await decode('ack', { ...attrs, class: 'receipt' })), undefined);
  assert.equal(receiptFromMessageAck(await decode('ack', { class: 'message' })), undefined);
  assert.equal(receiptFromMessageAck(await decode('receipt', attrs)), undefined);
});

test('receipt matches both session and message ID and advances monotonically', () => {
  const job = makeJob();
  assert.equal(applyDeliveryReceipt([job], 'session-b', 'message-a', 'read', 2), false);
  assert.equal(applyDeliveryReceipt([job], 'session-a', 'other', 'read', 2), false);
  assert.equal(job.status, 'waiting_retry');
  assert.equal(applyDeliveryReceipt([job], 'session-a', 'message-a', 'delivered', 3), true);
  assert.equal(job.status, 'submitted'); assert.equal(job.nextAt, 0);
  assert.equal(job.attempts[0].receipt, 'delivered');
  applyDeliveryReceipt([job], 'session-a', 'message-a', 'server', 4);
  assert.equal(job.attempts[0].receipt, 'delivered'); assert.equal(job.attempts[0].receiptAt, 3);
  applyDeliveryReceipt([job], 'session-a', 'message-a', 'read', 5);
  assert.equal(job.attempts[0].receipt, 'read'); assert.equal(job.attempts[0].receiptAt, 5);
});

test('late receipt preserves cancellation and expiry while recording delivery', () => {
  for (const status of ['cancelled', 'expired']) {
    const job = makeJob(status);
    applyDeliveryReceipt([job], 'session-a', 'message-a', 'delivered', 3);
    assert.equal(job.status, status); assert.equal(job.attempts[0].receipt, 'delivered');
  }
  const unknown = makeJob('unknown');
  applyDeliveryReceipt([unknown], 'session-a', 'message-a', 'server', 3);
  assert.equal(unknown.status, 'submitted');
});

test('a rejection applies to its own attempt and cannot override confirmed delivery', () => {
  const job = makeJob('submitted');
  const [first] = job.attempts;
  const second = { ...first, id: 'attempt-b', session: 'session-b', messageId: 'message-b', result: 'submitted' };
  job.attempts.push(second);
  applyDeliveryReceipt([job], first.session, first.messageId, 'rejected', 2);
  assert.equal(first.receipt, 'rejected');
  assert.equal(jobReceipt(job), null);
  applyDeliveryReceipt([job], second.session, second.messageId, 'server', 3);
  assert.equal(jobReceipt(job), 'server');
  applyDeliveryReceipt([job], second.session, second.messageId, 'rejected', 4);
  applyDeliveryReceipt([job], second.session, second.messageId, 'server', 5);
  assert.equal(jobReceipt(job), 'rejected');
  assert.equal(second.receiptAt, 4);
  applyDeliveryReceipt([job], first.session, first.messageId, 'delivered', 6);
  applyDeliveryReceipt([job], first.session, first.messageId, 'rejected', 7);
  assert.equal(jobReceipt(job), 'delivered');

  const waiting = makeJob();
  applyDeliveryReceipt([waiting], 'session-a', 'message-a', 'rejected', 2);
  assert.equal(waiting.status, 'waiting_retry');
  assert.equal(jobReceipt(waiting), null);
});

test('receipt remains after encrypted queue is closed and reopened', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'gateway-receipt-test-')); const key = randomBytes(32);
  try {
    let store = await openSessionStore(dir, key);
    await store.mutateQueue((jobs) => { jobs.push(makeJob()); });
    await store.mutateQueue((jobs) => { applyDeliveryReceipt(jobs, 'session-a', 'message-a', 'delivered', 5); });
    await store.close(); store = await openSessionStore(dir, key);
    const [saved] = await store.getQueue(); assert.equal(saved.status, 'submitted'); assert.equal(saved.attempts[0].receipt, 'delivered');
    await store.close();
  } finally { key.fill(0); await rm(dir, { recursive:true, force:true }); }
});
