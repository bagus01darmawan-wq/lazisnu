# Lazisnu System Architecture

Dokumen ini merinci arsitektur teknis sistem Lazisnu Infaq, mencakup desain database, alur sinkronisasi mobile, dan prinsip integritas data.

## 1. Integritas Data: Append-only Ledger (Immutability)

Tabel `collections` (koleksi) dirancang dengan prinsip **IMMUTABLE** (tidak dapat diubah). Hal ini untuk menjamin transparansi dan audit trail yang sempurna bagi dana umat.

### Aturan Bisnis:
- Dilarang keras menggunakan perintah `UPDATE` atau `DELETE` pada tabel `collections`.
- Segala bentuk koreksi atau perubahan nominal harus dilakukan melalui mekanisme **Re-submit**.
- Setiap kali data dikoreksi, sistem akan melakukan `INSERT` baris baru dengan:
  - `submit_sequence` yang bertambah (sequence++).
  - Alasan perubahan disimpan di kolom `alasan_resubmit`.
- Penentuan data "Terbaru" (Latest) dilakukan secara dinamis melalui kueri SQL menggunakan `max(submit_sequence)` per penugasan/kaleng, bukan menggunakan flag status.

> Catatan penegakan di database (selaras dengan `AGENTS.md` dan `.agents/rules/04-business-rules.md` BR-01): larangan `UPDATE`/`DELETE` di atas adalah kebijakan wajib di seluruh kode aplikasi. Pagar di level database dari `apps/backend/src/database/migrations/0004_immutable_rule.sql` lebih sempit: hanya `DO INSTEAD NOTHING` untuk `DELETE` dan `UPDATE` yang mengubah kolom `nominal`. Kolom lain tidak diblokir rule database tersebut, dan keberadaan rule ini di database produksi tidak terbukti hanya dari repo karena jalur migrasi memakai `drizzle-kit push` yang dapat melewati berkas migrasi SQL. Tidak ada pengecualian `is_latest` (kolom `is_latest` sudah dihapus di migrasi 0002).

```sql
-- Contoh kueri untuk mengambil data terbaru secara dinamis
SELECT * FROM collections c1
WHERE submit_sequence = (
    SELECT MAX(submit_sequence) 
    FROM collections c2 
    WHERE c2.assignment_id = c1.assignment_id 
    AND c2.can_id = c1.can_id
);
```

## 2. Strategi Offline-First (Mobile)

Aplikasi petugas dirancang untuk bekerja di area dengan koneksi internet yang tidak stabil (blindspot).

### Alur Kerja:
1. **Local Enqueue:** Data koleksi disimpan terlebih dahulu ke dalam antrean lokal (MMKV Storage) dengan `offline_id` unik (UUID).
2. **Background Sync:** Aplikasi akan mencoba mengirimkan data ke server jika mendeteksi koneksi internet.
3. **Exponential Backoff:** Jika gagal (server down atau sinyal lemah), sistem akan mencoba kembali dengan jeda waktu yang meningkat secara eksponensial (1s, 2s, 4s, dst) hingga maksimal 3 kali percobaan per sesi.
4. **Deduplication:** Server menggunakan `offline_id` untuk memastikan tidak ada data ganda jika terjadi kegagalan koneksi di tengah proses pengiriman.

## 3. Distribusi Aplikasi & Update

Pembaruan aplikasi disebarkan lewat mekanisme **update-in-app**: aplikasi membandingkan
`versionCode` APK-nya dengan endpoint publik `GET /v1/mobile/version`, lalu menampilkan
modal pembaruan dan mengunduh APK per-ABI dari `apk.lazisnu.site` (Cloudflare R2).

### Konfigurasi:
- `versionName`/`versionCode` ditulis literal di `apps/mobile/android/app/build.gradle` (deterministik, tanpa auto-increment).
- Rilis: push tag `v*` → `.github/workflows/release.yml` (Gradle di runner GitHub, matriks 2 APK per-ABI: `arm64-v8a` dan `armeabi-v7a`, tanpa `universal`) → unggah R2 → dispatch `ci.yml` untuk deploy blue-green.
- EAS/OTA (Expo EAS Update) sudah tidak dipakai — dibongkar 2026-09-02.

## 4. Keamanan API

- **JWT + RBAC:** Semua akses API dilindungi JWT dengan validasi Role-Based Access Control. Sumber kebenaran role: enum `UserRole` di `packages/shared-types/src/index.ts` — 5 role: `ADMIN_KECAMATAN` (Admin Kecamatan), `ADMIN_RANTING` (Admin Ranting), `PETUGAS`, `STAF_PENGUMPULAN` (Staf Pengumpulan), dan `STAF_KEUANGAN` (Staf Keuangan). Role `BENDAHARA` sudah dihapus (D-11); istilah Bendahara hanya dipakai sebagai sebutan jabatan penandatangan BA (D-22).
- **Audit Logs:** Setiap aksi administratif dicatat ke tabel `activity_logs` dengan kolom antara lain `user_id`, `action_type`, `entity_type`, `entity_id`, `ip_address`, dan `created_at` (sumber: `apps/backend/src/database/schema.ts`).
