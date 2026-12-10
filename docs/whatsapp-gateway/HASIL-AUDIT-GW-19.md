# GW-19 — Audit awal penyatuan nomor pemilik dan integrasi offline

**Basis:** `origin/staging` `56a1c7e`, sesudah fetch. Audit kode, metadata CI, dan satu probe sintetis lokal. Tidak mengakses database staging/produksi, mengirim pesan, menjalankan migrasi, atau menguji APK di perangkat.

Lihat [rencana penghapusan `owner_phone`](PENJAJAKAN-OWNER-WHATSAPP-GW-19.md) untuk keputusan terbaru: tidak ada APK yang dipakai, jadi tidak perlu uji upgrade, alias, atau fallback. Bagian uji APK lama di bawah adalah usulan awal, bukan syarat rencana terbaru.

## Apa yang sudah ada

- Kompatibilitas awal `ef1102a` sudah ada di staging. `canService` dual-write pada create dan saat perubahan nomor; impor juga mengisi kedua kolom. Respons tugas/scan, riwayat dan laporan memakai `owner_phone` sebagai alias `owner_whatsapp`; pencarian memakai `owner_whatsapp`. Kolom fisik `owner_phone` masih ada. Dual-write tidak memperbaiki baris lama yang berbeda jika edit tidak menyertakan nomor, dan tidak menjamin penulis lama/eksternal ikut mematuhinya.
- Batch offline menyimpan identitas transaksi, nominal dan waktu pengambilan, bukan tujuan WhatsApp. Saat batch diterima, `mobileSyncService` memanggil `submitCollection`; GW-06 membekukan nomor/nama profil dari baris kaleng yang dikunci pada pencatatan server. Jadi **edit sebelum perangkat sinkron** dapat mengubah tujuan bagi transaksi yang masih di perangkat; **edit setelah commit** tidak mengubah snapshot terisi. Koreksi membuat baris baru dengan snapshot profil saat koreksi, bukan menulis ulang transaksi asal.
- Migrasi `0027_gw06_recipient_snapshot.sql` mengisi baris lama dari profil pada waktu migrasi; itu bukan bukti tujuan historis pesan. Jalur pengiriman awal, rekonsiliasi, dan alasan di WA Monitor masih memakai profil sebagai fallback jika snapshot `NULL`. Snapshot string kosong sendiri tidak diganti dengan profil. Log/job yang sudah punya tujuan bukan kandidat backfill GW-19.
- [CI staging pada `56a1c7e`](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48562551801): backend dan Deploy staging sukses, job mobile dilewati. Bukti ini tidak menggantikan uji APK lama/offline, rekonsiliasi, atau rollback. Audit 112 baris/0 konflik dari 28 November hanya bukti historis staging.

## Temuan yang perlu ditangani sebelum cutover

| Temuan | Dampak dan tindak lanjut |
| --- | --- |
| Pada basis `56a1c7e`, `whatsappGatewayDirectory.ts:isRecipientEligible` masih mencocokkan `cans.ownerPhone` atau `cans.ownerWhatsapp`. | Refaktor lokal menjadikan `owner_whatsapp` satu-satunya sumber profil saat ini untuk BERHENTI/AKTIFKAN. Nomor yang hanya ada di kolom lama tidak otomatis layak; snapshot/notifikasi yang sah tetap berlaku dalam retensi per ranting. Kontrak API dan skema tidak berubah. |
| `CollectionScreen.tsx` menjanjikan pesan akan dikirim ke `task.owner_phone` setelah penjemputan disimpan. | Nomor itu bisa berasal dari cache offline, bukan snapshot server; pesan juga belum tentu dijadwalkan atau terkirim. Kandidat perubahan pertama: hilangkan janji tujuan/pengiriman di layar sukses; jika nomor profil tetap ditampilkan, bedakan dari tujuan historis. Uji versi APK yang masih didukung. |
| Impor masih bisa menghasilkan placeholder `0000000000`. | Pengirim pertama menguji nomor tidak kosong, bukan kelayakannya. Probe memakai helper `normalizePhoneTo62` dan regex `isValidReconcilerPhone` mengonfirmasi bahwa placeholder lolos pemeriksaan format rekonsiliasi; WA Monitor memakai helper yang sama. Ini bukan bukti pesan pernah dikirim. Sebelum rilis yang mengklaim memenuhi keputusan nomor bermasalah, sepakati validasi yang konsisten untuk submit online/batch/koreksi, rekonsiliasi, dan tampilan. Transaksi harus tetap tersimpan; jangan memproses ulang pesan lama hanya karena profil diperbaiki. |
| Fallback `NULL` GW-06 dan penulis lama belum diverifikasi secara operasional. | Jangan menutup fallback atau mengisi ulang snapshot tanpa membuktikan bagaimana baris lama yang masih `NULL` terbentuk dan ditangani. Jangan hentikan dual-write atau hapus kolom sebelum inventaris penulis/pembaca, audit agregat terkini, serta rehearsal rollback dan restore. Ikuti [gerbang STOP cutover](../ci/checklist-staging-cutover-nomor-pemilik.md); lock saja tidak cukup. |

## Uji berikutnya — fixture sintetis, tanpa kirim WA nyata

1. Siapkan satu kaleng dengan nomor kanonis A dan nilai legacy yang sengaja berbeda di lab. Verifikasi tugas, scan, riwayat, laporan dan pencarian memakai nomor kanonis; uji akses per ranting. Uji BERHENTI/AKTIFKAN terpisah dengan fixture snapshot dan metadata, tanpa pesan nyata.
2. APK/cache lama menampilkan A saat offline. Buat satu penjemputan offline; edit profil ke B sebelum sinkron. Setelah reconnect, cek transaksi tercatat satu kali dengan nominal/waktu yang sama, antrean dilepas hanya setelah konfirmasi, dan snapshot transaksi berisi B. Coba kirim ulang `offline_id` yang sama; tidak boleh membuat transaksi/snapshot baru. Setelah edit ke C, refresh profil dan pastikan riwayat WA/job lama tetap menunjuk B. Jika membuat koreksi, cek baris baru menunjuk C dan baris asal tetap B.
3. Uji nomor kosong/placeholder/format salah pada transaksi baru. Setelah kebijakan diterapkan, penerimaan harus menunjukkan transaksi tersimpan, tidak ada job kirim/retry, dan edit profil tidak memicu rekonsiliasi untuk pesan yang dilewati. Uji jalur submit online, batch dan koreksi; cek juga klasifikasi WA Monitor. Jangan gunakan data/penerima nyata.
4. Baru ajukan audit agregat baca-saja dan uji APK staging pada lingkungan yang disetujui. Jika ada konflik nomor, tahan perubahan dan jangan menyalin salah satu kolom otomatis. Rollback/restore dan verifikasi konsumen eksternal wajib sebelum usulan migrasi destruktif; staging bukan bukti produksi.

Tes repo yang sudah ada sebagai titik awal: `collectionSubmission.integration.test.ts` (GW-06), `whatsappReconciliation.test.ts`, `mobileSyncService.test.ts`, dan `offlineFlowRegression.test.ts`. Bukti regresi lokal di bawah terpisah dari audit kode awal.

## Uji regresi lokal GW-19

- Mobile (`offlineFlowRegression.test.ts`): **18 lulus**, termasuk dua kasus GW-19. Antrean tetap ada saat offline, batch tidak membawa nomor profil dari cache, dan item baru dilepas setelah ACK `COMPLETED` atau `ALREADY_SYNCED`. Penyimpanan dan API dimock; ini bukan uji APK.
- Backend (`collectionSubmission.integration.test.ts`): **7 lulus**, termasuk kasus GW-19, memakai route batch, riwayat, dan koreksi pada PostgreSQL 18.7 lokal yang dimigrasikan. Mock pengiriman dan pembatalan WhatsApp; tidak ada pesan nyata. Fixture A → B → C memeriksa transaksi dan tujuan saat sinkron, alias profil saat ini pada riwayat, replay `offline_id`, serta snapshot baru setelah koreksi.
- Refaktor GW-09 (`wa-missing.integration.test.ts` dan `whatsapp-gateway-directory.test.ts`): **8 lulus**. Nomor kanonis cocok hanya di rantingnya; nomor yang hanya ada di kolom lama tidak cocok. Kelayakan dari snapshot/notifikasi tetap berlaku sampai batas retensi. Tidak ada deploy atau penghapusan kolom; penulisan ganda masih dipertahankan untuk masa transisi.
