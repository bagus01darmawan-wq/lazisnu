import type { BinaryNode } from '@whiskeysockets/baileys';
import type { ArchivedJobHistory, DeliveryReceipt, QueueAttempt, QueueJob } from './queue-types.js';

const attemptReceiptRank: Record<DeliveryReceipt, number> = { server: 1, rejected: 2, delivered: 3, read: 4 };

export function receiptFromStatus(status: unknown): DeliveryReceipt | undefined {
  // Baileys status 5 is PLAYED, which is distinct from a READ receipt.
  return status === 2 ? 'server' : status === 3 ? 'delivered' : status === 4 ? 'read' : undefined;
}

export function receiptFromMessageAck(node: BinaryNode): 'server' | 'rejected' | undefined {
  if (node.tag !== 'ack' || node.attrs.class !== 'message' || !node.attrs.id) return undefined;
  const { error } = node.attrs;
  if (error === undefined || error === '0') return 'server';
  if (/^[1-9][0-9]*$/.test(error)) return 'rejected';
  return undefined;
}

export function jobReceipt(job: Pick<QueueJob, 'status' | 'attempts'>): DeliveryReceipt | null {
  let best: Exclude<DeliveryReceipt, 'rejected'> | null = null;
  for (const { receipt } of job.attempts) {
    if (receipt && receipt !== 'rejected' && (!best || attemptReceiptRank[receipt] > attemptReceiptRank[best])) {
      best = receipt;
    }
  }
  if (best) return best;
  if (job.status !== 'submitted' && job.status !== 'unknown') return null;
  // An explicit rejection on one attempt says nothing about other attempts.
  const sentAttempts = job.attempts.filter((attempt) => attempt.result !== 'not_started' || attempt.late === 'submitted' || attempt.receipt);
  return sentAttempts.length > 0 && sentAttempts.every((attempt) => attempt.receipt === 'rejected') ? 'rejected' : null;
}

function applyReceiptToEntry(
  entry: { status: QueueJob['status']; nextAt?: number; attempts: QueueAttempt[] },
  sessionId: string,
  messageId: string,
  receipt: DeliveryReceipt,
  now: number,
): { matched: boolean; changed: boolean } {
  const attempt = entry.attempts.find((item) => item.session === sessionId && item.messageId === messageId);
  if (!attempt) return { matched: false, changed: false };
  let changed = false;
  if (!attempt.receipt || attemptReceiptRank[receipt] > attemptReceiptRank[attempt.receipt]) {
    attempt.receipt = receipt;
    attempt.receiptAt = now;
    changed = true;
  }
  if (attempt.receipt !== 'rejected' && !['submitted', 'expired', 'cancelled'].includes(entry.status)) {
    entry.status = 'submitted';
    if ('nextAt' in entry) entry.nextAt = 0;
    changed = true;
  }
  return { matched: true, changed };
}

/** Only changes a matching attempt; later, weaker updates never lower the status. */
export function applyDeliveryReceipt(jobs: QueueJob[], sessionId: string, messageId: string, receipt: DeliveryReceipt, now: number): boolean {
  for (const job of jobs) {
    if (applyReceiptToEntry(job, sessionId, messageId, receipt, now).matched) return true;
  }
  return false;
}

/** Perbarui arsip yang menunggu konfirmasi backend dan naikkan versinya bila ada bukti baru. */
export function applyArchiveDeliveryReceipt(archives: ArchivedJobHistory[], sessionId: string, messageId: string, receipt: DeliveryReceipt, now: number): boolean {
  for (const entry of archives) {
    const res = applyReceiptToEntry(entry, sessionId, messageId, receipt, now);
    if (!res.matched) continue;
    if (res.changed) entry.version += 1;
    return true;
  }
  return false;
}
