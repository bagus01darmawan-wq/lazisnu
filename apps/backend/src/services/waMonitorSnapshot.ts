import { and, eq, sql } from 'drizzle-orm';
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
  /** Diisi hanya untuk handoff, berasal dari catatan pertama koleksi. */
  retainUntil?: number;
}

/**
 * Both dashboard reads and background sync use the same row lock. A slower
 * response must not erase an attempt, a terminal outcome, or a stronger receipt.
 */
export async function persistMonitorSnapshot(
  identity: { id?: string; branchId: string; requestId: string },
  latest: GatewayJobSnapshot,
  checkedAt: Date,
  options: { includeRetentionDeadline?: boolean } = {},
): Promise<StoredMonitorSnapshot | null> {
  return db.transaction(async (tx) => {
    const whereClause = identity.id
      ? and(
          eq(notifications.id, identity.id),
          eq(notifications.gatewayBranchId, identity.branchId),
          eq(notifications.gatewayRequestId, identity.requestId),
        )
      : and(
          eq(notifications.gatewayBranchId, identity.branchId),
          eq(notifications.gatewayRequestId, identity.requestId),
        );
    const [row] = await tx.select({
      id: notifications.id,
      collectionId: notifications.collectionId,
      messageTemplate: notifications.messageTemplate,
      delivery: notifications.gatewayDeliveryStatus,
      terminalStatus: notifications.gatewayTerminalStatus,
      hadUnknown: notifications.gatewayHadUnknown,
      lateSubmitted: notifications.gatewayLateSubmitted,
      attempts: notifications.gatewayAttempts,
      checkedAt: notifications.gatewayCheckedAt,
    }).from(notifications).where(whereClause).for('update');
    if (!row) return null;
    let retainUntil: number | undefined;
    if (options.includeRetentionDeadline) {
      const groupCondition = row.collectionId && row.messageTemplate === 'collection_receipt'
        ? and(eq(notifications.collectionId, row.collectionId), eq(notifications.messageTemplate, 'collection_receipt'))
        : eq(notifications.id, row.id);
      // Timestamp notifications disimpan tanpa zona; gunakan UTC secara
      // eksplisit seperti query retensi agar tidak tergantung zona server.
      const [deadline] = await tx.select({
        value: sql<string>`(extract(epoch from ((min(${notifications.createdAt}) + interval '3 months') at time zone 'UTC')) * 1000)::bigint`,
      }).from(notifications).where(groupCondition);
      retainUntil = Number(deadline?.value);
      if (!Number.isSafeInteger(retainUntil) || retainUntil < 0) throw new Error('Invalid WhatsApp retention deadline');
    }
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
    }).where(eq(notifications.id, row.id));
    return {
      delivery, status, terminalStatus, hadUnknown, lateSubmitted, attempts, checkedAt: effectiveCheckedAt,
      ...(retainUntil !== undefined ? { retainUntil } : {}),
    };
  });
}
