# Staging PWA Lazisnu

PWA staging disiapkan untuk petugas penjemputan dan staf keuangan.
Konfigurasi container, contoh rute HTTPS, dan panduan tersedia di repo.
Aktivasi layanan, DNS, sertifikat, akun staging, dan monitor ditunda
selama VM mati. Pengujian dilewati sesuai keputusan pemilik.

## Konfigurasi

| Komponen | Konfigurasi |
| --- | --- |
| Origin PWA | `https://staging-pwa.lazisnu.site` sebagai contoh. Gunakan hostname yang ditetapkan saat pengaktifan. |
| Backend | `https://staging-api.lazisnu.site`, melalui HTTPS dari server PWA. |
| Layanan | `pwa-staging` pada proyek Compose `lazisnu-pwa-staging`, port internal 4173 di jaringan `lazisnu_default`. |
| Reverse proxy | Ambil blok virtual host dari contoh Nginx. Manifest, service worker, dan API browser memakai origin PWA pada path root. |
| Health | `GET /health` memberi status kesiapan aset shell dan revisi image. Backend staging punya endpoint health tersendiri. |

Berkas konfigurasi tersedia di [Dockerfile PWA](../apps/pwa/Dockerfile),
[Compose PWA staging](../docker-compose.pwa-staging.yml), dan
[contoh virtual host Nginx](../nginx/pwa-staging.conf.example).

## Aktivasi setelah infrastruktur tersedia

Sebelum mengaktifkan build dengan **Tidak Dijemput offline**, terapkan
migrasi backend `0032_assignments_skip_operation` dan verifikasi bahwa
API mengirim revisi tugas dan ACK `operation_id`. Pertahankan dukungan
payload skip APK lama; jangan rilis PWA baru terhadap backend lama.

1. Buat image dari checkout yang memuat commit PWA. Beri tag berdasarkan
   commit dan simpan digest registry yang dihasilkan. Contoh perintah dari
   root repo pada mesin build yang sudah punya akses registry.

   ```sh
   pwa_revision=$(git rev-parse HEAD)
   pwa_image_tag="ghcr.io/bagus01darmawan-wq/lazisnu/pwa:sha-${pwa_revision}"
   docker build -f apps/pwa/Dockerfile --build-arg "PWA_REVISION=${pwa_revision}" -t "$pwa_image_tag" .
   docker push "$pwa_image_tag"
   ```

2. Tetapkan hostname HTTPS, arahkan DNS, dan pasang virtual host HTTP pada
   konfigurasi `http { ... }` Nginx staging. Bagian ACME memakai webroot
   `/var/www/certbot`. Setelah sertifikat diterbitkan melalui pengelolaan
   sertifikat staging, aktifkan blok HTTPS dengan nama dan lokasi
   sertifikat yang sesuai. Contoh virtual host menggunakan resolver
   Docker yang sudah didefinisikan di [konfigurasi Nginx](../nginx/nginx.conf).
3. Buat `.env.pwa-staging.local` di root checkout pada host staging. Isi
   origin dan digest yang dipilih. Ketika Compose membuat layanan,
   nama `pwa-staging` dapat diakses Nginx melalui jaringan bersama.

   ```dotenv
   PWA_STAGING_ORIGIN=https://staging-pwa.lazisnu.site
   PWA_STAGING_IMAGE=ghcr.io/bagus01darmawan-wq/lazisnu/pwa@sha256:<digest-image>
   ```

   ```sh
   docker compose --env-file .env.pwa-staging.local -f docker-compose.pwa-staging.yml pull pwa-staging
   docker compose --env-file .env.pwa-staging.local -f docker-compose.pwa-staging.yml up -d pwa-staging
   ```

4. Aktifkan monitor HTTPS untuk `/health` PWA pada Uptime Kuma dan pantau
   kesehatan backend staging melalui monitor backend. Catat hostname,
   revisi backend, commit dan digest PWA, serta versi IndexedDB untuk
   setiap rilis. Skema IndexedDB dari tahap implementasi ini adalah
   versi 5 (migrasi v4 menyimpan antrean lama). Untuk rollback, pakai build
   yang masih dapat membuka v5. [Penyimpanan PWA](../apps/pwa/src/storage.ts)

## Akses petugas dan data staging

Siapkan satu ranting staging dengan satu akun `PETUGAS` dan satu akun
`STAF_KEUANGAN` pada cakupan ranting yang sama. Berikan kata sandi masing-masing
melalui kanal internal dan catat penanggung jawab akun. Akun keuangan ranting
dapat menerima setoran petugas yang berada dalam cakupannya.

Siapkan satu periode aksi dengan tugas penjemputan aktif, satu tugas kunjungan
kaleng nonaktif, dan satu setoran petugas untuk Berita Acara. Gunakan nama,
kode QR, dan kontak sintetis sesuai konfigurasi backend staging. Tambahkan akun
ranting kedua bila cakupan tersebut diperlukan. Pembuatan akun dan data
mengikuti alur admin staging saat layanan kembali tersedia.

Jika paket staging mencakup PWA-10, siapkan akun `STAF_PENGUMPULAN`
dengan draf tugas di wilayahnya, akun `ADMIN_RANTING` untuk setoran
ranting, dan akun `ADMIN_KECAMATAN` untuk rekap Ranting dan Program MWC.
Persetujuan draf menerbitkan tugas ke petugas yang tercantum, sehingga
draf staging perlu menggunakan penugasan khusus lingkungan staging.

## Pasang di iPhone

1. Buka alamat HTTPS PWA staging yang dibagikan pengelola di Safari.
2. Buka menu **Bagikan** dan pilih **Tambah ke Layar Utama**.
3. Aktifkan **Buka sebagai app web** jika pilihan itu tampil, lalu ketuk **Tambah**.
4. Buka ikon **Lazisnu** dari Layar Utama dan masuk dengan akun staging.
   Pada pembukaan pertama, gunakan internet agar sesi dan data tugas tersedia.

Jika pilihan **Tambah ke Layar Utama** tersembunyi, buka **Edit Tindakan**
di bagian bawah menu Bagikan. [Panduan memasang app web dari Safari](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26)

Pengelolaan akun di Profil memakai backend yang menyediakan nomor OTP
terdaftar dan penanda sesi perangkat aktif. Sertakan perubahan kontrak
backend PWA-03 saat menyiapkan versi staging PWA yang memuat fitur ini.

## Pembaruan dan tautan menu

Setelah image baru aktif, PWA memberi tahu saat versi tersebut sudah
tersedia di perangkat. Petugas dapat menyimpan pengisian lalu memilih
**Perbarui**. Jika aplikasi yang sedang terbuka berasal dari versi sebelum
fitur pembaruan ini, tutup jendela dan tab Lazisnu yang masih terbuka, lalu
buka kembali dari ikon atau Safari agar service worker bisa berganti.
[Pembaruan service worker](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration)

Tautan seperti `/#tugas`, `/#setoran`, `/#persetujuan`, dan `/#rekap`
memakai hostname staging yang sudah ditetapkan. PWA mencocokkan tujuan
dengan peran setelah sesi tersedia.

## Pemulihan versi

Simpan digest image sebelumnya yang kompatibel dengan kontrak backend dan
versi IndexedDB yang sudah terpasang di perangkat. Jika perlu kembali ke image
tersebut, ganti `PWA_STAGING_IMAGE` dengan digest sebelumnya dan jalankan
ulang perintah `pull` dan `up -d pwa-staging` di atas. Pertahankan origin yang
sama. Jika image sebelumnya memakai versi IndexedDB lebih rendah, siapkan
image perbaikan yang tetap bisa membuka skema yang sudah dipakai.

Antrean yang menunggu sinkronisasi berada pada perangkat dan akun asal.
Selama pemulihan, pertahankan ikon PWA dan data situs agar antrean dapat
dibuka kembali dari perangkat tersebut.
