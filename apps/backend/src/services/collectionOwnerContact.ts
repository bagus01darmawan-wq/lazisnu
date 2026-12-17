import { and, eq } from 'drizzle-orm';
import { db } from '../config/database';
import * as schema from '../database/schema';
import { Errors } from '../utils/errorCatalog';
import { normalizePhoneTo62 } from '../utils/phone';
import { insertActivityLog } from './auditLogService';
import { lockCanRow } from './canStateHistory';
import { getLatestCollectionCondition } from './collectionSubmission';

type ContactActor = { userId: string; officerId: string; branchId: string };
type ContactDb = Pick<typeof db, 'query'>;

async function ownedCollection(reader: ContactDb, id: string, actor: ContactActor, now: Date) {
  const item = await reader.query.collections.findFirst({
    where: and(
      eq(schema.collections.id, id),
      eq(schema.collections.officerId, actor.officerId),
      eq(schema.collections.syncStatus, 'COMPLETED'),
      getLatestCollectionCondition(),
    ),
    columns: { canId: true, collectedAt: true },
    with: {
      assignment: { columns: { canId: true, officerId: true, status: true } },
      officer: { columns: { userId: true, branchId: true, isActive: true } },
      can: { columns: { branchId: true, isActive: true, ownerWhatsapp: true } },
    },
  });

  if (!item?.officer?.isActive || item.officer.userId !== actor.userId || item.officer.branchId !== actor.branchId
    || !item.can?.isActive || item.can.branchId !== actor.branchId || item.assignment?.officerId !== actor.officerId
    || item.assignment.canId !== item.canId || item.assignment.status !== 'COMPLETED') {
    throw Errors.COLLECTION_NOT_FOUND('Penjemputan yang dapat dikoreksi tidak ditemukan.');
  }
  const age = now.getTime() - item.collectedAt.getTime();
  if (age > 86_400_000 || age < 0) {
    throw Errors.CORRECTION_WINDOW_EXPIRED('Nomor hanya bisa dikoreksi dalam 24 jam sejak penjemputan. Hubungi admin.');
  }
  return item;
}

function normalizeOwnerContact(raw: string) {
  const value = normalizePhoneTo62(raw);
  if (!/^\+?[0-9 ()-]+$/.test(raw) || !/^628[1-9]\d{7,10}$/.test(value)) {
    throw Errors.VALIDATION_ERROR('Masukkan nomor HP Indonesia yang valid, misalnya 08… atau +628….');
  }
  return value;
}

const lastFour = (phone: string) => phone.replace(/\D/g, '').slice(-4) || null;

export async function readCollectionOwnerContact(id: string, actor: ContactActor, now = new Date()) {
  const { can } = await ownedCollection(db, id, actor, now);
  return { owner_whatsapp: can.ownerWhatsapp };
}

export async function updateCollectionOwnerContact(
  id: string,
  input: { ownerWhatsapp: string; expectedOwnerWhatsapp: string },
  actor: ContactActor,
  context: { requestId: string; ipAddress: string; userAgent: string | null },
  now = new Date(),
) {
  const next = normalizeOwnerContact(input.ownerWhatsapp);
  return db.transaction(async tx => {
    const { canId } = await ownedCollection(tx, id, actor, now);
    await lockCanRow(tx, canId);
    // Periksa ulang hak edit dan nomor setelah lock: nominal dan edit admin
    // memakai baris kaleng yang sama. Jangan menimpa profil dari respons lama.
    const current = (await ownedCollection(tx, id, actor, now)).can.ownerWhatsapp;
    if (current === next) return { owner_whatsapp: next }; // ACK hilang atau tidak ada perubahan.
    if (current !== input.expectedOwnerWhatsapp) {
      throw Errors.CONFLICT('Nomor sudah diubah dari perangkat lain. Muat ulang nomor sebelum menyimpan.');
    }

    await tx.update(schema.cans).set({ ownerWhatsapp: next, updatedAt: now }).where(eq(schema.cans.id, canId));
    await insertActivityLog({
      ...context, userId: actor.userId, officerId: actor.officerId,
      actionType: 'CAN_OWNER_CONTACT_CORRECTED', entityType: 'can', entityId: canId,
      oldData: { owner_whatsapp_last4: lastFour(current) },
      newData: { owner_whatsapp_last4: lastFour(next), source_collection_id: id },
    }, tx);
    return { owner_whatsapp: next };
  });
}
