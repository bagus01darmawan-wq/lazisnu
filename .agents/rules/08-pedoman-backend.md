---
trigger: manual
---

# Rule: Pedoman Backend API
# Scope: Backend agent — semua task yang menyentuh apps/backend/

---

## Stack & Versi

```
Runtime   : Node.js >=22 sesuai engines root dan apps/backend/package.json
CI/Docker : Node.js 24 (workflow GitHub Actions dan Dockerfile)
Framework : Fastify 5.x + TypeScript
ORM       : Drizzle ORM
Database  : PostgreSQL 16 recommended / PostgreSQL 14+ compatible jika environment masih lama
Cache     : Redis 7 via ioredis
Queue     : BullMQ
Validator : Zod
```

Catatan:
- Ikuti `package.json` root dan `apps/backend/package.json` sebagai sumber kebenaran dependency aktual.
- Syarat minimum Node.js >=22; CI dan Docker memakai Node.js 24. Jangan
  menulis aturan atau konfigurasi baru yang mengasumsikan Node.js 20.

---

## Struktur Plugin Fastify

```typescript
// apps/backend/src/app.ts
// Urutan plugin registration penting jika project memakai plugin terpisah:

app.register(fastifyCors, corsOptions)
app.register(fastifyRateLimit, rateOptions)
app.register(fastifyJwt, jwtOptions)
app.register(dbPlugin)
app.register(redisPlugin)
app.register(auditLoggerPlugin)

// Routes register setelah plugin dasar siap.
```

Jika implementasi aktual belum memakai semua plugin di atas, jangan menambahkan semuanya sekaligus tanpa alasan. Tambahkan hanya yang relevan dengan task.

---

## Middleware yang Harus Dipasang

Contoh implementasi tidak disalin ke dokumen ini agar tidak basi. Sumber kebenaran:
`apps/backend/src/middleware/auth.ts`, `apps/backend/src/utils/scope.ts`, dan `apps/backend/src/utils/role-scope.ts`.

### JWT Auth Middleware
- Pakai helper `authenticate` dari `apps/backend/src/middleware/auth.ts` sebagai `preHandler`.
- Selain `jwtVerify()`, `authenticate` memeriksa user masih ada dan `users.isActive` di database, lalu mengisi `request.currentUser` (bukan `request.user`). Penolakan dikirim lewat format `{ success: false, error: { code, message } }` (`sendError` di `utils/response.ts`).

### Role Guard
- Pakai `authorize(...allowedRoles)` dari `apps/backend/src/middleware/auth.ts` dan/atau guard scope/ownership yang sudah ada (`utils/role-scope.ts`, `utils/scope.ts`, `middleware/ownership.ts`). Jangan membuat guard baru yang membaca `req.user.role`.

### Audit Logger
```typescript
// Gunakan hook/middleware setelah request berhasil untuk mencatat aksi penting.
// Jangan mencatat password, token, secret, atau data sensitif mentah.
```

---

## Drizzle ORM — Konvensi

Gunakan nama aktual implementasi database/API berbahasa Inggris untuk kode dan schema:

```typescript
// Contoh gaya penamaan yang disarankan:
collections
cans
assignments
resultOutcome
submitSequence
```

Contoh nama di atas hanya ilustrasi gaya; nama kolom/field aktual mengikuti
`apps/backend/src/database/schema.ts` dan skema route terkait — jangan
menyalin daftar field ke aturan ini.

Label UI boleh tetap bahasa Indonesia seperti “Kaleng”, “Koleksi”, dan “Penugasan”. Jangan membuat field baru hanya karena perbedaan istilah bahasa.

Query harus:
- menerapkan role filter sebelum mengambil data;
- menghindari query tak terbatas untuk list besar;
- memakai pagination untuk endpoint laporan/list;
- menjaga constraint immutable untuk `collections`.

---

## BullMQ — WhatsApp Queue

Satu-satunya jalur WhatsApp adalah gateway Baileys self-hosted
(`apps/whatsapp-gateway`), dihubungi backend/worker lewat
`WA_GATEWAY_QUEUE_URL` + `WA_GATEWAY_QUEUE_TOKEN` (lihat
`09-environment-variables.md`). Keputusan pemilik 29 Des 2026 (D-32): provider
Fonnte dan Meta Graph dihapus sampai ke akar pada batch kode tersendiri;
sampai batch itu mendarat, jangan menambah fitur atau konfigurasi baru di
jalur provider lama.

Prinsip utama (syarat lengkap di `04-business-rules.md` BR-03 dan penegaknya di
`apps/backend/src/routes/mobile/collections.ts` serta `services/mobileSyncService.ts`):
1. Insert collection berhasil (commit transaksi).
2. Job didorong ke queue `'whatsapp-notifications'` **hanya bila `nominal > 0` (BERISI) dan nomor WA penerima tersedia** — hasil KOSONG/nominal 0 tidak mengantre WA ke pemilik; pada resubmit juga tidak dikirim ulang untuk replay idempoten.
3. Response API tidak menunggu WA selesai.
4. Worker (`apps/backend/src/workers/whatsapp.worker.ts`) meneruskan job ke antrean gateway Baileys ranting dan mencatat status. Di production/staging tanpa konfigurasi gateway, worker gagal dengan error jelas dan tidak jatuh ke provider langsung.

Aturan:
- retry otomatis wajib ada;
- error WA tidak boleh menggagalkan transaksi collection yang sudah valid;
- log status WA harus bisa ditelusuri dari collection terkait;
- jangan log token WA atau nomor HP secara mentah di log level INFO/DEBUG.

---

## Scheduler & Penugasan (D-29)

Dua jalur penugasan resmi sama-sama hidup (D-29, menimpa aturan lama "penugasan 100% manual"):
1. **Draft robot + persetujuan staf**: robot menyiapkan draf lewat `POST /v1/scheduler/prepare-draft` (dilindungi header `x-internal-api-key`, idempoten, dirancang dipanggil cron host tanggal 10 dan 20 pukul 00:00 WIB — lihat komentar jadwal di `apps/backend/src/routes/scheduler.ts` dan `services/periodDrafts.ts`), lalu staf memeriksa/mengedit/menyetujui lewat `/v1/admin/period-drafts`.
2. **Penugasan manual Admin Ranting** lewat dashboard web.

Larangan:
- `POST /v1/scheduler/generate-tasks` masih ada di kode hari ini tetapi **dilarang dipakai untuk fitur baru** karena menulis tugas tanpa persetujuan staf; endpoint ini dijadwalkan ditutup pada batch kode tersendiri (D-29).
- Jangan menganggap `generate-tasks` atau penjadwalan tanggal 1 sebagai jalur resmi.

Scheduler hanya boleh membuat perubahan yang idempotent atau aman dijalankan ulang. Sebelum membuat job terjadwal:
- jelaskan kapan job berjalan dan timezone-nya (WIB untuk draf penugasan);
- jelaskan apa yang terjadi jika job gagal di tengah jalan;
- jelaskan cara retry/manual recovery.

---

## Generate QR PDF

Untuk fitur QR PDF:
- generate QR dari token/kode yang sudah valid;
- layout PDF harus jelas untuk dicetak;
- upload file ke storage jika fitur storage aktif;
- return URL atau response sesuai API contract aktual;
- jangan menyimpan secret QR di frontend.

---

## Environment & Security

```
Rate limiting login wajib lebih ketat dari endpoint umum.
JWT_ACCESS_SECRET dan JWT_REFRESH_SECRET harus berbeda.
```

Jangan pernah log:
- password atau password hash;
- JWT token;
- JWT secret;
- private key;
- token gateway WhatsApp (`WA_GATEWAY_*`);
- nomor HP pengguna di log level INFO/DEBUG.

---

## Mode Kerja Agent-Driven (D-16)

Mode kerja baku agent-driven: kerjakan task backend langsung tanpa wajib Learning Checkpoint.
Bila pengguna meminta penjelasan, jelaskan route yang menerima request, service yang menjalankan
business logic, tabel yang terdampak, validasi boundary, dan cara test/build backend.

---

*Lazisnu Infaq Collection System — rules/08-pedoman-backend.md*
