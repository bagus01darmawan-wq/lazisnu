# Indeks Pelaksanaan Tindak Lanjut Tinjauan Penyatuan Penjemputan

**Tanggal:** 2026-11-19  
**Status:** Rencana pelaksanaan; belum merupakan bukti perubahan kode, hasil tes baru, rekonsiliasi, migrasi, commit, atau deployment.  
**Laporan yang ditinjau:** [Laporan eksekusi tindak lanjut](../laporan-eksekusi-tindak-lanjut-penyatuan-penjemputan-2026-11-19.md).  
**Rencana yang dieksekusi sebelumnya:** [Rencana tindak lanjut penelusuran](../rencana-tindak-lanjut-penelusuran-penyatuan-penjemputan-2026-11-19.md).  
**Acuan bisnis asal:** [Rencana penyatuan penjemputan dan Masa jeda](../rencana-penyatuan-penjemputan-masa-jeda-2026-11-18.md).

Tinjauan terakhir menyimpulkan bahwa pekerjaan belum aman untuk cutover. Temuannya berasal dari penelusuran kode; skenario konkurensi, antrean, perangkat dan data aktual tetap harus dibuktikan melalui pengujian saat paket ini dilaksanakan. Hasil pengujian yang dilaporkan sebelumnya tetap dicatat sebagai hasil laporan tersebut, tetapi **bukan bukti** bahwa skenario tambahan dalam paket ini sudah lulus.

Dokumen ini merupakan pintu masuk, pemetaan seluruh temuan, dan gerbang integrasi. Setiap paket berisi langkah mandiri, batas perubahan, kasus verifikasi dan kriteria selesai. Jangan menafsirkan kotak/status rencana sebagai pekerjaan yang sudah dikerjakan.

## 1. Dokumen pelaksanaan

| Paket | Tujuan |
|---|---|
| [01 — Transaksi, FINAL dan lock](./01-transaksi-final-dan-lock.md) | Hilangkan kebuntuan agregat darurat/pool, lindungi semua writer FINAL, transfer, reopen dan konkurensi. |
| [02 — Antrean, koreksi dan legacy](./02-antrean-koreksi-dan-legacy.md) | Pertahankan payload dan niat koreksi, jujurkan ACK/penolakan, dan amankan replay APK lama. |
| [03 — Status, provenance dan perlu diperiksa](./03-status-provenance-dan-review.md) | Benarkan event provenance, waktu status dan perlakuan data yang belum terbukti. |
| [04 — Proyeksi laporan dan riwayat](./04-proyeksi-laporan-dan-riwayat.md) | Satu hasil efektif per tugas/periode pada seluruh permukaan, termasuk pengembalian historis. |
| [05 — Preflight, rekonsiliasi dan rollout](./05-preflight-rekonsiliasi-dan-rollout.md) | Buktikan preflight lintas skema, rekonsiliasi dan gerbang rilis tanpa perubahan data spekulatif. |

Ketergantungan yang harus dipertahankan saat mengintegrasikan:

```mermaid
flowchart LR
  A[01 Kontrak transaksi dan FINAL] --> B[02 Antrean dan replay]
  A --> C[03 Status dan ledger]
  B --> D[04 Laporan dan riwayat]
  C --> D
  A --> E[05 Preflight dan rollout]
  B --> E
  C --> E
  D --> E
```

Paket dapat disusun atau dikerjakan paralel setelah kontrak bersama disepakati, tetapi **tidak boleh dinyatakan selesai secara integrasi** sebelum dependensi dan pengujian lintas paket terpenuhi. Paket 05 dapat menyiapkan preflight/fixture sejak awal; pelaksanaan pada salinan staging, migrasi, cutover dan rollout tetap mengikuti gerbang §6.

## 2. Kontrak bisnis yang tidak diubah

1. **Satu tugas logis per kaleng dan periode.** Transfer adalah segmen tugas yang sama, bukan target tambahan. Kepemilikan assignment, pelaksana, dan sumber hasil dapat ditelusuri.
2. Diksi antarmuka: **Aktif**, **Masa jeda**, dan **Nonaktif**. Nilai internal lama tetap bermakna `AKTIF`, `NON_AKTIF` dan `DIKEMBALIKAN`. Nonaktif berarti fisik kaleng telah kembali dari donatur; penerimaan admin merupakan peristiwa yang berbeda.
3. Aktif dan Masa jeda sama-sama **penjemputan** dan tergabung dalam target, hasil dan pemasukan. **Kosong** hanya satu hasil; petugas tidak perlu memasukkan Rp0. Tidak Dikunjungi pada Masa jeda tetap ditampilkan sebagai tindakan tersebut dan masuk kelompok laporan **Tidak Dijemput**.
4. Kosong tetap memberi kesempatan mencatat kondisi fisik **tanpa** modal konfirmasi Kosong tambahan. Pengembalian oleh petugas tetap memerlukan konfirmasi ulang. Jangan membuat kondisi fisik, waktu atau pelaku yang tidak terbukti.
5. Koreksi **Kosong → Berisi** memakai koreksi nominal yang ada, bukan fitur hasil umum atau perluasan Jemput Sekarang; **Berisi → Kosong** tidak ditambahkan. Koreksi positif ke positif tidak mengaktifkan Masa jeda.
6. Pengecualian yang disepakati: koreksi **Kosong terbaru → Berisi** mengaktifkan kaleng yang sekarang Masa jeda, termasuk jika admin menetapkan Masa jeda setelah tanggal koleksi. Event admin lama tetap utuh. Hasil yang bukan terbaru atau kaleng yang fisiknya telah kembali/Nonaktif tidak otomatis diaktifkan. Pengecualian koreksi ini **tidak** boleh dipakai untuk mengizinkan penjemputan asli offline yang terlambat menimpa keputusan admin yang lebih baru.
7. Setoran **FINAL**, termasuk force-FINAL, membekukan mutasi tugas, hasil dan uang terkait sampai reopen yang sah. Penutupan target oleh admin tetap dapat dihitung sebagai **Dikembalikan oleh admin**, bukan diklaim sebagai keberhasilan petugas.
8. Untuk data lengkap dan atribusi yang dapat dibuktikan: `target = berisi + kosong + dikembalikan + tidak dijemput + belum selesai`. Data yang ambigu tetap terlihat sebagai perlu rekonsiliasi, bukan ditebak, dihapus, diam-diam disembunyikan, atau dianggap nol lengkap.
9. Pertahankan aturan enam Kosong, hak akses, periode, versi koleksi immutable, audit, event ledger, antrean per akun, serta snapshot BA/TTD. Perbedaan antara waktu tindakan dan waktu sinkronisasi harus tetap dapat ditelusuri.

## 3. Peta 13 temuan tinjauan terakhir

Nomor di bawah merujuk urutan temuan pada hasil tinjauan terakhir, **bukan** nomor temuan pada laporan sebelumnya. Satu baris memetakan pemilik penanganan; rincian dan uji ada di paket terkait.

| ID | Temuan hasil tinjauan | Paket |
|---|---|---|
| F01 | Agregat darurat memegang advisory lock lalu menunggu transaksi baru yang meminta lock identik. | [01](./01-transaksi-final-dan-lock.md) |
| F02 | Query global di dalam transaksi membutuhkan koneksi pool kedua dan dapat menyebabkan starvation. | [01](./01-transaksi-final-dan-lock.md) |
| F03 | Recovery riwayat menghapus antrean hanya karena assignment cocok dan dapat menghapus niat koreksi. | [02](./02-antrean-koreksi-dan-legacy.md) |
| F04 | Item gagal dipindah dari snapshot basi sehingga koreksi terbaru tidak ikut ke arsip gagal. | [02](./02-antrean-koreksi-dan-legacy.md) |
| F05 | Koreksi visit dapat mengabaikan input baru atau dianggap sukses setelah ditolak permanen. | [02](./02-antrean-koreksi-dan-legacy.md) |
| F06 | Patch provenance-only ditolak guard aplikasi dan constraint ledger. | [03](./03-status-provenance-dan-review.md) |
| F07 | `needs_review` belum mencegah otomatisasi dan tidak dibawa ke versi koreksi terbaru. | [03](./03-status-provenance-dan-review.md) |
| F08 | Hasil lama saat Masa jeda dapat mengaktifkan lagi pada waktu sync dan menimpa keputusan admin yang lebih baru. | [03](./03-status-provenance-dan-review.md) |
| F09 | Transfer masuk dan pembuatan tugas masih dapat menambah assignment pada periode petugas yang FINAL. | [01](./01-transaksi-final-dan-lock.md) |
| F10 | Urutan advisory/row lock dan pengurutan banyak periode dapat membentuk deadlock. | [01](./01-transaksi-final-dan-lock.md) |
| F11 | Q2 preflight membaca kolom pra-0026 yang belum ada dan dapat menandai petugas berbeda sebagai tertaut. | [05](./05-preflight-rekonsiliasi-dan-rollout.md) |
| F12 | Replay identik legacy di atas Rp10 juta ditolak schema sebelum pemeriksaan identitas replay. | [02](./02-antrean-koreksi-dan-legacy.md) |
| F13 | Pengembalian historis dengan `closure_outcome = NULL` belum masuk kategori Dikembalikan secara konsisten. | [04](./04-proyeksi-laporan-dan-riwayat.md) |

## 4. Peta pekerjaan yang sudah diakui belum selesai

Semua butir berikut berasal dari **§5 laporan yang ditinjau**, bukan temuan baru. Penomoran L mengikuti butir laporan agar tidak ada sisa pekerjaan yang hilang saat pelaksanaan.

| ID laporan | Pekerjaan yang masih tertunda | Paket |
|---|---|---|
| L01 | Suppression visit Kosong yang telah dikoreksi dan tombol koreksi pada riwayat mobile. | [04](./04-proyeksi-laporan-dan-riwayat.md), [02](./02-antrean-koreksi-dan-legacy.md) |
| L02 | Satu proyeksi hasil efektif dan target logis lintas produktivitas, overview, wilayah, mobile dan ekspor; label kaleng unik lintas periode. | [04](./04-proyeksi-laporan-dan-riwayat.md) |
| L03 | Uji konkurensi transaksi dengan barrier/latch, termasuk kedua urutan pemenang. | [01](./01-transaksi-final-dan-lock.md) |
| L04 | Reopen T7 dalam protokol lock identitas yang sama dengan finalisasi dan writer lain. | [01](./01-transaksi-final-dan-lock.md) |
| L05 | APK lama: ACK hilang, restart, upgrade, replay dan status pengiriman tidak pasti yang dapat ditindaklanjuti. | [02](./02-antrean-koreksi-dan-legacy.md), [05](./05-preflight-rekonsiliasi-dan-rollout.md) |
| L06 | Ekspos `needs_review` pada API/UI/laporan dan cegah fakta yang belum pasti dipakai untuk streak/otomatisasi. | [03](./03-status-provenance-dan-review.md), [04](./04-proyeksi-laporan-dan-riwayat.md) |
| L07 | Tes event provenance-only sampai rebuild/replay ledger. | [03](./03-status-provenance-dan-review.md) |
| L08 | Buktikan perilaku exit `psql` dan penerusan status error oleh wrapper/CI. | [05](./05-preflight-rekonsiliasi-dan-rollout.md) |
| L09 | Preflight pada salinan staging, migrasi staging/produksi, deployment dan aktivasi writer belum dilakukan; masing-masing perlu gerbang dan izin. | [05](./05-preflight-rekonsiliasi-dan-rollout.md) |
| L10 | Runbook dan laporan rekonsiliasi `perlu_periksa` untuk data historis. | [05](./05-preflight-rekonsiliasi-dan-rollout.md), [03](./03-status-provenance-dan-review.md), [04](./04-proyeksi-laporan-dan-riwayat.md) |
| L11 | Tinjau `lifecycleStatusAtCollection` dan status belum pasti pada jalur koreksi/resubmit, tanpa menghapus pengecualian bisnis yang disetujui. | [03](./03-status-provenance-dan-review.md) |
| L12 | Bedakan penutupan admin dan hasil petugas pada produktivitas per PPK, dengan label yang jujur. | [04](./04-proyeksi-laporan-dan-riwayat.md) |
| L13 | Statistik mobile `month_stats`/`stats-range` dan keterangan hasil pengembalian. | [04](./04-proyeksi-laporan-dan-riwayat.md) |
| L14 | Ekspor CSV metrik pengembalian dan definisi hasil yang sama. | [04](./04-proyeksi-laporan-dan-riwayat.md) |
| L15 | Persamaan kategori donut, uji komponen, dan verifikasi visual overview. | [04](./04-proyeksi-laporan-dan-riwayat.md), [05](./05-preflight-rekonsiliasi-dan-rollout.md) |

Laporan §1 baris 04 juga menyebut `requestPerataanAnggaran...` belum ada, tetapi tidak menjelaskan kontrak atau menemukan simbol implementasinya. Paket 01 harus **menelusuri dan mencatat cakupan yang benar** sebelum mengklaim semua writer tercakup; jangan mengarang endpoint atau fitur baru hanya dari nama tersebut.

## 5. Kontrak integrasi teknis

### 5.1 Transaksi dan lock

Paket 01 adalah pemilik protokol lock global. Kandidat awal yang harus dibuktikan terhadap **seluruh** writer ialah: temukan identitas yang diperlukan tanpa menjadikan pembacaan awal otoritatif; di dalam satu transaksi ambil semua kunci identitas setoran yang relevan dalam total order bersama—termasuk petugas asal/penerima dan scope ranting yang terdampak—lalu kunci baris kaleng dan tugas dalam urutan identitas yang stabil. Tahun/bulan dibandingkan secara numerik, bukan urutan teks tanpa padding. Setelah seluruh lock, baca ulang kepemilikan, status, FINAL, hasil, dan **keseluruhan set identitas yang harus dikunci**. Bila set berubah, batalkan transaksi dengan konflik yang dapat ditindaklanjuti; jangan mengambil kunci tambahan di luar urutan.

Inventarisasi dan pengujian dapat menunjukkan perlunya urutan setara yang berbeda; keputusan akhir harus berupa satu total order yang terdokumentasi dan berlaku pada submit/batch/manual, visit/skip, transfer/create/bulk/scheduler, admin, complete-period, agregat darurat, finalisasi dan reopen. Baris setoran yang belum ada tetap harus terlindungi oleh identitas stabil. Tidak boleh ada transaksi global independen atau query `db` global yang menunggu koneksi/lock yang sudah dipegang `tx` pemanggil. Hasil, assignment, nominal dan audit sukses harus atomik; aksi kalah tidak meninggalkan perubahan parsial.

### 5.2 Antrean dan idempotensi

Paket 02 adalah pemilik kontrak payload beku dan niat koreksi. Tidak ada ACK berdasarkan assignment saja. Replay memerlukan identitas, kepemilikan dan payload yang terbukti identik; payload yang sudah atau mungkin sudah dikirim tidak ditimpa. Handoff ke antrean koreksi harus persisten dan dapat dipulihkan sebelum sumbernya dihapus, termasuk ACK tanpa `server_id`, penolakan enqueue, gagal permanen, crash dan restart. UI tidak boleh menyatakan koreksi diterapkan atau niat baru tersimpan bila server menolak atau payload baru tidak benar-benar tersimpan.

Batas Rp10 juta untuk koreksi **baru** petugas tetap berlaku. Operasi legacy yang memang sudah diterima dapat diakui sebagai replay hanya setelah autentikasi, otorisasi, identitas dan isi dibuktikan; pengecualian replay tidak boleh mengizinkan transaksi baru di atas batas.

### 5.3 Waktu, provenance dan laporan

Paket 03 menentukan apakah status saat tindakan cukup terbukti. Bila tidak, payload dan sumber tetap tersimpan sebagai **perlu diperiksa**, status tersebut tetap melekat pada versi koreksi, dan fakta lifecycle yang belum terbukti tidak dipakai untuk memutuskan otomatisasi penjemputan awal atau streak. Jangan melompati hasil tidak pasti sehingga rangkaian lama diam-diam mencapai ambang. Operator perlu permukaan, bukti, otorisasi, keputusan dan audit yang dapat ditelusuri.

Pengecualian koreksi pada §2 butir 6 tetap berlaku jika fakta yang diperlukan—hasil asal Kosong, koreksi menjadi Berisi, identitas dan keterkinian hasil, serta status saat ini Masa jeda dan fisik belum kembali—terbukti. Ketidakpastian **khusus lifecycle historis** tidak dengan sendirinya membatalkan koreksi tersebut dan flag historis tetap dipertahankan. Jika identitas, keterkinian atau pengembalian fisik sendiri tidak terbukti, tahan keputusan otomatis untuk diperiksa.

Paket 04 memakai hasil efektif per **tugas logis dan periode**, dengan hubungan koleksi–visit yang terbukti; pasangan berbeda tanpa bukti tidak boleh disembunyikan hanya karena kaleng/periode sama. Event observasi dan versi keuangan asal tetap utuh. Atribusi pengembalian admin dan petugas dibedakan tanpa memecah laporan Aktif/Masa jeda. Paket 05 menyediakan inventaris dan jalur rekonsiliasi untuk bukti historis yang tidak cukup.

## 6. Gerbang verifikasi dan keselamatan

1. **Jangan jalankan migrasi, deployment, aktivasi writer, atau meminta petugas memakai APK baru** sebelum masalah prioritas tinggi ditangani, paket terintegrasi dan gerbang berikut terpenuhi. Rencana ini bukan persetujuan menjalankan aksi tersebut.
2. Lingkungan test harus dapat dibuktikan **disposable/terisolasi dan diotorisasi** sebelum perintah yang mengubah atau mereset schema. Laporan menyatakan `.env` dapat mengarah ke Supabase: jangan membaca/mencetak rahasia, memakai konfigurasi tersebut secara membabi buta, atau menjalankan perintah reset database terhadap target yang belum diverifikasi.
3. Migrasi 0025–0028 menurut laporan sudah diterapkan pada database test; perlakukan sebagai **immutable**. Bila diperlukan perubahan schema/constraint, periksa journal dan tambahkan migrasi berikutnya. Buktikan jalur database baru dan upgrade dari skema yang sudah ada.
4. Jalankan hanya tes terarah yang membuktikan hasil konsumen dan skenario baru: barrier/latch untuk konkurensi, ACK hilang/crash/restart dan APK legacy, error/exit `psql` terhadap fixture, timeline ledger, serta fixture lintas laporan. Uji visual browser dan perangkat/emulator secara nyata; jika tidak dapat dilakukan, catat belum terbukti.
5. Preflight pada salinan yang diizinkan harus read-only, berhenti dengan status gagal pada error, dan menampilkan konflik/ketidakpastian dengan bukti. Rekonsiliasi hanya oleh pihak berwenang; jangan menghapus atau memilih pemenang secara otomatis. Bandingkan nominal efektif, setoran, BA dan tanda tangan sebelum/sesudah.
6. Akses read-only ke staging, migrasi staging/produksi, commit/push, deployment dan aktivasi writer membutuhkan izin sesuai tindakan masing-masing; persetujuan dokumentasi atau implementasi lokal bukan persetujuan otomatis. Setelah writer baru menerima data, rollback memerlukan pause/drain dan rekonsiliasi yang sudah diuji; jangan langsung menghidupkan writer lama.
7. Laporan pelaksanaan harus memisahkan **kode**, **tes aktual**, **visual/perangkat**, **APK lama**, **preflight**, **rekonsiliasi**, **migrasi** dan **deployment**. Untuk tiap F01–F13 dan L01–L15 catat bukti, status, kendala dan hasil aktual; jangan menyebut pekerjaan parsial sebagai selesai menyeluruh.

## 7. Kriteria selesai paket keseluruhan

- Seluruh F01–F13 dan L01–L15 dipetakan ke perubahan dan bukti pengujian, dengan cakupan penelusuran simbol perataan yang disebut laporan dijelaskan.
- Tidak ada niat koreksi atau transaksi lokal yang hilang atau diakui secara palsu akibat race, kegagalan, ACK hilang, upgrade atau restart; penolakan dan data ambigu terlihat serta dapat ditindaklanjuti.
- Semua writer mengikuti protokol lock bersama; satu hasil sah per tugas, force-FINAL terlindungi, reopen sah, dan tes barrier/pool membuktikan tidak ada deadlock atau snapshot finansial basi pada skenario yang ditentukan.
- Provenance observasi sah bertahan setelah replay; data `needs_review` tidak memicu otomatisasi spekulatif; pengecualian koreksi Kosong terbaru tetap berlaku.
- Seluruh permukaan melaporkan hasil efektif dan pengembalian dengan atribusi yang jujur, atau menampilkan ketidaklengkapan yang dapat direkonsiliasi. Dokumen FINAL dan uang tidak ditulis ulang tanpa prosedur sah.
- Preflight lintas skema, rekonsiliasi, uji migrasi, APK lama dan visual memiliki bukti nyata. Staging/produksi hanya disentuh setelah izin dan setiap gerbang yang berlaku dipenuhi.
