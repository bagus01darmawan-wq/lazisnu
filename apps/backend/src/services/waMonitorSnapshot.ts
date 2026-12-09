import { and, eq } from 'drizzle-orm';
import { db } from '../config/database';
import { notifications } from '../database/schema';
import { deliveryFromMergedAttempts, mergeGatewayAttempts, type DeliveryStatus, type GatewayAttempt, type GatewayJobSnapshot } from './gatewayDeliveryStatus';

export interface StoredMonitorSnapshot {
  delivery: DeliveryStatus;
  status: string;
  terminalStatus: 'expired' | 'cancelled' | null;
  hadUnknown: boolean;
  lateSubmitted: boolean;
  attempts: GatewayAttempt[];
  checkedAt: Date;
}

/**
 * Both dashboard reads and background sync use the same row lock. A slower
 * response must not erase an attempt, a terminal outcome, or a stronger receipt.
 */
export async function persistMonitorSnapshot(
  identity: { id: string; branchId: string; requestId: string },
  latest: GatewayJobSnapshot,
  checkedAt: Date,
): Promise<StoredMonitorSnapshot | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({
      delivery: notifications.gatewayDeliveryStatus,
      terminalStatus: notifications.gatewayTerminalStatus,
      hadUnknown: notifications.gatewayHadUnknown,
      lateSubmitted: notifications.gatewayLateSubmitted,
      attempts: notifications.gatewayAttempts,
      checkedAt: notifications.gatewayCheckedAt,
    }).from(notifications).where(and(
      eq(notifications.id, identity.id),
      eq(notifications.gatewayBranchId, identity.branchId),
      eq(notifications.gatewayRequestId, identity.requestId),
    )).for('update');
    if (!row) return null;
    const attempts = mergeGatewayAttempts(row.attempts ?? [], latest.attempts);
    const delivery = deliveryFromMergedAttempts(row.delivery, latest.status, attempts);
    const status = ['read', 'delivered', 'server', 'submitted'].includes(delivery) ? 'SENT'
      : ['rejected', 'expired', 'cancelled', 'blocked'].includes(delivery) ? 'FAILED' : 'PENDING';
    const terminalStatus = (row.terminalStatus === 'expired' || row.terminalStatus === 'cancelled')
      ? row.terminalStatus : latest.terminalStatus;
    const hadUnknown = row.hadUnknown || latest.hadUnknown;
    const lateSubmitted = row.lateSubmitted || latest.lateSubmitted;
    const effectiveCheckedAt = row.checkedAt && row.checkedAt > checkedAt ? row.checkedAt : checkedAt;
    await tx.update(notifications).set({
      gatewayDeliveryStatus: delivery,
      gatewayTerminalStatus: terminalStatus,
      gatewayHadUnknown: hadUnknown,
      gatewayLateSubmitted: lateSubmitted,
      gatewayAttempts: attempts,
      gatewayCheckedAt: effectiveCheckedAt,
      status,
    }).where(eq(notifications.id, identity.id));
    return { delivery, status, terminalStatus, hadUnknown, lateSubmitted, attempts, checkedAt: effectiveCheckedAt };
  });
}
