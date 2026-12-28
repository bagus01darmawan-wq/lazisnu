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
- Pendekatan Lapangan: Aplikasi petugas dirancang Offline-First untuk area blindspot.
- Storage & Queue: Wajib menggunakan `react-native-mmkv` untuk penyimpanan token JWT terenkripsi dan antrean lokal (offline queue); PWA memakai IndexedDB untuk antrean lokal.
- Network Handling: Gunakan NetInfo. Saat koneksi hilang, simpan submit ke MMKV. Saat koneksi kembali, jalankan auto-sync ke backend di latar belakang tanpa intervensi petugas.
# API Security & Integrations
- Otorisasi: Semua endpoint (kecuali login) WAJIB dilindungi oleh validasi JWT dan Role-Based Access Control (RBAC) yang ketat.
- Background Jobs: Gunakan BullMQ + Redis untuk antrean tugas asinkron.
- Integrasi Eksternal: Pengiriman WhatsApp memakai gateway Baileys self-hosted; notifikasi masuk antrean BullMQ worker dengan hingga 10 attempt dan exponential backoff 3 detik.
- Error Handling: Gunakan Global Error Handler yang mengembalikan format JSON konsisten.
