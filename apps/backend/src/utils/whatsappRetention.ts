/** Tiga bulan kalender sejak catatan dibuat, dengan akhir bulan dijepit. */
export function whatsappRetentionDeadline(createdAt: Date): Date {
  if (!Number.isFinite(createdAt.getTime())) throw new Error('Invalid retention time');
  const year = createdAt.getUTCFullYear();
  const month = createdAt.getUTCMonth() + 3;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    year, month, Math.min(createdAt.getUTCDate(), lastDay),
    createdAt.getUTCHours(), createdAt.getUTCMinutes(), createdAt.getUTCSeconds(), createdAt.getUTCMilliseconds(),
  ));
}

/** Ketiadaan riwayat lama bukan bukti bahwa pesan tidak pernah dikirim. */
export function whatsappReportStatus(status: string | null | undefined, collectionCreatedAt: Date | null | undefined, now = new Date()): string {
  if (status) return status;
  if (!(collectionCreatedAt instanceof Date) || !Number.isFinite(collectionCreatedAt.getTime()) || whatsappRetentionDeadline(collectionCreatedAt) <= now) {
    return 'HISTORY_UNAVAILABLE';
  }
  // A queue job or an unrecorded delivery may already exist.
  return 'NO_RECORD';
}
