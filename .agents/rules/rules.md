---
trigger: manual
---

# RULES
# Core Tech Stack & Environment
- Struktur: Proyek ini menggunakan arsitektur Monorepo.
  - `apps/mobile`: React Native + TypeScript (APK Android).
  - `apps/pwa`: React + Vite + TypeScript (PWA untuk petugas iPhone).
  - `apps/web`: Next.js & Tailwind CSS.
  - `apps/backend`: Node.js (Fastify) + Drizzle ORM + PostgreSQL.
  - `apps/whatsapp-gateway`: Node.js (Fastify) + Baileys self-hosted (npm sendiri).
- Gaya Respons: Ringkas, langsung ke intinya, dan selalu verifikasi dampak lintas-modul sebelum menyarankan modifikasi kode.
# Database & Immutable Constraints
- Database: PostgreSQL.
- ATURAN MUTLAK: Tabel `collections` bersifat STRICTLY IMMUTABLE.
- Larangan Keras: Jangan pernah menulis kueri, migrasi, atau logika Drizzle ORM yang menggunakan `DELETE` atau `UPDATE` pada tabel `collections`.
- Koreksi Data: Semua koreksi pengumpulan infaq HANYA boleh menggunakan mekanisme re-submit, yaitu melakukan `INSERT` data baru dengan menambahkan nilai `submit_sequence` dan mengisi `alasan_resubmit`.
- Audit Trail: Setiap aksi oleh admin harus mencatat `user_id`, `action_type`, `entity_type`, `entity_id`, dan `ip_address` ke dalam tabel `activity_logs`.
# Mobile Architecture: Offline-First
- Platform: APK Android (`apps/mobile`) dan PWA untuk iPhone (`apps/pwa`). Aturan Android-only dicabut; iOS native tidak dikembangkan.
- Pendekatan Lapangan: Pencatatan dan antrean submit petugas dirancang Offline-First untuk area blindspot. Resolusi/validasi QR ke server tetap membutuhkan koneksi; saat offline hanya kaleng yang sudah ter-cache di perangkat yang bisa dibuka.
- Storage & Queue: Access token dan refresh token sesi aktif serta antrean lokal disimpan di `react-native-mmkv` terenkripsi; kunci enkripsi MMKV dan salinan refresh token (biometrik/pemulihan sesi) disimpan di Android Keystore / iOS Keychain. PWA memakai IndexedDB untuk antrean lokal.
- Network Handling: Gunakan NetInfo. Saat koneksi hilang, simpan submit ke MMKV. Saat koneksi kembali, jalankan auto-sync ke backend di latar belakang tanpa intervensi petugas.
# API Security & Integrations
- Otorisasi: Semua endpoint (kecuali login) WAJIB dilindungi oleh validasi JWT dan Role-Based Access Control (RBAC) yang ketat.
- Background Jobs: Gunakan BullMQ + Redis untuk antrean tugas asinkron.
- Integrasi Eksternal: Pengiriman WhatsApp hanya memakai gateway Baileys self-hosted (satu-satunya jalur; Fonnte dan Meta Graph sudah dihapus dari kode di Batch 13, keputusan 29 Des 2026); notifikasi masuk antrean BullMQ worker dengan hingga 10 attempt dan exponential backoff 3 detik.
- Error Handling: Gunakan Global Error Handler yang mengembalikan format JSON konsisten.
