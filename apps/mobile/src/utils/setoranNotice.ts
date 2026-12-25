/**
 * Peringatan pada kartu setoran PPK Admin Ranting (tab Rekap) yang bertanda
 * needs_force — masih ada tugas ACTIVE pada periode itu. Kalimatnya menyesuaikan
 * status setoran agar tidak menyuruh memfinalkan setoran yang sudah Final.
 * Wajib sama dengan forceNotice di apps/pwa/src/domain.ts.
 */
export const forceNotice = (item: {status: string; needs_force: boolean}): string | null => {
  if (!item.needs_force) {
    return null;
  }
  if (item.status === 'FINAL') {
    return 'Setoran sudah Final, tetapi masih ada tugas ACTIVE pada periode ini.';
  }
  if (item.status === 'PPK_SIGNED') {
    return 'Masih ada tugas ACTIVE. Baca BA dulu, lalu Admin Ranting dapat memfinalkan dengan alasan.';
  }
  if (item.status === 'DRAFT') {
    return 'Masih ada tugas ACTIVE. Setoran belum ditandatangani PPK.';
  }
  return 'Masih ada tugas ACTIVE pada periode ini.';
};
