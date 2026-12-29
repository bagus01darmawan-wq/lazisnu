# Laporan Pekerjaan Batch 13 (Opsi B): D-29 dan D-32 (PR #277)

- **Tanggal:** 29 Desember 2026
- **Status:** Wadah PR dibuka lebih dulu sebelum perubahan kode dimulai (menunggu pekerjaan di branch ini).
- **Basis branch:** `origin/staging` (`d1c60c6`).
- **Ruang lingkup yang disetujui pemilik (Opsi B):**
  - **D-29:** menutup endpoint `POST /v1/scheduler/generate-tasks` yang menulis tugas tanpa persetujuan staf, tanpa mengganggu dua jalur resmi (`prepare-draft` tanggal 10 & 20 dengan persetujuan staf di `/v1/admin/period-drafts`, dan penugasan manual Admin Ranting).
  - **D-32:** menghapus kode provider WhatsApp Fonnte dan Meta Graph sampai ke akar di backend, beserta variabel environment lama, sehingga WhatsApp (notifikasi pemilik kaleng maupun OTP) hanya memakai gateway Baileys (`apps/whatsapp-gateway`).
- **Batas:** tidak ada migrasi database; tidak menyentuh dokumen UI 07/11/12 yang PAUSE; tidak mengubah pengaturan environment yang sedang terpasang di server berjalan; tidak merge tanpa perintah eksplisit pemilik.

Hasil implementasi, daftar berkas, bukti tes lokal, dan status CI akan dicatat lengkap di berkas ini serta di deskripsi PR #277.
