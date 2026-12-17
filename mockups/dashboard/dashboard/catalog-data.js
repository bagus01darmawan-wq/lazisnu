'use strict';

const status = (label, tone = '') => ({ label, tone });
const go = (label, href) => ({ label, href });
const open = (label, title, options = {}) => ({ label, dialog: { title, ...options } });
const local = (label, title, lead) => open(label, title, { lead, action: 'Konfirmasi simulasi' });
const edit = (label, title, fields) => open(label, title, { fields, action: 'Simpan simulasi' });
const regionField = ['Ranting', ['Ranting Melati', 'Ranting Kenanga']];
const officerFields = [['Nama lengkap'], ['Nomor HP contoh', 'tel'], regionField];
const officers = [
  { id:'a', name:'Petugas A', scope:'Ranting Melati', role:'PPK', state:'Aktif', totals:['8', '6', 'Rp185.000'] },
  { id:'b', name:'Petugas B', scope:'Ranting Kenanga', role:'PPK', state:'Aktif', totals:['6', '5', 'Rp146.000'] },
  { id:'c', name:'Petugas C', scope:'Ranting Melati', role:'PPK', state:'Nonaktif', totals:['0', '0', 'Rp0'] },
];
function officerActions(officer) {
  const fields = [['Nama lengkap', 'text', officer.name], ...officerFields.slice(1)];
  return [edit('Edit petugas','Edit data petugas', fields), ...(officer.state === 'Aktif'
    ? [local('Nonaktifkan','Nonaktifkan petugas?', `Akun ${officer.name} tidak dapat dipakai setelah dinonaktifkan di alur asli.`)]
    : [local('Aktifkan kembali','Aktifkan kembali petugas?', officer.name),local('Hapus permanen','Hapus petugas permanen?', 'Pratinjau tindakan untuk akun yang sudah nonaktif.')])];
}
const selectedOfficer = officers.find((officer) => officer.id === new URLSearchParams(location.search).get('petugas'));
const filter = (title, values, key) => ({ title, values, key });
const table = (title, columns, rows, extra = {}) => ({ title, columns, rows, ...extra });
const row = (cells, actions = [], tags = {}) => ({ cells, actions, tags });
const qs = new URLSearchParams(location.search);
const masterRegions = [{ id:'melati', name:'Ranting Melati', code:'MLT', hamlets:['Dukuh Utara','Dukuh Selatan'] }, { id:'kenanga', name:'Ranting Kenanga', code:'KNG', hamlets:['Dukuh Anggrek'] }, { id:'anggrek', name:'Ranting Anggrek', code:'AGK', hamlets:[] }];
const district = masterRegions.find((entry)=>entry.id===qs.get('wilayah'));
const accounts = qs.get('tampilan') === 'akun';

window.catalog = {
  users: selectedOfficer ? {
    title:selectedOfficer.name, lead:`Profil petugas · ${selectedOfficer.scope}`, back:true, accent:'profile',
    stats:[['Penugasan',selectedOfficer.totals[0]],['Selesai',selectedOfficer.totals[1]],['Perolehan',selectedOfficer.totals[2]]],
    actions:officerActions(selectedOfficer), listTitle:'Riwayat penjemputan',
    tables:[table('Donasi terbesar',['Kaleng','Perolehan'],selectedOfficer.state==='Aktif' ? (selectedOfficer.id==='b' ? [row(['KNG-02','Rp78.000']),row(['KNG-03','Rp68.000'])] : [row(['MLT-01','Rp92.000']),row(['MLT-02','Rp81.000'])]) : []), table('Donasi terkecil',['Kaleng','Perolehan'],selectedOfficer.state==='Aktif' ? (selectedOfficer.id==='b' ? [row(['KNG-04','Rp0'])] : [row(['MLT-04','Rp0']),row(['MLT-06','Rp12.000'])]) : [])],
  } : {
    accent:'profile', stats:[['Petugas terdaftar','3'],['Akun aktif','2'],['Akun nonaktif','1']],
    actions:[edit('Tambah petugas','Tambah petugas baru',officerFields),open('Nonaktifkan massal','Nonaktifkan petugas terpilih?',{fields:[['Pilih petugas aktif',{multiple:['Petugas A','Petugas B']}]],action:'Konfirmasi simulasi'}),open('Hapus massal','Hapus petugas permanen?',{fields:[['Pilih petugas nonaktif',{multiple:['Petugas C']}]],action:'Konfirmasi simulasi'})],
    filters:[filter('Ranting',['Ranting Melati','Ranting Kenanga'],'scope'),filter('Status akun',['Aktif','Nonaktif'],'state')],
    tables:[table('', ['Petugas','Ranting','Status akun'],officers.map(o=>row([o.name,o.scope,status(o.state,o.state==='Aktif'?'done':'')],[go('Lihat profil',`?petugas=${o.id}`),...officerActions(o)],o)))],
  },
  produktivitas:{
    back:'../', accent:'field', stats:[['Kaleng ditugaskan','420'],['Berhasil dijemput','357'],['Tak dijemput','26']],
    filters:[filter('Periode',['Juni 2026','Mei 2026','April 2026'],'period'),filter('Wilayah',['Ranting Melati','Ranting Kenanga','Ranting Anggrek'],'scope')],
    tables:[table('', ['Petugas / tugas','Ditugaskan','Selesai','Isi','Kosong','Dikembalikan','Gagal'],[
      row(['Petugas A · Reguler','176','146','128','18','0','13'],[],{period:'Juni 2026',scope:'Ranting Melati'}),row(['Petugas B · Reguler','139','118','101','17','0','8'],[],{period:'Juni 2026',scope:'Ranting Kenanga'}),row(['Petugas E · Reguler','105','93','80','13','0','5'],[],{period:'Juni 2026',scope:'Ranting Anggrek'}),row(['Petugas A · Reguler','163','136','119','17','0','12'],[],{period:'Mei 2026',scope:'Ranting Melati'}),
    ])],
  },
  'rekap-mwc':{
    accent:'finance', stats:[['Perolehan ranting','Rp24.860.000'],['Bagian MWC','Rp4.972.000'],['Perolehan program','Rp810.000']],
    filters:[filter('Periode',['Juni 2026','Mei 2026'],'period')],
    tables:[table('Perolehan ranting',['Ranting','Total','Bagian MWC','Status','Penanda'],[
      row(['Ranting Melati','Rp10.340.000','Rp2.068.000',status('Final','done'),'—'],[],{period:'Juni 2026'}),row(['Ranting Kenanga','Rp8.260.000','Rp1.652.000',status('Final','done'),'—'],[],{period:'Juni 2026'}),row(['Ranting Anggrek','Rp6.260.000','Rp1.252.000',status('Belum final','pending'),'Perlu cek'],[],{period:'Juni 2026'}),row(['Ranting Melati','Rp9.740.000','Rp1.948.000',status('Final','done'),'—'],[],{period:'Mei 2026'}),
    ]),table('Perolehan program MWC',['Program','Total','Bagian MWC','Status'],[row(['Infak program kecamatan','Rp810.000','Rp810.000',status('Final','done')],[],{period:'Juni 2026'})])],
  },
  resubmit:{
    accent:'audit',stats:[['Catatan koreksi','3'],['Nominal awal','Rp226.000'],['Nominal revisi','Rp244.000']],
    filters:[filter('Periode',['Juni 2026','Mei 2026'],'period')],
    tables:[table('', ['Tanggal / petugas','Kaleng / pemilik','Nominal awal','Nominal revisi','Alasan','Versi'],[
      row(['14 Jun · Petugas A','MLT-01 · Pemilik A','Rp82.000','Rp92.000','Hitung ulang','v2'],[],{period:'Juni 2026'}),row(['13 Jun · Petugas B','KNG-02 · Pemilik B','Rp70.000','Rp78.000','Koreksi angka input','v2'],[],{period:'Juni 2026'}),row(['24 Mei · Petugas A','MLT-01 · Pemilik A','Rp74.000','Rp74.000','Koreksi catatan','v3'],[],{period:'Mei 2026'}),
    ])],
  },
  'audit-log':{
    accent:'audit',stats:[['Aktivitas tercatat','3'],['Perubahan data','2'],['Akses akun','1']],
    filters:[filter('Jenis aktivitas',['Perubahan','Akses'],'kind')],
    tables:[table('', ['Aktivitas','Pelaku','Waktu','Objek'],[
      row(['Ubah kondisi aset','Admin ranting','14 Jun · 09:42','MLT-03'],[open('Lihat perubahan','Detail aktivitas & perubahan data',{facts:[['Tindakan','Ubah kondisi aset'],['Pelaku','Admin ranting'],['Sebelum','Aktif'],['Sesudah','Rusak']]})],{kind:'Perubahan'}),
      row(['Ubah penugasan','Staf pengumpulan','14 Jun · 09:17','KNG-02'],[open('Lihat perubahan','Detail aktivitas & perubahan data',{facts:[['Tindakan','Transfer penugasan'],['Sebelum','Petugas C'],['Sesudah','Petugas D']]})],{kind:'Perubahan'}),
      row(['Masuk dashboard','Admin kecamatan','14 Jun · 08:32','Akun contoh'],[open('Lihat detail','Detail aktivitas',{facts:[['Tindakan','Masuk dashboard'],['Pelaku','Admin kecamatan']],lead:'Tidak ada data yang diubah.'})],{kind:'Akses'}),
    ])],
  },
  master:{
    ...(district&& !accounts ? {title:`Dukuh ${district.name}`,lead:`Periksa daftar dukuh dalam ${district.name}.`,back:true,listTitle:'Daftar dukuh'} : accounts ? {title:'Akun Pengelola',lead:'Akun nonpetugas dan cakupan akses.',back:true,listTitle:'Daftar akun'} : {}),
    accent:'profile',stats:district&&!accounts?[['Ranting',district.name],['Dukuh',String(district.hamlets.length)],['Kecamatan','Paninggaran']]:[['Ranting','3'],['Dukuh','3'],['Akun pengelola','2']],
    actions:accounts ? [edit('Tambah akun','Tambah akun baru',[['Nama lengkap'],['Nomor HP contoh','tel'],['Kata sandi contoh','password'],['Peran',['Admin kecamatan','Admin ranting','Staf pengumpulan']],regionField])]
      : district ? [edit('Tambah dukuh','Tambah dukuh baru',[['Nama dukuh'],['Kode dukuh']])]
      : [edit('Tambah ranting','Tambah ranting baru',[['Nama ranting'],['Kode ranting']]),go('Lihat semua akun','?tampilan=akun')],
    tables:accounts ? [table('',['Akun','Peran','Status'],[row(['Admin contoh','Admin kecamatan',status('Aktif','done')],[edit('Edit akun','Edit akun',[['Nama lengkap','text','Admin contoh'],['Peran',['Admin kecamatan','Admin ranting']]]),local('Nonaktifkan','Nonaktifkan akun?','Akses akun contoh akan dihentikan pada alur asli.'),local('Hapus akun','Hapus akun permanen?','Ini hanya konfirmasi contoh.')]),row(['Staf contoh','Staf pengumpulan',status('Nonaktif')],[edit('Edit akun','Edit akun',[['Nama lengkap','text','Staf contoh']]),local('Aktifkan kembali','Aktifkan akun kembali?','Ini hanya konfirmasi contoh.'),local('Hapus akun','Hapus akun permanen?','Ini hanya konfirmasi contoh.')])])]
      : district ? [table('',['Dukuh','Kode'],district.hamlets.map((name,i)=>row([name,`${district.code}-D${i+1}`],[edit('Edit dukuh','Edit dukuh',[['Nama dukuh','text',name],['Kode dukuh']]),local('Hapus dukuh','Hapus dukuh?',name)])))]
      : [table('',['Ranting','Kode'],masterRegions.map(({id,name,code})=>row([name,code],[go('Buka dukuh',`?wilayah=${id}`),edit('Edit ranting','Edit ranting',[['Nama ranting','text',name],['Kode ranting']]),local('Hapus ranting','Hapus ranting?',name)]))),
      table('Cadangan basis data',['Pengaturan','Keadaan'],[row(['Pencadangan otomatis',status('Aktif','done')],[local('Ubah pencadangan','Ubah pengaturan cadangan?','Tampilan ini tidak mengubah pencadangan asli.')])]), table('Akun pengelola',['Cakupan','Akun'],[row(['Seluruh akun','2 akun'],[go('Buka daftar akun','?tampilan=akun')])])],
  },
  'wa-monitor':{
    accent:'field',stats:[['Pengiriman diproses','2'],['Menunggu','1'],['Gagal','1']], trend:[['08 Jun',2,0],['09 Jun',3,1],['10 Jun',4,0],['11 Jun',3,0],['12 Jun',5,1],['13 Jun',4,0],['14 Jun',2,1]],
    filters:[filter('Status notifikasi',['Diterima','Menunggu','Gagal'],'state')],
    tables:[table('Log notifikasi',['Pesan / wilayah','Waktu','Indikator pesan','Status'],[
      row(['Pengingat · Melati','14 Jun · 09:42','Diterima perangkat',status('Diterima','done')],[open('Lihat bukti','Bukti penerimaan',{facts:[['Status gateway','Diterima perangkat'],['Penerima','•••• 3172'],['Waktu','14 Jun · 09:42']]})],{state:'Diterima'}),
      row(['Bukti penjemputan · Kenanga','14 Jun · 09:39','Belum ada tanda terima',status('Menunggu','pending')],[],{state:'Menunggu'}),
      row(['Pengingat · Kenanga','14 Jun · 09:31','Gagal sebelum terkirim',status('Gagal','pending')],[],{state:'Gagal'}),
      row(['Pengingat · Anggrek','14 Jun · 09:27','Diterima server',status('Diterima','done')],[],{state:'Diterima'}),
    ]),table('Penjemputan tanpa notifikasi',['Kaleng','Ranting','Keterangan'],[row(['MLT-04','Ranting Melati','Belum tercatat di log'])],{static:true}),
    table('Antrean gagal (DLQ)',['ID contoh','Percobaan','Alasan'],[row(['JOB-DEMO-01','3 kali','Nomor tidak siap'])],{static:true,actions:[{...local('Bersihkan antrean','Bersihkan antrean gagal?','Konfirmasi admin kecamatan. Tidak ada antrean nyata yang dihapus.'), effect:'clear-dlq'}]})],
  },
};
