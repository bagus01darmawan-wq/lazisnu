/**
 * Batch 12 — penyimpanan langganan Web Push per akun/browser.
 *
 * Satu endpoint unik hanya terikat ke satu akun (akun terakhir yang
 * mengaktifkan di browser itu), mengikuti pola handoff users.fcm_token.
 */
import { db } from '../config/database';
import * as schema from '../database/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Errors } from '../utils/errorCatalog';
import { insertActivityLog } from './auditLogService';
import { normalizePushEndpoint, normalizeWebPushSubscription } from './webPush';

export interface StoredWebPushSubscription {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
}

export async function listWebPushSubscriptionsByUsers(
  userIds: string[],
): Promise<Map<string, StoredWebPushSubscription[]>> {
  const ids = [...new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))];
  const grouped = new Map<string, StoredWebPushSubscription[]>();
  if (ids.length === 0) return grouped;
  const rows = await db
    .select({
      id: schema.webPushSubscriptions.id,
      userId: schema.webPushSubscriptions.userId,
      endpoint: schema.webPushSubscriptions.endpoint,
      p256dh: schema.webPushSubscriptions.p256dh,
      auth: schema.webPushSubscriptions.auth,
      userAgent: schema.webPushSubscriptions.userAgent,
    })
    .from(schema.webPushSubscriptions)
    .where(inArray(schema.webPushSubscriptions.userId, ids));
  for (const row of rows) {
    const list = grouped.get(row.userId);
    if (list) list.push(row);
    else grouped.set(row.userId, [row]);
  }
  return grouped;
}

export async function saveWebPushSubscription(
  userId: string,
  input: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent?: string | null,
): Promise<{ saved: boolean }> {
  const normalized = normalizeWebPushSubscription(input);
  const agent = typeof userAgent === 'string' ? userAgent.trim().slice(0, 255) || null : null;
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(48181, hashtext(${normalized.endpoint}))`);
    const now = new Date();
    const active = await tx.update(schema.users).set({ updatedAt: now })
      .where(and(eq(schema.users.id, userId), eq(schema.users.isActive, true)))
      .returning({ id: schema.users.id });
    if (active.length === 0) throw Errors.VALIDATION_ERROR('Pengguna aktif tidak ditemukan');
    await tx.insert(schema.webPushSubscriptions).values({
      userId,
      endpoint: normalized.endpoint,
      p256dh: normalized.p256dh,
      auth: normalized.auth,
      userAgent: agent,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: schema.webPushSubscriptions.endpoint,
      set: {
        userId,
        p256dh: normalized.p256dh,
        auth: normalized.auth,
        userAgent: agent,
        updatedAt: now,
      },
    });
  });
  try {
    await insertActivityLog({
      userId,
      officerId: null,
      actionType: 'WEB_PUSH_SUBSCRIBED',
      entityType: 'user',
      entityId: userId,
      oldData: null,
      newData: { subscribed: true },
      ipAddress: 'web-push',
      userAgent: agent,
    });
  } catch {
    // Audit tak boleh menggagalkan simpan yang sah.
  }
  return { saved: true };
}

export async function removeWebPushSubscription(
  userId: string,
  endpoint: string,
): Promise<{ removed: boolean }> {
  const normalizedEndpoint = normalizePushEndpoint(endpoint);
  const removed = await db.delete(schema.webPushSubscriptions)
    .where(and(
      eq(schema.webPushSubscriptions.userId, userId),
      eq(schema.webPushSubscriptions.endpoint, normalizedEndpoint),
    ))
    .returning({ id: schema.webPushSubscriptions.id });
  return { removed: removed.length === 1 };
}

export async function deleteWebPushSubscriptionByEndpoint(endpoint: string): Promise<boolean> {
  const removed = await db.delete(schema.webPushSubscriptions)
    .where(eq(schema.webPushSubscriptions.endpoint, endpoint))
    .returning({ id: schema.webPushSubscriptions.id });
  return removed.length > 0;
}
