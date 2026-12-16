import { isValidReconcilerPhone } from './whatsappReconciliation';

export interface MissingWhatsappRecord {
  nominal: bigint | number | string;
  submitSequence: number;
  collectedAt: Date;
  correctedAt: Date | null;
  submittedAt: Date | null;
  recipientPhoneSnapshot: string | null;
  ownerWhatsapp: string | null;
}

/**
 * Ketiadaan baris notifikasi bukan bukti bahwa job belum ada: worker mungkin
 * sedang membuatnya. Klasifikasi ini hanya untuk tampilan dan tidak mengirim.
 */
export function missingWhatsappReason(row: MissingWhatsappRecord, now: Date): 'zero_amount' | 'invalid_phone' | 'expired' | 'no_record' {
  if (BigInt(row.nominal) <= 0n) return 'zero_amount';
  const phone = row.recipientPhoneSnapshot ?? row.ownerWhatsapp;
  if (!isValidReconcilerPhone(phone)) return 'invalid_phone';
  const base = row.submitSequence > 1 ? row.correctedAt ?? row.submittedAt ?? row.collectedAt : row.collectedAt;
  if (base.getTime() + 86_400_000 <= now.getTime()) return 'expired';
  return 'no_record';
}
