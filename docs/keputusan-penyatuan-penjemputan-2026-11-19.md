# Keputusan Penyatuan Penjemputan — untuk Diisi Pemilik Domain

**Tanggal:** 2026-11-19
**Acuan:** [Indeks paket tindak lanjut tinjauan](./tindak-lanjut-tinjauan-penyatuan-2026-11-19/00-indeks-dan-gerbang.md) dan paket 01–05 di folder yang sama.
**Tujuan:** melengkapi serah tugas aman (`cutover`). Dokumen ini mengumpulkan **semua** keputusan bisnis/operasional yang tidak boleh diambil AI sendiri. Setelah terisi, dokumen ini menjadi acuan eksekusi.

**Cara menjawab:** isi pada baris **Jawaban Anda:** di bawah setiap nomor. Opsi (a/b/c) hanyalah saran; jawaban yang sah boleh berupa opsi lain. Sertakan alasan singkat bila perlu. Tidak semua pertanyaan wajib dijawab hari ini — kerjakan per kelompok.

---

## A. Ruang lingkup fitur & bisnis

### A1. "Perataan anggaran" — apakah fitur ini ada, dan termasuk rilis?

**Paket:** 01 (bagian "Kewajiban yang belum boleh dilupakan").
**Konteks:** Laporan eksekusi sebelumnya menyebut `requestPerataanAnggaran... belum ada`. Saya menelusuri repo: tidak ada rute, simbol, job, atau tabel bernama `perataan` — hanya kalimat laporan. Itu tidak berarti fiturnya tidak ada: bisa jadi ia hidup di sistem lain (mis. modul keuangan, proses manual, spreadsheet).
**Contoh:** Jika hard-code penulisan anggaran per petugas dilakukan di sistem terpisah yang belum terhubung, maka setelah `cutover` selisih angka diam-diam bisa terjadi dan tidak ada yang memperingatkan.

**Pertanyaannya:** Apakah "perataan anggaran" ada di sistem lain / proses manual yang relevan? Jika ada: siapa pemiliknya dan apakah masuk cakupan rilis ini? Jika tidak: siapa yang berhak menyatakan "di luar cakupan" secara resmi?

**Opsi:**
- (a) Ada — sertakan dalam inventaris sebelum cutover (sertakan nama pemilik + di mana sistemnya ditulis).
- (b) Tidak ada / tidak relevan — nyatakan resmi "di luar cakupan" beserta penanggung jawab yang menyatakan.
- (c) Tidak yakin — perlakukan sebagai "belum terbukti"; tidak boleh dianggap aman untuk cutover.

**Jawaban Anda:**
saya pilih opsi B, karena tidak pernah ada perataan anggaran dalam sistem yg saya bangun.
---

### A2. Mekanisme `allowFinalOverride` — dihapus, dibatasi, atau dipertahankan?

**Paket:** 01; [periodTaskService.ts](../apps/backend/src/services/periodTaskService.ts) (`AssignmentClosureMeta.allowFinalOverride`).
**Konteks:** `closeActiveAssignmentsForCan` menolak penutupan bila setoran petugas sudah FINAL — kecuali ada flag yang dipasang pemanggil. Saat ini flag itu sudah saya batasi validasinya, tetapi secara teori masih bisa dipakai pemanggil lain yang "lupa menol". Dokumen tim menginginkan flag itu tidak menjadi jalan bypass FINAL.
**Contoh:** Administrator penutupan memindahkan tugas ke Nonaktif lewat jalur yang memasang `allowFinalOverride: true` tanpa izin — setoran yang ditandatangani menjadi tidak relevan diam-diam.

**Pertanyaannya:** Apakah mekanisme `allowFinalOverride` harus (a) **dihapus total** dari kode, (b) **tetap ada tapi hanya admin berwenang + alasan wajib + audit**, atau (c) dibiarkan seperti sekarang? Siapa yang boleh memutuskannya?

**Opsi:**
- (a) Hapus — tidak ada satupun penutupan tugas yang boleh menembus FINAL tanpa reopen resmi.
- (b) Pertahankan dengan syarat ketat: role berwenang + alasan minimum + audit; tanpa reopen tetap ditolak.
- (c) Biarkan — tidak masuk rilis ini (jelaskan risikonya).

**Jawaban Anda:**
saya bekum mau menjawab, saya perlu tau dulu dari opsi a/b/c apa dampaknya pada masing masing opsi jika dipilih.
---

### A3. Force-FINAL — dalam kondisi apa diizinkan?

**Paket:** 01; [ppkSubmissions.ts](../apps/backend/src/services/ppkSubmissions.ts) (`forceFinalizePpkSchema`).
**Konteks:** Ada jalur "FINAL paksa" (force-FINAL) untuk Admin Ranting di atas PPK_SIGNED + kedua tanda tangan. Aturan hari ini: harus PPK_SIGNED dan kedua TTD. Pertanyaannya bukan soal teknis — tapi soal kebijakan: kapan boleh memaksakan FINAL ketika ada tugas yang belum selesai / ada pengecualian.
**Contoh:** Seorang petugas sakit, tiga kaleng belum dijemput, periode ditutup akhir bulan. Admin Ranting menandatangani force-FINAL. Apakah itu sah kapan pun, atau harus menunggu alasan tertentu (mis. keputusan MWC tertulis, batas waktu tertentu, atau petugas pengganti ditetapkan)?

**Pertanyaannya:** Pada kondisi apa force-FINAL boleh dipakai? Dokumen apa/otorisasi siapa yang perlu sebelum force-FINAL boleh dieksekusi?

**Opsi:**
- (a) Force-FINAL hanya setelah persetujuan tertulis dari MWC/lembaga induk; petugas absen tanpa izin bukan alasan sah.
- (b) Force-FINAL boleh untuk penyesuaian administratif standar dengan alasan wajib + audit, tanpa persetujuan tambahan.
- (c) Tidak boleh force-FINAL sama sekali — semua FINAL harus melalui jalur normal (tanda tangan lengkap).

**Jawaban Anda:**
opsi C 
---

### A4. Reopen FINAL — siapa boleh mengajukan & menyetujui?

**Paket:** 01; [reopen.ts](../apps/backend/src/services/reopen.ts).
**Konteks:** Ketika setoran sudah FINAL, koreksi/perubahan hanya bisa lewat reopen resmi. Teknis reopen saya bisa kerjakan, tapi pertanyaannya: **siapa** yang boleh mengajukan reopen, dan **siapa** yang menyetujui? Peran apa?
**Contoh:** Petugas salah input nominal sebelum setoran ditandatangani. Nominal perlu diperbaiki setelah FINAL. Siapa yang boleh membuka kembali setoran itu — Admin Ranting saja? Petugas sendiri? MWC? Atau butuh dua pasang mata?

**Pertanyaannya:** Untuk setiap jenis reopen yang relevan (koreksi nominal setelah FINAL, kasus force-FINAL yang perlu ditinjau, selisih/BA yang salah), siapa peran yang boleh mengajukan, siapa yang menyetujui, dan syarat dokumennya apa?

**Opsi:**
- (a) Pengajuan oleh petugas/bendahara; persetujuan Admin Ranting; MWC ditembus salinannya; semua tercatat.
- (b) Pengajuan dan persetujuan wajib MWC (satu pintu, paling ketat).
- (c) Admin Ranting cukup; tidak perlu MWC untuk kasus kecil.

**Jawaban Anda:**
opsi C 
---

### A5. Antrean APK lama tanpa bukti / pemilik tidak jelas — tindakan apa?

**Paket:** 02; [02-antrean-koreksi-dan-legacy.md](./tindak-lanjut-tinjauan-penyatuan-2026-11-19/02-antrean-koreksi-dan-legacy.md).
**Konteks:** Ada antrean dari APK lama yang mungkin sudah terkirim ke server tetapi HP mati sebelum ACK, atau pemiliknya tidak bisa dibuktikan (mis. sesi lama, shared device). Teknis "tidak pasti" saya bisa kerjakan — tapi tindakan terhadap kasus yang tidak bisa dipulihkan adalah keputusan operasional.
**Contoh:** Tiga transaksi "tak pasti" milik petugas yang sudah resign. Tidak ada bukti APK milik siapa. Tidak ada cara mencocokkannya dengan setoran yang sudah FINAL. Apa yang harus dilakukan?

**Pertanyaannya:** Bila antrean APK lama tidak bisa dibuktikan milik siapa / apakah sudah terkirim: apakah dibiarkan terkunci administratif, dipulihkan manual oleh Admin setelah bukti apapun yang tersedia, atau ditandai perlu diperiksa untuk selamanya?

**Opsi:**
- (a) Tahan — ditandai perlu diperiksa, tidak dikirim, tidak dihapus; keputusan kasus per kasus oleh MWC setelah inventaris.
- (b) Admin boleh memutus per kasus dengan bukti; hasilnya ditulis ke audit trail.
- (c) Otomatis "belum terkirim" — setelah X hari, anggap batal (risiko uang hilang — tidak disarankan).

**Jawaban Anda:**
opsi C. setelah 30 hari dari tanggal penjemputan.
---

### A6. Dukungan APK lama — versi berapa, sampai kapan?

**Paket:** 02, 05 (G4).
**Konteks:** Saat ini server mendukung payload legacy dari APK lama. Menghapus dukungan itu butuh inventaris versi APK yang masih beredar dan bukti antrean sudah habis/terselesaikan. Kapan ambang itu boleh dipenuhi — dan siapa yang memutuskan — adalah keputusan produk/ops.
**Contoh:** 10% petugas masih memakai APK 1.0 (payload tanpa `result_outcome`), 90% sudah 2.0. Jika kompatibilitas dilepas sekarang, 10% tidak bisa menjemput. Kapan boleh dilepas?

**Pertanyaannya:** Versi APK mana yang masih didukung setelah rilis baru, dan apa syarat sebelum kompatibilitas bisa dihapus (persen pengguna? inventaris antrean? surat pernyataan?).

**Opsi:**
- (a) Dukung semua versi yang masih terpakai; lepas setelah inventaris membuktikan antrean 0 + komunikasi petugas selesai.
- (b) Beri tenggat X bulan sejak rilis baru; setelah itu hanya versi terbaru.
- (c) Tidak ada tenggat — sampai 100% petugas memakai versi terbaru.

**Jawaban Anda:**
lepas kompatibilitas sekarang, sebenarnya 10% dan 90% itu adalah saya semua, di lapangan aplikasi belum pernah digunakan untuk produksi
---

### A7. Pengembalian historis tanpa bukti aktor (`closure_outcome = NULL`) — default apa?

**Paket:** 04; [04-proyeksi-laporan-dan-riwayat.md](./tindak-lanjut-tinjauan-penyatuan-2026-11-19/04-proyeksi-laporan-dan-riwayat.md).
**Konteks:** Pengembalian lama kadang tidak punya catatan siapa pelakunya (petugas vs admin). Asumsinya akan fatal: mengakui hasil petugas palsu atau menghilangkan capaian admin. Harus ada aturan default yang jujur.
**Contoh:** Tiga tugas ditutup 2026-08 oleh seseorang, `closure_outcome` kosong. Siapa pemilik tugas? Itu petugas atau admin? Jika salah, laporan komisi bisa keliru.

**Pertanyaannya:** Untuk kasus historis tanpa bukti aktor, apakah default = (a) "Dikembalikan oleh admin" (karena admin bisa menutup tugas), (b) "Dikembalikan oleh petugas", atau (c) selalu masuk "perlu rekonsiliasi" sampai ada bukti satu-per-satu?

**Opsi:**
- (a) Default admin — karena admin satunya yang menutup tugas tanpa petugas.
- (b) Default petugas — data historis tidak boleh dicemari atribusi admin yang tidak dibuktikan.
- (c) Selalu perlu rekonsiliasi — tidak boleh ada default; kasus diselesaikan manual per satu.

**Jawaban Anda:**
opsi a 
---

## B. Orang & wewenang

### B1. Siapa berwenang untuk rekonsiliasi, di tingkat mana?

**Paket:** 03, 05 (§4).
**Konteks:** Dokumen memerlukan "peninjau independen operasional/keuangan, pemilik keputusan per cabang/PPK". Siapa peran yang melakukan apa belum ditetapkan — itu tingkat organisasi.
**Contoh:** Kasus konflik tugas (petugas A vs B untuk kaleng sama) — siapa yang berhak menetapkan siapa pemilik tugas? Admin Ranting di ranting itu? MWC di distrik? Petugas yang bersangkutan sendiri?

**Pertanyaannya:** Lengkapi daftar peran: untuk setiap jenis keputusan (rekonsiliasi data operasional, keputusan uang/BA, keputusan penugasan) siapa yang berhak memutus? Apakah MWC cukup satu tingkat, atau perlu juga bidang/kotamadya/kab?

**Opsi:**
- (a) Rekonsiliasi operasional: Admin Ranting + DBA validator; uang/BA: Admin Ranting + MWC (menandatangani); penugasan: Admin Ranting.
- (b) Semua kasus diikat ke MWC (satu pintu, paling ketat).
- (c) Admin Ranting berwenang semua; MWC hanya disalin.

**Jawaban Anda:**
cukup admin rating pada rantingnya sendiri.
---

### B2. Siapa integrator rilis, siapa peninjau independen?

**Paket:** 05 (§4.1, G0).
**Konteks:** Dokumen meminta nama dan persetujuan nyata untuk tiap peran sebelum fase berjalan. Siapa yang ditulis sebagai integrator (yang bertanggung jawab mengintegrasikan semua paket dan menilai bukti)? Siapa peninjau independen (bukan pelaksana, agar tidak ada konflik kepentingan)?
**Contoh:** Ini seperti audit penutupan setoran; yang menandatangani tidak boleh orang yang sama yang membuat laporannya.

**Pertanyaannya:** Siapa (nama/jabatan) untuk: integrator rilis, peninjau independen operasional, peninjau independen keuangan, DBA operator, dan siapa yang menjadi kontak eskalasi bila terjadi penghentian rilis (§6 paket 05)?

**Opsi:**
- (a) Integrator = pemimpin teknis; reviewer = Admin MWC keuangan + bendahara (dua orang); DBA = pengelola database.
- (b) Integrator = kepala operasi; reviewer = eksternal (pihak ketiga); DBA = internal.
- (c) Semua internal — sertakan daftar nama di dokumen ini.

**Jawaban Anda:**
tidak ada integrator. jika hanya untuk setor nama tulis saja divisi IT upzis-lazisnu MWC yg bertanggung jawab.
---

### B3. Siapa yang menekan tombol "go" untuk produksi (cutover)?

**Paket:** 05 (G5).
**Konteks:** Cutover bukan keputusan teknis. Ada daftar bukti: preflight lulus, APK lama teruji, migrasi bersih, rekonsiliasi selesai, visual/perangkat OK. Siapa yang menandatangani "boleh cutover"?
**Contoh:** 100% bukti terkumpul, tapi ada 3 kasus unresolved — apakah cukup ditetapkan "dikecualikan dengan persetujuan" atau tetap blokir?

**Pertanyaannya:** Siapa yang berwenang memberi lampu hijau final untuk cutover produksi? Apa kriteria minimum yang harus dipenuhi (jumlah kasus unresolved yang boleh dikecualikan, bukti wajib terlampir, dan siapa yang menandatangani)?

**Opsi:**
- (a) MWC + kepala operasional menandatangani bersama; nol kasus unresolved wajib.
- (b) MWC + keuangan bersama; maksimal X kasus unresolved yang dikecualikan dengan isolasi tertulis.
- (c) Manajer teknis cukup; MWC cukup disalin.

**Jawaban Anda:**
saya sendiri, karena saya yg membuat sistem ini sendirian,dengan bantuan AI 
---

## C. Lingkungan & persetujuan

### C1. Database uji disposable — yang mana yang diizinkan?

**Paket:** Semua; khususnya 01 (matriks barrier), 02 (fixture APK), 03 (migrasi), 05 (G1).
**Konteks:** `.env` backend mengarah ke Supabase (produksi). Semua tes database harus berjalan di target yang terpisah dan diizinkan. Saya sudah memverifikasi `lazisnu_test` lokal (`localhost:5432`) — boleh dipakai dengan konfirmasi eksplisit dari kamu.
**Contoh:** Tes barrier menahan 2 koneksi dan butuh max 20 konkuren; bila salah arah ke Supabase produksi, data riil tersedot dan saldo BA berubah.

**Pertanyaannya:** Apakah `localhost:5432/lazisnu_test` boleh dipakai sebagai target test disposable (reset + re-apply migrasi kapan pun diperlukan)? Bila ada target lain (staging, Supabase staging), sebutkan nama + batas akses.

**Opsi:**
- (a) `lazisnu_test` lokal boleh di-reset kapan pun untuk verifikasi; staging/produksi hanya read-only dengan izin terpisah.
- (b) Hanya boleh subset fitur di `lazisnu_test`; reset penuh hanya setelah konfirmasi.
- (c) Bukan `lazisnu_test` — gunakan target lain (sebutkan).

**Jawaban Anda:**
opsi a.
---

### C2. Akses staging/produksi — izin per tindakan

**Paket:** 05 (G2, G3, G5).
**Konteks:** Dokumen menuntut izin terpisah per tindakan: akses read-only, migrasi, deploy, aktivasi writer, commit/push — masing-masing berbeda. Saat ini belum ada satupun izin.
**Contoh:** "Deploy" bukan satu tindakan — butuh (1) izin baca staging, (2) izin migrasi, (3) izin deploy, (4) izin aktivasi writer, (5) izin commit/push. Salah satu pun tidak boleh digabung.

**Pertanyaannya:** Untuk setiap tindakan, jawab: izinkan/tidak, dan syaratnya: (1) akses read-only staging, (2) migrasi staging, (3) deploy staging, (4) aktivasi writer staging, (5) commit & push branch, (6) semua langkah ke produksi. Bila menolak salah satu, sebutkan alasannya.

**Opsi:**
- (a) Semua tahapan disetujui bertahap: read-only → test → migrasi staging → deploy staging → aktivasi writer → evaluasi → produksi.
- (b) Stop di staging — belum ada izin produksi.
- (c) Stop di lokal — tidak ada izin staging sama sekali.

**Jawaban Anda:**
semua tahap disetujui bertahap, tetapi stop di staging, produksi biar saya yg ambil alih.
---

### C3. Freeze/drain writer — kapan dan oleh siapa?

**Paket:** 05 (G3, G5).
**Konteks:** Sebelum cutover, semua writer (scheduler pembuatan tugas, sync petugas, menulis koleksi) harus dihentikan agar tidak menulis data setengah terintegrasi. Kapan: saat migrasi dimulai? sebelum APK baru dibagikan? sebelum FINAL?
**Contoh:** Saat migrasi 0028 berjalan di staging, seorang petugas sedang online dan mengirim koleksi. Kalau petugas itu tidak dihentikan, data masuk setengah-migrasi, tidak ada yang bisa mengatasinya tanpa rollback.

**Pertanyaannya:** Kapan freeze writer diberlakukan (per lingkungan), dan siapa yang mengeksekusi + siapa yang menemani/mengawasi?

**Opsi:**
- (a) Freeze sebelum migrasi staging; drain sync petugas 24 jam; unfreeze setelah verifikasi pasca-migrasi.
- (b) Freeze hanya saat cutover produksi, dengan rencana komunikasi petugas H-1.
- (c) Single freeze untuk staging & produksi; komunikasi serentak.

**Jawaban Anda:**
intinya sebelum marge ke produksi semua sudah selesai di staging. jadi boleh kapanpun, tidak ada petugas real yg aktif, hanya saya yg aktif dalam rangka uji coba.
---

### C4. Setelah writer baru jalan — rollback atau forward-fix?

**Paket:** 05 (§6).
**Konteks:** Setelah writer baru menulis data, mengembalikan writer lama berbahaya — data bisa tercampur format/konvensi baru/lama. Dokumen memilih forward-fix sebagai default. Tapi keputusan ini tidak otomatis — perlu kesepakatan sebelum rilis.
**Contoh:** Deadline rilis besok pagi. Jam 06:00 ditemukan bug di writer baru: tugas tidak selesai tercatat. Rollback jam 06:30, tapi 3 tugas sudah ditulis dengan format baru. Siapa yang memutuskan dan dengan kriteria apa?

**Pertanyaannya:** Bila writer baru sudah menerima data dan ditemukan masalah serius: apakah default = (a) forward-fix (perbaiki kode, rilis ulang), (b) rollback (writer lama hidup, data dikonversi manual + rekonsiliasi), atau (c) pause darurat dan eskalasi sampai domain memutus?

**Opsi:**
- (a) Forward-fix adalah default; rollback hanya jika forward-fix tidak mungkin dalam batas waktu disepakati.
- (b) Rollback boleh bila kompatibel skema/payload dan sudah diuji; kalau tidak kompatibel, forward-fix.
- (c) Keputusan per insiden; tidak ada default (disarankan tidak dipilih).

**Jawaban Anda:**
opsi A 
---

## D. Kebijakan & komunikasi

### D1. Unresolved yang boleh dikecualikan dari cutover — berapa banyak, siapa yang memutuskan?

**Paket:** 05 (§4.9, G3, G5).
**Konteks:** Idealnya nol unresolved sebelum cutover. Praktiknya, beberapa kasus tidak bisa diselesaikan. Dokumen memperbolehkan pengecualian dengan isolasi tertulis + persetujuan — tapi tidak menyebut jumlahnya atau siapa yang menyetujui per kasus.
**Contoh:** Satu kasus saja — 3 kaleng dengan bukti hilang: uang tidak bisa dibuktikan. Apakah cutover boleh jalan dengan 1 kasus itu dikecualikan dan ditangani manual selama 30 hari?

**Pertanyaannya:** Berapa banyak kasus `PERLU_REKONSILIASI` yang boleh dikecualikan dari cutover (nol? satu? lebih dari satu)? Dan siapa yang menandatangani setiap pengecualian (MWC? reviewer keuangan?).

**Opsi:**
- (a) Nol unresolved — cutover blokir sampai semua selesai.
- (b) Maksimal 1–2 kasus, persetujuan MWC + keuangan, dengan isolasi tertulis dan rencana penyelesaian 30 hari.
- (c) Keputusan per kasus tanpa batas — dengan reviewer independen.

**Jawaban Anda:**
saya tidak paham cutover 
---

### D2. Komunikasi petugas — kapan menggunakan APK baru & bagaimana?

**Paket:** 05 (G4).
**Konteks:** Petugas harus tahu kapan harus memperbarui APK dan bagaimana memitigasi risiko saat cutover. Komunikasi juga bagian dari cutover — bukan sekadar "kirim PDF".
**Contoh:** Kalau petugas membuka APK lama dan mengirim penjemputan selama migrasi berjalan, data bisa masuk ke format setengah-transisi, dan tidak ada yang mengoreksi sampai terlambat.

**Pertanyaannya:** Kapan dan bagaimana komunikasi ke petugas dilakukan (surat, grup WA, pelatihan singkat, tenggat tanggal)? Apa isi pesan minimum (jangan pakai APK lama setelah tanggal X, bagaimana jika terjadi error, ke siapa melapor)?

**Opsi:**
- (a) Surat + H-7 pengumuman; APK baru wajib per tanggal cutover; dukungan via Admin Ranting.
- (b) Pelatihan langsung (30 menit) + surat; cutover hanya setelah ≥90% petugas terakreditasi.
- (c) Komunikasi minimal — serahkan ke petugas (tidak disarankan).

**Jawaban Anda:**
tidak ada petugas yg memiliki aplikasi (belum beredar/rilis)
---

### D3. Transparansi aktor penutupan (admin vs petugas) di riwayat petugas — boleh dilihat?

**Paket:** 04; [04-proyeksi-laporan-dan-riwayat.md](./tindak-lanjut-tinjauan-penyatuan-2026-11-19/04-proyeksi-laporan-dan-riwayat.md).
**Konteks:** Riwayat akan menampilkan apakah suatu pengembalian dilakukan oleh petugas atau oleh admin. Harus ada keputusan: apakah petugas diizinkan melihat siapa admin yang menutup tugasnya sendiri?
**Contoh:** Admin Ranting menutup tugas petugas karena kaleng hilang. Petugas heran mengapa tugasnya "selesai". Apakah petugas boleh melihat aktor dan alasannya?

**Pertanyaannya:** Apakah petugas boleh melihat identitas aktor penutupan (admin atau petugas) di riwayatnya sendiri, termasuk nama admin? Atau cukup tersamarkan ("ditutup admin") tanpa nama?

**Opsi:**
- (a) Petugas melihat "Dikembalikan oleh admin" + nama admin (transparan penuh).
- (b) Petugas melihat "Dikembalikan oleh admin" tanpa nama (tidak ada tuduhan personal).
- (c) Petugas tidak melihat sama sekali — hanya catatan internal.

**Jawaban Anda:**
opsi c 
---

### D4. Urutan pelaksanaan rilis — fokus berurutan atau paralel?

**Paket:** 01, 02, 03, 04, 05 (dependency graph).
**Konteks:** Paket 01 → (02, 03) → 04 → 05 secara dependensi. Tapi tim kecil mungkin lebih cepat dengan paralelisasi pada area yang tidak berbagi kontrak. Saya membutuhkan keputusan prioritas jangka pendek: mulai dari Paket 01 penuh, atau kerjakan 03 dulu (provenance) yang lebih kecil?
**Contoh:** Paket 01 adalah fondasi (semua paket lain menumpang). Tapi Paket 03 bisa diselesaikan lebih cepat dan menutup risiko ledger yang jelas. Apakah urutan 01 → 02 → 03 → 04 atau 03 → 01 → 02 → 04?

**Pertanyaannya:** Urutan pelaksanaan paket mana yang kamu setujui? Apakah ada paket yang harus dikerjakan paling awal karena risiko bisnis terbesar?

**Opsi:**
- (a) 01 → 02 → 03 → 04 → 05 (default dokumen: fondasi dulu).
- (b) 01 → 03 → 02 → 04 → 05 (risiko ledger paling nyata duluan).
- (c) Kerjakan 01, 02, 03 paralel — semua tim kecil jalan bersamaan (lebih cepat, tapi butuh boundary lock yang ketat).

**Jawaban Anda:**
opsi a 
---

### D5. Pengolahan data staging/produksi untuk inventaris — boleh dengan snapshot?

**Paket:** 05 (G2, §4.1).
**Konteks:** Inventaris read-only pada staging/produksi memerlukan snapshot konsisten. Apakah diizinkan (a) snapshot manual dari DBA, (b) snapshot otomatis malam, (c) tidak ada akses sama sekali sampai izin terpisah?
**Contoh:** Tanpa snapshot, hasil "inventaris hari ini" dan "inventaris besok" bisa berbeda — dan tidak ada yang bisa membandingkan baseline dengan hasil setelah perbaikan.

**Pertanyaannya:** Bila akses read-only diberikan (lihat C2), bolehkah diambil snapshot konsisten di luar jam sibuk untuk inventaris? Kalau ya, siapa yang mengeksekusi & siapa yang menyimpan?

**Opsi:**
- (a) Snapshot manual DBA pada awal dan akhir; disimpan di lokasi akses terbatas dengan checksum.
- (b) Snapshot otomatis malam; disimpan 30 hari; bukan untuk produksi lain selain verifikasi.
- (c) Tidak ada snapshot — inventaris dikerjakan sekali jalan, tanpa baseline (tidak disarankan).

**Jawaban Anda:**
opsi b 
---

## Ringkasan jawaban (sudah terisi)

- **A1** (a) … → opsi B: tidak ada perataan anggaran di sistem ini / di sistem lain yang diketahui — resmi di luar cakupan rilis ini (pemilik: pembuat sistem).
- **A2** → **Hapus total** `allowFinalOverride` dari kode.
- **A3** → **Force-FINAL tidak boleh ada** — jalur force-FINAL dihapus dari sistem.
- **A4** → Semua reopen cukup oleh Admin Ranting; MWC tidak diperlukan untuk kasus mana pun; risiko diterima pemilik.
- **A5** → Opsi C-30hari: antrean APK lama tak pasti → 30 hari dari tanggal penjemputan, dianggap tidak pernah terkirim / batal.
- **A6** → Lepas kompatibilitas APK lama **sekarang** (berdasarkan fakta: **belum pernah ada produksi, belum ada petugas nyata**).
- **A7** → Default pengembalian historis tanpa bukti = `DIKEMBALIKAN_ADMIN`.
- **B1** → Rekonsiliasi cukup oleh Admin Ranting di rantingnya sendiri.
- **B2** → Tidak ada integrator; secara administratif **Divisi IT UPZIS-LAZISNU MWC** bertanggung jawab atas rilis.
- **B3** → Tombol "go" produksi: **kamu** (pemilik sistem), saat semua sudah siap.
- **C1** → (a) `lazisnu_test` lokal boleh di-reset kapan pun; staging/produksi read-only dengan izin terpisah.
- **C2** → Semua tahap staging disetujui bertahap; **STOP di staging — produksi diambil alih kamu**.
- **C3** → Freeze/staging bebas kapan pun; tidak ada petugas nyata aktif (hanya kamu yang aktif untuk uji coba).
- **C4** → (a) Forward-fix sebagai default; rollback hanya jika forward-fix tidak mungkin dalam batas waktu disepakati.
- **D1** → Cutover ditekan saat semua siap — tidak ada data penting di sistem sampai saat ini; semua data hasil rekayasa/uji coba.
- **D2** → Tidak ada petugas yang memiliki aplikasi (belum beredar/rilis).
- **D3** → (c) Petugas tidak melihat sama sekali siapa penutup tugasnya — satu-satunya sumber informasi adalah audit internal.
- **D4** → (a) Urutan paket: 01 → 02 → 03 → 04 → 05.
- **D5** → (b) Snapshot otomatis malam, disimpan 30 hari, hanya untuk verifikasi.

## Konteks besar — catatan data (fakta yang kamu nyatakan dua kali)

> **"Tidak ada data penting di sistem sampai detik ini; semua data hasil rekayasa dan uji coba; bahkan direncanakan semua data yang ada akan dihapus kelak."**
> — dikonfirmasi dua kali oleh pemilik (termasuk penguatan pada A6).

**Implikasi yang harus diingat sepanjang eksekusi:**

1. **Rekonsiliasi data historis praktis tidak membebani rilis** — tidak ada transaksi riil, uang riil, setoran riil, atau APK lama dari petugas nyata. Paket 05 menjadi jalur rilis (preflight, gerbang, smoke check), bukan jalur rekonsiliasi uang.
2. **Migrasi 0025–0028 tetap immutable di repo**, tapi target DB boleh dirombak (drop schema → re-apply) karena datanya disposable. Tidak perlu upaya rekonsiliasi.
3. **Paket 02 (APK legacy) bisa disederhanakan secara drastis** — kliring payload legacy sudah diputuskan dilepas (A6). Yang tersisa adalah integritas antrean offline untuk masa depan (APK baru yang belum dirilis).
4. **Paket 04 (F13, closure_outcome NULL)** sebagian besar bersifat kebijakan (default admin A7) — tidak ada beban audit uang riil.
5. **Paket 01 tetap PENTING** — lock protocol, FINAL, dan invarian harus sempurna **sebelum rilis pertama**, karena setelah rilis data akan langsung menjadi riil dan permanen. Paket 02/03/04 tetap dibutuhkan untuk fitur yang akan dipakai petugas.
6. **Paket 05 berubah** dari "audit + rekonsiliasi menyeluruh" menjadi "checklist rilis + verifikasi nyata di staging + go/no-go oleh pemilik". Uji APK lama end-to-end tidak diperlukan (tidak ada pengguna APK lama di lapangan); yang diperlukan hanya smoke test untuk APK **baru** saat akan rilis.
7. **Cutover** = rilis produksi publik oleh pemilik, bukan migrasi membosankan — kondisi **"semua ujian lulus dan bukti nyata terlampir"**, bukan izin formal dari LLM.
8. **Hapus data** akan dilakukan oleh pemilik sendiri; bila disetujui oleh pemilik secara eksplisit, kami bisa mengeksekusi pembersihan DB staging/produksi, tapi tidak akan dilakukan tanpa perintah tertulis terpisah.

**Tidak ada data penting HARI INI bukan alasan melonggarkan invarian.** Setelah rilis pertama, data menjadi riil — perlahan/ramah kebiasaan sebelum kebiasaan salah. Invarian kode yang benar sebelum rilis tetap tujuan utama.
