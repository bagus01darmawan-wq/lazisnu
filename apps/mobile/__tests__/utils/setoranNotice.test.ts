import {forceNotice} from '../../src/utils/setoranNotice';

describe('forceNotice — peringatan kartu setoran macet Admin Ranting', () => {
  it('tanpa needs_force tidak menampilkan peringatan', () => {
    expect(forceNotice({status: 'FINAL', needs_force: false})).toBeNull();
    expect(forceNotice({status: 'DRAFT', needs_force: false})).toBeNull();
  });

  it('kalimat menyesuaikan status setoran (wajib sama dengan PWA)', () => {
    expect(forceNotice({status: 'DRAFT', needs_force: true})).toBe(
      'Masih ada tugas ACTIVE. Setoran belum ditandatangani PPK.',
    );
    expect(forceNotice({status: 'PPK_SIGNED', needs_force: true})).toBe(
      'Masih ada tugas ACTIVE. Baca BA dulu, lalu Admin Ranting dapat memfinalkan dengan alasan.',
    );
    expect(forceNotice({status: 'FINAL', needs_force: true})).toBe(
      'Setoran sudah Final, tetapi masih ada tugas ACTIVE pada periode ini.',
    );
  });

  it('status lain tetap mendapat peringatan yang benar', () => {
    expect(forceNotice({status: 'LAIN', needs_force: true})).toBe(
      'Masih ada tugas ACTIVE pada periode ini.',
    );
  });
});
