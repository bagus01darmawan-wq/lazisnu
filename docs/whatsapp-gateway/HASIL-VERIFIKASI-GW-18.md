# GW-18 — Notifikasi staf hanya lewat push aplikasi

**Basis audit:** `staging` `11ef6ad`, 10 Desember 2026. Kebijakan [PR #204](https://github.com/bagus01darmawan-wq/lazisnu/pull/204) sudah masuk staging. OTP login dan ucapan penjemputan pemilik kaleng bukan bagian perubahan ini.

## Bukti dan perbaikan

- [Tes backend](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48497479990/job/148983948157) lulus untuk push berhasil, token kosong, kegagalan/exception FCM, dan job lama `send-text` yang dilewati. Dispatcher tetap mencatat hitungan push dan tidak membuat fallback WhatsApp. FCM pada tes tersebut memakai mock, bukan perangkat sungguhan.
- Pemeriksaan baca-saja pada container backend staging yang sehat di revisi `11ef6ad`: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, dan `FIREBASE_PRIVATE_KEY` **tidak terisi**. SDK tersedia di image. Konfigurasi klien APK memuat package staging, tetapi itu tidak menggantikan kredensial pengirim di server. Endpoint `/health/ready` tidak menguji FCM.
- Di Android 13+, deklarasi manifest saja tidak menampilkan dialog `POST_NOTIFICATIONS`. SDK `@react-native-firebase/messaging@27.1.0` mengembalikan `AUTHORIZED` pada Android tanpa meminta izin runtime. Selanjutnya aplikasi mengecek dan meminta izin sistem sebelum mendaftarkan token, melewati permintaan runtime pada Android versi lama, dan tidak mendaftarkan token baru ketika izin ditolak. Token serta detail error registrasi tidak lagi dicetak oleh kode push.
- Tes lokal: 7/7 skenario push lulus; typecheck, ESLint dan Prettier pada perubahan lulus. Ini belum membuktikan dialog atau receipt di HP.

## Checklist uji satu perangkat staging

1. Operator menyiapkan konfigurasi FCM **hanya di backend staging** dengan kredensial resmi untuk proyek yang sesuai dengan APK staging. Validasi tanpa mencetak nilai atau mencampur konfigurasi produksi. Jangan kirim private key atau token perangkat melalui chat.
2. Perbarui package `com.lazisnucollectorapp.staging` dengan APK build staging, tanpa menghapus data atau menyentuh APK produksi. Jika Android menolak pembaruan karena tanda tangan berbeda, hentikan; jangan uninstall atau clear data untuk memaksa instalasi. Akun dan koleksi offline yang belum sync harus tetap aman.
3. Login ke satu akun staf uji. Pada Android 13+, buktikan dialog izin saat belum diberikan. Jika sudah diberi izin, dialog tidak muncul lagi. Verifikasi `POST /mobile/device-token` berhasil tanpa menyimpan token pada bukti. Jangan menghapus data aplikasi demi menguji penolakan.
4. Dengan izin operator dan APK di latar belakang, picu **satu** notifikasi lewat jalur aplikasi yang cakupannya dipastikan hanya akun/perangkat uji. Cocokkan `push_ok` dan `wa_queued=0`, lalu buktikan notifikasi terlihat di HP. Jika memakai template BA siap, periksa ketukan membuka Setoran. Jangan gunakan event yang mengirim ke banyak staf atau membuat transaksi nyata hanya untuk tes ini.

## Bukti staging dan tindak lanjut pengikatan token

- Kredensial staging diaktifkan melalui PR #237 hanya pada `backend-staging`; SDK modular dideploy via PR #238. Pada 10 Desember 2026 pukul 21.41 WIB, FCM menerima **satu** pesan uji dengan pembatas package staging. Pemilik mengonfirmasi pesan tampil dan ketukan membuka aplikasi. Uji ini tidak melibatkan WhatsApp, transaksi, atau deep link BA tertentu.
- Pemeriksaan baca-saja menemukan satu token yang tercatat pada **5 akun aktif staging**. Tidak ada bukti pesan bisnis salah kirim. `0031_gw18_unique_fcm_token.sql` (sebelumnya `0029`, diurutkan ulang setelah GW-19 sebelum pernah dijalankan) dirancang untuk menonaktifkan ikatan ambigu, mempertahankan token unik, dan mencegah duplikat di database. Tidak mengubah transaksi, peran, sesi login, atau data offline ponsel. Akun yang terdampak perlu membuka aplikasi/mendaftar ulang.
- Saat registrasi, akun aktif mengambil alih token dalam satu transaksi. Logout melepaskan **token yang masih cocok dengan akun saat itu**, tanpa mencabut refresh token biometrik. Penulisan token klien memakai sesi yang diambil sebelum permintaan, tanpa retry dengan akun baru. Callback lama dibatalkan ketika sesi berhenti.
- Logout offline tidak dapat menjamin server menerima pencabutan. Push operasional baru menampilkan **teks umum**, bukan nama, nominal, atau isi laporan. Ketukan BA hanya membuka Setoran bila ID penerima cocok dengan akun yang sedang aktif. Pesan yang sudah berada di antrean FCM/Android sebelum perubahan tidak bisa ditarik oleh migrasi.
- **Tindak lanjut pada perangkat:** gunakan APK staging dari `91e4b49` untuk menguji dua akun dummy pada satu HP. Periksa akun A terikat, logout A online melepas ikatan, login B dengan token yang sama menyisakan B sebagai satu-satunya pemilik, dan callback lama tidak bisa menimpa B. Ulangi logout tanpa jaringan; setelah B login online, pastikan pemilik token kembali tunggal. Lakukan verifikasi baca-saja terlebih dahulu, tanpa membuat transaksi atau mengirim ke penerima di luar akun uji.

## Status per 11 Desember 2026

GW-18 ditutup sesuai [keputusan pemilik](https://github.com/bagus01darmawan-wq/lazisnu/pull/236#issuecomment-7593147941).
[PR #236](https://github.com/bagus01darmawan-wq/lazisnu/pull/236) kemudian digabung ke `staging` (`91e4b49`).
[Deploy backend dan migrasi 0031](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48621660927/job/149425758843) serta
[build APK staging](https://github.com/bagus01darmawan-wq/lazisnu/actions/runs/48621660927/job/149422868472) lulus. Penerimaan satu
push langsung sudah dikonfirmasi pada 10 Desember. Uji dua akun dan logout
offline pada APK baru masih tercatat sebagai tindak lanjut perangkat.
