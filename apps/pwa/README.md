# Lazisnu Petugas PWA — alur inti

**Status: pratinjau untuk pengembangan dan pengujian. Ini belum siap menggantikan APK.** Basis integrasinya adalah `staging` setelah penyatuan penjemputan (#243), alur inti (#253), dan Tidak Dijemput offline (#255). Tahap lanjutan mengadaptasi fitur terpilih dari #241; #241 tidak digabung ulang.

## Cakupan

Akun `PETUGAS` dapat masuk dengan kata sandi atau OTP bila backend mendukungnya, membuka Beranda dan daftar tugas penjemputan, membaca QR atau memasukkan kode manual, serta mencatat hasil Berisi atau Kosong. Tugas dan catatan tersimpan per akun di perangkat. Riwayat dan panel pemulihan membedakan catatan lokal, konfirmasi server, serta penolakan yang perlu ditinjau.

`Tidak Dijemput` bisa disimpan di perangkat bila revisi tugas sudah tersinkron. Setelah koneksi pulih, PWA mengirim ID operasi dan revisi yang sama sampai menerima konfirmasi yang cocok. Jika tugas, akses, atau periode tidak lagi berlaku, catatan tetap tersimpan untuk ditinjau. Catatan dari prototipe tanpa versi kontrak tidak dikirim otomatis.

Fitur ini memerlukan backend dengan migrasi `0036_assignments_skip_operation` (dan `0038_web_push_subscriptions` untuk Web Push) sebelum dapat digunakan. Permintaan APK lama tanpa ID operasi tetap didukung. Kunjungan (isi atau tanpa nominal) dan koreksi nominal dapat dicatat di perangkat; sinkronisasinya memakai kontrak backend yang ada. Koreksi nominal positif hanya tersedia dari riwayat terkonfirmasi dalam jendela 24 jam. Setoran menampilkan BA dan tanda tangan online untuk petugas dan `STAF_KEUANGAN`. Tanda tangan petugas ditahan selama periode itu masih memiliki catatan lokal yang belum dikonfirmasi; tanda tangan dan finalisasi tetap memakai aturan dan versi dokumen backend. Profil mendukung pemantauan dan pencabutan sesi perangkat lain. Petugas dapat mengatur sandi melalui OTP ke nomor yang ditentukan backend. Koreksi nomor pemilik hanya online, dari penjemputan milik petugas yang memenuhi batas 24 jam; perubahan profil berlaku untuk transaksi berikutnya dan tidak menimpa snapshot atau mengirim ulang pesan lama. Staf Pengumpulan dapat melihat dan menyetujui draf; Admin Ranting dan Kecamatan membaca rekap dalam cakupannya. Di tab Rekap, Admin Ranting membaca setoran PPK rantingnya, memfinalkan setoran macet (force finalize), dan membuka kembali setoran Final — keduanya wajib dengan alasan dan tetap memakai aturan serta versi dokumen backend. Penyelesaian periode dan kunci periode tidak ada di PWA.

Notifikasi perangkat (Web Push, Batch 12) tersedia untuk semua 5 peran PWA melalui kartu **Notifikasi Perangkat** di Profil. Pengguna menekan **Aktifkan Notifikasi**; browser membuat langganan dan PWA menyimpannya ke server (`/api/push/config`, `POST/DELETE /api/push/subscriptions`, diteruskan ke `/v1/mobile/web-push/...`). Saat logout, langganan dilepas sebelum sesi berakhir; saat akun berganti, langganan yang masih ada diikat ulang ke akun aktif. Klik notifikasi membuka halaman sesuai jenis, peran, dan `recipient_user_id`. Di iPhone/iPad, Web Push hanya aktif bila PWA dipasang ke Layar Utama (Safari → Bagikan → Tambah ke Layar Utama); di tab Safari biasa kartu menampilkan panduan. Pengiriman membutuhkan kunci VAPID di backend (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; kosong = nonaktif) dan migrasi `0038_web_push_subscriptions` yang dijalankan pemilik saat deploy. Pengiriman push sungguhan di iPhone fisik belum diuji sampai staging HTTPS + kunci VAPID tersedia.

## Demo lokal

Dari root monorepo, dengan Node.js 24 dan pnpm sesuai `package.json`:

```sh
pnpm --filter @lazisnu/pwa install --frozen-lockfile
pnpm --filter @lazisnu/pwa build
pnpm --filter @lazisnu/pwa demo
```

Buka <http://127.0.0.1:4173>. Demo memakai akun `petugas-uji` / `uji-saja`, QR `LAZ-UJI-001`, dan backend fixture di memori; akun `admin-uji` / `uji-saja` membuka tab Rekap Admin Ranting dengan satu setoran macet. Demo bukan pengujian backend staging dan tidak mengirim pesan sungguhan.

Untuk mencoba jaring pengaman layar dari demo yang sama, jalankan `DEMO_BROKEN_RECAP=1 pnpm --filter @lazisnu/pwa demo` lalu masuk sebagai `kecamatan-uji`: server tiruan sengaja mengirim rekap MWC berbentuk salah, sehingga tab Rekap menampilkan panel "Halaman ini gagal dimuat" alih-alih layar kosong, dan navigasi tetap bisa dipakai.

Untuk pengembangan dengan backend lokal, contoh:

```sh
PORT=4173 PWA_ORIGIN=http://127.0.0.1:4173 LAZISNU_API_URL=http://127.0.0.1:3001 pnpm --filter @lazisnu/pwa start
```

Gunakan data uji dan sesuaikan port backend. Tidak ada konfigurasi deploy baru di PR ini.

## Staging HTTPS

Lihat [runbook staging](../../docs/PWA-STAGING-LAZISNU.md) untuk build image, smoke lokal, aktivasi manual dari digest, dan rollback yang mempertahankan antrean IndexedDB v5. Build/publikasi image bukan deploy.

## Kontrak dan gerbang penerimaan

- Catatan baru mengirim `result_outcome` eksplisit; `KOSONG` menghilangkan `nominal` dari payload. Catatan lama yang mungkin pernah dikirim mempertahankan format awalnya agar percobaan ulang tidak mengubah identitas payload.
- CI memeriksa tipe, tes, dan build PWA. Job backend menjalankan tes integrasi batch dengan serializer PWA yang sebenarnya dan Postgres/Redis: hasil Kosong, kegagalan parsial, serta replay tanpa koleksi ganda.
- CI backend juga menguji penolakan lintas akun dan perubahan periode/revisi, pengiriman ulang identik, penolakan setelah tugas dibuka kembali, serta kompatibilitas APK lama. Tes PWA mencakup koneksi gagal, konfirmasi yang tidak cocok, dan penolakan permanen yang tetap tercatat.
- Sebelum membuka fitur tahap lanjutan untuk operasional, gunakan akun uji terpisah untuk petugas, bendahara, staf pengumpulan, admin ranting, dan admin kecamatan. Verifikasi tanda tangan dua peran dan versi BA, penolakan lintas peran/wilayah, force finalize dan buka kembali setoran oleh admin ranting (alasan wajib, penolakan saat versi berubah), pencabutan sesi lain, serta perubahan kontak tanpa perubahan nominal atau pengiriman ulang.
- Sebelum menggantikan APK, buktikan **Tidak Dijemput offline dan pemulihan sinkronisasi di iPhone fisik**, di Safari dan dari Layar Utama. Gunakan staging HTTPS serta akun/data uji yang disetujui. Catat saat mode pesawat, tutup dan buka kembali, pulihkan koneksi, lalu cocokkan satu perubahan di server dengan satu konfirmasi di riwayat. Ulangi dengan respons hilang dan tugas yang berubah, lalu pastikan tidak ada duplikasi dan penolakan tetap terlihat. Jangan menyimpulkan kesiapan rilis dari CI atau simulasi browser saja.
