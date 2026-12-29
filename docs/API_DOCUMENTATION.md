# Dokumentasi API - Lazisnu Collector App

## 1. Informasi Umum

| Item | Detail |
|------|--------|
| **Base URL** | `https://api.lazisnu.id/v1` |
| **Content-Type** | `application/json` |
| **Authentication** | JWT Bearer Token |
| **Version** | 1.0.0 |

---

## 2. Autentikasi

### 2.1 Login

**Endpoint:** `POST /auth/login`

**Request:**
```json
{
  "phone": "081234567890",
  "password": "string"
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIs...",
    "refresh_token": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "uuid",
      "email": "admin@lazisnu.id",
      "full_name": "Nama Lengkap",
      "role": "ADMIN_RANTING",
      "branch_id": "uuid",
      "district_id": "uuid"
    }
  }
}
```

### 2.2 Request OTP

**Endpoint:** `POST /auth/request-otp`

**Request:**
```json
{
  "phone": "081234567890"
}
```

**Response (200):**
```json
{
  "success": true,
  "message": "OTP dikirim ke WhatsApp",
  "expires_in": 300
}
```

### 2.3 Verifikasi OTP

**Endpoint:** `POST /auth/verify-otp`

**Request:**
```json
{
  "phone": "081234567890",
  "otp": "123456"
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "uuid",
      "full_name": "Nama Petugas",
      "role": "PETUGAS"
    }
  }
}
```

### 2.4 Refresh Token

**Endpoint:** `POST /auth/refresh`

**Request:**
```json
{
  "refresh_token": "eyJhbGciOiJIUzI1NiIs..."
}
```

---

## 3. Mobile API (Petugas)

### 3.1 Dashboard

**Endpoint:** `GET /mobile/dashboard`

**Headers:** `Authorization: Bearer {token}`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "today_stats": {
      "collected": 15,
      "total_amount": 1250000,
      "remaining": 25
    },
    "week_stats": {
      "collected": 45,
      "total_amount": 3750000
    },
    "pending_tasks": [
      {
        "id": "uuid",
        "qr_code": "LZNU-KC01-00001",
        "owner_name": "Bapak Ahmad",
        "address": "Jl. Contoh No. 1",
        "dukuh_name": "BOJONGIRENG",
        "rt": "001",
        "rw": "002",
        "latitude": -6.200000,
        "longitude": 106.820000,
        "assigned_at": "2026-04-01T00:00:00Z"
      }
    ],
    "recent_collections": [
      {
        "id": "uuid",
        "qr_code": "LZNU-KC01-00002",
        "owner_name": "Ibu Siti",
        "amount": 50000,
        "collected_at": "2026-04-09T10:30:00Z"
      }
    ]
  }
}
```

### 3.2 Lihat Tugas

**Endpoint:** `GET /mobile/tasks`

**Query Parameters:**
| Parameter | Type | Default | Deskripsi |
|-----------|------|---------|-----------|
| status | string | ALL | ACTIVE, COMPLETED, POSTPONED |
| page | integer | 1 | Halaman |
| limit | integer | 20 | Item per halaman |

**Response (200):**
```json
{
  "success": true,
  "data": {
    "tasks": [
      {
        "id": "uuid",
        "qr_code": "LZNU-KC01-00001",
        "owner_name": "Bapak Ahmad",
        "owner_address": "Jl. Contoh No. 1",
        "dukuh_name": "BOJONGIRENG",
        "rt": "001",
        "rw": "002",
        "owner_whatsapp": "081234567890",
        "latitude": -6.200000,
        "longitude": 106.820000,
        "status": "ACTIVE",
        "assigned_at": "2026-04-01T00:00:00Z",
        "period": "2026-04"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 45,
      "total_pages": 3
    }
  }
}
```

### 3.3 Scan QR Code

**Endpoint:** `GET /mobile/scan/{qr_code}`

`qr_code` harus dikirim persis seperti tersimpan di database. Backend tidak
melakukan trim atau perubahan kapitalisasi. Endpoint dilindungi JWT dan hanya
mengembalikan detail ketika assignment aktif dimiliki petugas pada periode berjalan.

> C1-T2 (20 Sep 2026): lookup toleran lintas periode. Scan assignment periode
> bulan lalu **tetap lolos** selama `now <= tolerance_end` (tgl 9 bln berikut
> 23:59 WIB) dengan flag `tolerance: true` (badge "Toleransi" di HP).
> Patokan periode = `assignments.(periodYear, periodMonth)`, bukan waktu scan.

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": "assignment-uuid",
    "can_id": "can-uuid",
    "qr_code": "LZNU-KC01-00001",
    "owner_name": "Bapak Ahmad",
    "owner_whatsapp": "081234567890",
    "owner_address": "Jl. Contoh No. 1",
    "dukuh_name": "BOJONGIRENG",
    "rt": "001",
    "rw": "002",
    "latitude": -6.200000,
    "longitude": 106.820000,
    "last_collection": {
      "amount": 75000,
      "date": "2026-03-15"
    },
    "status": "ACTIVE",
    "period": "2026-09",
    "tolerance": false
  }
}
```

`period` = periode assignment (`YYYY-MM`); `tolerance: true` berarti jemputan
tercatat pada periode bulan lalu (masih dalam jendela toleransi s/d tgl 9).

**Response (403 - bukan assignment petugas):**
```json
{
  "success": false,
  "error": {
    "code": "QR_NOT_ASSIGNED",
    "message": "Kaleng ini bukan tugas Anda pada periode berjalan"
  }
}
```

**Response (409 - tugas periode lain, C1-T2):**
```json
{
  "success": false,
  "error": {
    "code": "QR_WRONG_PERIOD",
    "message": "Kaleng ini tugas Anda pada periode 2026-07 — di luar periode berjalan.",
    "details": { "period": "2026-07" }
  }
}
```

**Response (409 - periode sudah dikunci, C1-T2):**
```json
{
  "success": false,
  "error": {
    "code": "QR_PERIOD_CLOSED",
    "message": "Periode 2026-09 sudah dikunci, pakai tugas 2026-10.",
    "details": { "period": "2026-09", "next_period": "2026-10" }
  }
}
```

**Response (409 - sudah dijemput periode ini, C1-T2):**
```json
{
  "success": false,
  "error": {
    "code": "QR_ALREADY_SUBMITTED",
    "message": "Kaleng ini sudah dijemput pada periode 2026-09.",
    "details": { "period": "2026-09" }
  }
}
```

Kasus "benar-benar bukan tugas" (`QR_NOT_ASSIGNED`) tetap tanpa data pemilik
(`owner_*`) — jaminan privasi. Kode baru juga dipakai jalur submit/sync:
submit ke periode terkunci ditolak `QR_PERIOD_CLOSED` (non-retry, terlihat di
antrean gagal permanen); `collected_at` di luar jendela periode ditolak
`VALIDATION_ERROR`.

**Response (404):**
```json
{
  "success": false,
  "error": {
    "code": "CAN_NOT_FOUND",
    "message": "Kaleng tidak ditemukan"
  }
}
```

### 3.4 Submit Penjemputan

**Endpoint:** `POST /mobile/collections`

**Headers:** `Authorization: Bearer {token}`

**Request:**
```json
{
  "assignment_id": "uuid",
  "can_id": "uuid",
  "amount": 75000,
  "condition": "AKTIF",
  "payment_method": "CASH",
  "transfer_receipt_url": null,
  "collected_at": "2026-04-09T10:30:00Z",
  "latitude": -6.200000,
  "longitude": 106.820000,
  "device_info": {
    "model": "Samsung Galaxy A54",
    "os_version": "Android 14",
    "app_version": "1.0.0"
  },
  "offline_id": "local-uuid-123"
}
```

**Response (201):**
```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "sync_status": "COMPLETED",
    "whatsapp_status": "SENT",
    "message": "Penjemputan berhasil disimpan"
  }
}
```

**Response (201 - Offline Response):**
```json
{
  "success": true,
  "data": {
    "offline_id": "local-uuid-123",
    "sync_status": "PENDING",
    "message": "Data disimpan offline, akan sync saat ada sinyal"
  }
}
```

### 3.5 Batch Submit (Offline Sync)

**Endpoint:** `POST /mobile/collections/batch`

**Request (Note: payment_method and transfer_receipt_url are rejected/excluded from batch sync):**
```json
{
  "collections": [
    {
      "offline_id": "local-uuid-001",
      "assignment_id": "uuid",
      "can_id": "uuid",
      "amount": 50000,
      "condition": "AKTIF",
      "collected_at": "2026-04-09T10:30:00Z",
      "latitude": -6.200000,
      "longitude": 106.820000
    },
    {
      "offline_id": "local-uuid-002",
      "assignment_id": "uuid",
      "can_id": "uuid",
      "amount": 75000,
      "condition": "HILANG",
      "collected_at": "2026-04-09T10:45:00Z",
      "latitude": -6.201000,
      "longitude": 106.821000
    }
  ]
}
```

**Kontrak kondisi dan nominal:** `condition` wajib pada setiap ordinary submit
dan tetap hanya menerima `AKTIF`, `RUSAK`, atau `HILANG`. Nominal negatif
ditolak; nominal `0` valid dan tetap disimpan. `NON_AKTIF` bukan kondisi
ordinary: officer memprosesnya melalui kunjungan dengan outcome
`ISI`/`KOSONG`/`TIDAK_DIKUNJUNJI`, sedangkan `DIKEMBALIKAN` hanya melalui
jalur pengembalian dan persetujuan admin. Pada batch, `visit_outcome: "ISI"`
adalah penanda satu-satunya untuk kaleng nonaktif dan tetap memerlukan
`condition` fisik eksplisit.

**Response (200):**
```json
{
  "success": true,
  "data": {
    "total": 2,
    "succeeded": 2,
    "failed": 0,
    "results": [
      {
        "offline_id": "local-uuid-001",
        "server_id": "uuid-001",
        "status": "COMPLETED"
      },
      {
        "offline_id": "local-uuid-002",
        "server_id": "uuid-002",
        "status": "COMPLETED"
      }
    ]
  }
}
```

### 3.6 Sync Status

**Endpoint:** `GET /mobile/sync/status`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "pending_count": 5,
    "last_sync_at": "2026-04-09T10:30:00Z",
    "oldest_pending": "2026-04-08T08:00:00Z"
  }
}
```

### 3.7 Get Profile

**Endpoint:** `GET /mobile/profile`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "employee_code": "PET001",
    "full_name": "Nama Petugas",
    "phone": "081234567890",
    "photo_url": "https://r2.lazisnu.id/photos/abc123.jpg",
    "branch": {
      "id": "uuid",
      "name": "Ranting Contoh"
    },
    "district": {
      "id": "uuid",
      "name": "Kecamatan Contoh"
    },
    "assigned_zone": "Zona Utara",
    "stats": {
      "total_collections": 450,
      "total_amount": 37500000
    }
  }
}
```

### 3.8 Setoran PPK — Lihat, Co-sign 2 HP, Berita Acara, PDF (C1-T4/T5)

Angka (total, bisyaroh 10% ceil ribuan, bersih) dihitung server dari
collections periode itu — tanpa ketik nominal. Baris DRAFT dihitung ulang
tiap dibuka; baris FINAL beku. Setelah FINAL, submit/resubmit/skip periode
itu ditolak (`QR_ALREADY_SUBMITTED`).

Upacara co-sign (C1-T5, §14.6): PPK menandatangani di HP-nya, bendahara di
HP-nya — `signer_id` selalu pemilik sesi login, tidak pernah dari body
(kunci `*_signer_id` di body otomatis 400). Alur: `sign` (DRAFT →
PPK_SIGNED) → `countersign` (→ FINAL bila tak ada ACTIVE tersisa, atau tetap
PPK_SIGNED + `needs_force: true`) → `force-finalize` (Admin Ranting, butuh
PPK_SIGNED + kedua TTD + alasan; menimpa gerbang ACTIVE saja).

**Endpoint:** `GET /mobile/submissions?year=&month=` (PETUGAS, miliknya)

**Endpoint:** `POST /mobile/submissions/{id}/sign` (PETUGAS pemilik)

**Request:**
```json
{ "signature_png": "<base64 PNG ≤ 50KB>", "consent": true, "expected_version": 1 }
```

**Endpoint:** `POST /mobile/submissions/{id}/countersign` (STAF_KEUANGAN
seranting) — body sama. Balasan `FINAL` atau `{ status: "PPK_SIGNED",
needs_force: true, active_left: N }`.

**Endpoint:** `POST /mobile/submissions/{id}/force-finalize`
(ADMIN_RANTING pemilik) — body `{ "force_reason": "...", "expected_version": 1 }`.

**Endpoint:** `GET /mobile/submissions/{id}/berita-acara` (pemilik,
keuangan/ranting seranting, kecamatan sedistrik) — teks readable dari
snapshot; sebelum FINAL berlabel `DRAFT — belum sah`.

**Endpoint:** `GET /mobile/submissions/{id}/pdf` (peran sama; FINAL saja) —
lazy-generate → `{ download_url (signed, pendek), expires_in_seconds,
pdf_hash, reused }`. Idempoten: versi sama + berkas sudah ada → `reused: true`
(hash sama). `sign`/`countersign` dengan versi basi atau tanda ulang →
`409 CONFLICT`.

---

### 3.9 Koreksi nomor HP / WhatsApp pemilik dari riwayat

- `GET /v1/mobile/collections/:id/owner-whatsapp` membaca nomor saat ini.
- `POST /v1/mobile/collections/:id/owner-whatsapp` menerima `{"owner_whatsapp":"08…","expected_owner_whatsapp":"628…"}`. `expected_owner_whatsapp` wajib berisi nilai persis dari GET (termasuk string kosong bila belum ada nomor).
- Kedua rute hanya untuk petugas aktif pemilik penjemputan `COMPLETED` versi terbaru pada lingkup rantingnya, dalam 24 jam sejak `collected_at`. Respons `data` berisi `{ "owner_whatsapp": "628…" }`; nomor baru dinormalisasi oleh server. Header `Cache-Control: no-store`; jangan simpan ke antrean/cache offline.
- `400 VALIDATION_ERROR` untuk input tidak valid, `400 CORRECTION_WINDOW_EXPIRED` di luar jendela, `403 FORBIDDEN` untuk peran yang tidak memenuhi syarat, `404 COLLECTION_NOT_FOUND` untuk riwayat yang tidak dapat dikoreksi di scope pemanggil, `409 CONFLICT` bila nomor telah berubah. Muat ulang setelah konflik. Jika nilai sudah sama dengan permintaan, replay berhasil tanpa menulis ulang. Aksi memperbarui profil kaleng, bukan transaksi, nominal, atau nomor penerima yang sudah dibekukan untuk riwayat notifikasi.

### 3.10 Aksi dan rekonsiliasi tugas PWA

- `GET /v1/mobile/tasks?status=UNCOLLECTED` memberi daftar resmi milik petugas, termasuk `updated_at` dan `skip_operation_id`; `GET /v1/mobile/visits?exclude_collected=true` memberi riwayat kunjungan tanpa penjemputan. Gunakan identitas operasi/offline untuk menyatukan respons dengan catatan perangkat.
- Untuk kunjungan offline, PWA menyertakan `assignment_updated_at` dari tugas saat mencatat: `POST /v1/mobile/cans/:canId/visits` dan `POST /v1/mobile/collections` untuk hasil kunjungan `ISI`. Operasi baru dengan revisi yang sudah berubah mendapat `409 VISIT_ASSIGNMENT_CHANGED`; operasi identik yang sudah dicatat mengembalikan ACK lama. Antrean PWA lama tanpa revisi boleh memakai `replay_only: true` untuk meminta ACK yang sudah tercatat; jika belum ada, server mengembalikan `409 VISIT_REVISION_REQUIRED` tanpa menulis data. Guard persisten dari migrasi `0037_assignment_reopen_revision_guard` juga menolak operasi offline baru tanpa revisi pada tugas yang pernah di-reopen, walaupun bundle lama tidak mengirim flag `replay_only`; ACK yang sudah tercatat tetap idempoten. Operasi APK lama tanpa revisi tetap mengikuti kontrak lama kecuali mutasi offline baru pada tugas yang pernah di-reopen. Pembacaan/replay ini tetap memerlukan identitas operasi dan data aslinya.
- `GET /v1/mobile/assignments/:id/field-state` mengembalikan `id`, `status`, `updated_at` dan `skip_operation_id` hanya kepada pemilik tugas, dengan `Cache-Control: no-store`. Gunakan untuk rekonsiliasi ACK hilang tanpa mengulangi mutasi.
- `POST /v1/mobile/assignments/:id/reopen` hanya mengubah `UNCOLLECTED` menjadi `ACTIVE` pada periode aksi petugas dan jika setoran belum `FINAL`. Klien PWA menyertakan `assignment_updated_at` dari daftar resmi; jika berubah, `409 ASSIGNMENT_CHANGED`. Body kosong tetap didukung untuk klien lama.
- `POST /v1/mobile/periods/complete?year=YYYY&month=MM` menargetkan periode aksi; tanpa keduanya backend memilihnya. Input cacat menghasilkan `400 VALIDATION_ERROR`, periode lain `409 PERIOD_CLOSED`, dan konflik setoran FINAL `409 QR_ALREADY_SUBMITTED`. Penutupan mencakup tugas `ACTIVE` periode aksi dan sebelumnya milik petugas, tidak menandatangani BA. Respons mencakup `period`, `skipped_count`, `expired_closed_count`, `message`, `display_period`.
- `GET /v1/mobile/assignments/:id/can-details` memerlukan tugas aktif, petugas aktif pemilik dan wilayah yang sah; respons `no-store` berisi identitas tugas/kaleng, kontak, alamat, RT/RW, serta penjemputan terakhir versi efektif. `GET /v1/mobile/assignments/:id/proposal-status` memberikan status usulan pada tugas milik petugas di wilayahnya. Cocokkan identitas respons sebelum menampilkan; jangan cache data sensitif.

## 4. Web API (Admin & Bendahara)

### 4.1 Dashboard Admin Ranting

**Endpoint:** `GET /admin/branch/dashboard`

**Headers:** `Authorization: Bearer {token}` (role: ADMIN_RANTING)

**Response (200):**
```json
{
  "success": true,
  "data": {
    "summary": {
      "total_cans": 150,
      "active_cans": 145,
      "total_officers": 10,
      "active_officers": 8,
      "month_collection": 45000000,
      "month_count": 320
    },
    "recent_collections": [],
    "pending_tasks": 25,
    "by_officer": [
      {
        "officer_id": "uuid",
        "officer_name": "Petugas 1",
        "collected": 45,
        "amount": 3750000
      }
    ]
  }
}
```

### 4.2 CRUD Kaleng

**GET** `GET /admin/cans`
- Query: `page`, `limit`, `search`, `status`
- Response: list kaleng dengan pagination

**POST** `POST /admin/cans`
```json
{
  "owner_name": "Bapak Ahmad",
  "owner_address": "Jl. Contoh No. 1",
  "owner_whatsapp": "081234567890",
  "latitude": -6.200000,
  "longitude": 106.820000,
  "location_notes": "Dekat Masjid"
}
```

**GET** `GET /admin/cans/{id}`
- Response: detail kaleng

**PUT** `PUT /admin/cans/{id}`
```json
{
  "owner_name": "Bapak Ahmad (Updated)",
  "owner_whatsapp": "081234567891"
}
```

**DELETE** `DELETE /admin/cans/{id}`
- Response: 204 No Content

### 4.3 Generate QR Code

**Endpoint:** `POST /admin/cans/{id}/generate-qr`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "qr_code": "LZNU-KC01-00001",
    "qr_image_url": "https://r2.lazisnu.id/qr/lznu-kc01-00001.png",
    "print_url": "https://r2.lazisnu.id/qr/lznu-kc01-00001.pdf"
  }
}
```

**Batch Generate:** `POST /admin/cans/batch-generate-qr`
```json
{
  "can_ids": ["uuid1", "uuid2", "uuid3"]
}
```

### 4.4 CRUD Petugas

**GET** `GET /admin/officers`
- Query: `page`, `limit`, `branch_id`, `search`

**POST** `POST /admin/officers`
```json
{
  "full_name": "Nama Petugas",
  "phone": "081234567890",
  "assigned_zone": "Zona Utara",
  "photo_url": "https://..."
}
```

**GET** `GET /admin/officers/{id}`
- Response: detail petugas + statistik

**PUT** `PUT /admin/officers/{id}`

**DELETE** `DELETE /admin/officers/{id}`

### 4.5 Assignment

**GET** `GET /admin/assignments`
- Query: `year`, `month`, `officer_id`, `branch_id`

**POST** `POST /admin/assignments`
```json
{
  "can_id": "uuid",
  "officer_id": "uuid",
  "backup_officer_id": "uuid",
  "period_year": 2026,
  "period_month": 4
}
```

**PUT** `PUT /admin/assignments/{id}`
```json
{
  "officer_id": "uuid- baru",
  "status": "REASSIGNED",
  "notes": "Petugas asli berhalangan"
}
```

### 4.6 Laporan

**Endpoint:** `GET /reports/collections`

**Query Parameters:**
| Parameter | Type | Required | Deskripsi |
|-----------|------|----------|-----------|
| start_date | date | Yes | Tanggal mulai |
| end_date | date | Yes | Tanggal akhir |
| officer_id | uuid | No | Filter petugas |
| branch_id | uuid | No | Filter ranting |
| district_id | uuid | No | Filter kecamatan |

**Response (200):**
```json
{
  "success": true,
  "data": {
    "summary": {
      "total_amount": 125000000,
      "total_count": 850,
      "cash_amount": 100000000,
      "cash_count": 700,
      "transfer_amount": 25000000,
      "transfer_count": 150
    },
    "by_officer": [
      {
        "officer_id": "uuid",
        "officer_name": "Petugas 1",
        "count": 85,
        "amount": 12500000
      }
    ],
    "by_branch": [
      {
        "branch_id": "uuid",
        "branch_name": "Ranting 1",
        "count": 250,
        "amount": 37500000
      }
    ],
    "details": []
  }
}
```

### 4.7 Export CSV

**Endpoint:** `GET /reports/collections/export`

**Query:** Same as above + `format=csv`

**Response:** File CSV download

### 4.8 Dashboard Admin Kecamatan

**Endpoint:** `GET /admin/district/dashboard`

**Headers:** `Authorization: Bearer {token}` (role: ADMIN_KECAMATAN)

**Response (200):**
```json
{
  "success": true,
  "data": {
    "summary": {
      "total_branches": 5,
      "total_cans": 750,
      "total_officers": 50,
      "active_officers": 45,
      "month_collection": 225000000,
      "month_count": 1600
    },
    "by_branch": [
      {
        "branch_id": "uuid",
        "branch_name": "Ranting 1",
        "cans": 150,
        "officers": 10,
        "collection": 45000000,
        "count": 320
      }
    ],
    "top_officers": [],
    "pending_sync": 3
  }
}
```

### 4.9 Dashboard Bendahara

**Endpoint:** `GET /laporan/dashboard`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "current_month": {
      "total": 45000000,
      "count": 320,
      "cash": 35000000,
      "transfer": 10000000
    },
    "by_district": [
      {
        "district_name": "Kecamatan 1",
        "total": 15000000,
        "count": 100
      }
    ],
    "by_officer": [],
    "by_payment_method": {
      "cash": 35000000,
      "transfer": 10000000
    },
    "recent_transactions": []
  }
}
```

### 4.10 Detail Transaksi

**Endpoint:** `GET /laporan/collections/{id}`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "can": {
      "qr_code": "LZNU-KC01-00001",
      "owner_name": "Bapak Ahmad",
      "owner_address": "Jl. Contoh"
    },
    "officer": {
      "name": "Petugas 1",
      "phone": "081234567890"
    },
    "amount": 75000,
    "payment_method": "CASH",
    "collected_at": "2026-04-09T10:30:00Z",
    "sync_status": "COMPLETED",
    "notification_status": "SENT"
  }
}
```

### 4.11 Draft Penugasan — Generate Approve (C1-T3)

Robot menyiapkan draft siap-jalan per ranting/program tepat tgl 10 & 20
(via Scheduler §5.3); Staf Bid. Pengumpulan melihat–mengedit–menyetujui,
diam 24 jam → eskalasi ke Staf Keuangan (Bendahara/Sekretaris). Semua route
di bawah otorisasi `STAF_PENGUMPULAN` + `STAF_KEUANGAN` (scope rantingnya /
program MWC distriknya). Setujui = tugas aktif dalam 1 transaksi; kedua kali
ditolak ("tombol mati sekali").

**Endpoint:** `GET /admin/period-drafts?year=&month=`

**Response (200):** daftar `{ id, period, branch_id, branch_name, branch_kind, status, prepared_at, item_count, event_kind, period_status }` — `event_kind`: `PENDING` (menunggu Staf) / `ESCALATED` (lewat 24 jam, giliran Keuangan) / `APPROVED`.

**Endpoint:** `GET /admin/period-drafts/{id}` — rincian + item `{ id, can_id, qr_code, owner_name, officer_id, officer_name }`.

**Endpoint:** `POST /admin/period-drafts/{id}/approve`

**Response (200):**
```json
{
  "success": true,
  "data": {
    "draft_id": "uuid",
    "period": "2026-10",
    "item_count": 120,
    "created_assignments": 118,
    "approved_by_role": "STAF_PENGUMPULAN",
    "escalated": false
  }
}
```

**Endpoint:** `PATCH /admin/period-drafts/items/{itemId}` body `{ "officer_id": "uuid" }` (hanya Staf Pengumpulan, draft DRAFT, petugas satu ranting/program) • `DELETE /admin/period-drafts/items/{itemId}` (keluarkan kaleng dari draft).

### 4.12 Setoran Ranting — Co-sign, Berita Acara, PDF (C1-T4/T5/T6)

Agregat PPK FINAL + ekspektasi share 30% × sisa + selisih. Kunci aktif hanya
bila semua PPK sudah FINAL (disebut namanya bila belum). Selisih
`|aktual − ekspektasi| > Rp 10.000` wajib alasan; `GABUNG_PERIODE` wajib
`linked_periods`. `as_nol: true` = kunci 0 pemasukan (totals 0 + alasan wajib)
→ status `FINAL_NOL`.

Upacara co-sign (C1-T5): Admin Ranting sign di sesinya (+ angka; status tetap
DRAFT) → Bendahara MWC (STAF_KEUANGAN sedistrik) countersign di HP-nya →
`FINAL`/`FINAL_NOL`. `signer_id` selalu pemilik sesi.

Keputusan T6 (review-T5): (F6) `as_nol` tidak dipersistensi — `FINAL_NOL`
diturunkan sebagai total 0 + share 0 + alasan tersimpan (aman karena variance
0 normalnya tak butuh alasan); massal MWC memakai `KOREKSI_ADMIN` + audit
"tidak ada laporan penjemputan". (F8) countersign ulang selama `PPK_SIGNED`
dibiarkan sebagai koreksi coretan sebelum FINAL (konsisten menimpa tier-2).
(F3) verifikasi QR mensyaratkan `FINAL`/`FINAL_NOL` — hash benar + status
DRAFT → `valid: false`. (F1a) coretan yang gagal gerbang dihapus best-effort
agar tak ada objek yatim.

**Endpoint:** `GET /admin/branch-submissions?year=&month=` • `GET /admin/branch-submissions/{id}` (+ `ppk_penyusun`)

Daftar dan detail hanya membaca laporan yang sudah ada. Bila belum ada laporan
untuk periode itu, daftar mengembalikan `[]`; GET tidak membuat atau menyegarkan
baris DRAFT.

**Endpoint:** `POST /admin/branch-submissions/{id}/sign` (ADMIN_RANTING pemilik)

**Request:**
```json
{
  "signature_png": "<base64 PNG ≤ 50KB>",
  "consent": true,
  "expected_version": 1,
  "share_mwc": 1675000,
  "variance_reason": "LEBIH_BAYAR",
  "linked_periods": ["2026-07", "2026-08"],
  "as_nol": false
}
```

**Endpoint:** `POST /mobile/branch-submissions/{id}/countersign`
(STAF_KEUANGAN sedistrik) — body `{ signature_png, consent,
expected_version }`.

**Endpoint:** `GET /admin/branch-submissions/{id}/berita-acara` (ranting
pemilik / kecamatan sedistrik / keuangan se-scope) •
`GET /admin/branch-submissions/{id}/pdf` (FINAL/FINAL_NOL saja) →
`{ download_url, expires_in_seconds, pdf_hash, reused }`.

**Format BAST org (F7/D-14):** teks + PDF mengikuti formulir
`F-NUCARE/PYL-10 Rev. 0` — kop logo, `Nomor: 001/BA/IX/2026`, hari/tanggal
pengesahan, identitas PIHAK PERTAMA (nama/alamat/SK dikosongkan) +
PIHAK KEDUA (nama/jabatan/alamat), nominal angka + terbilang dari snapshot
TERKUNCI, waktu penghimpunan = periode bulan, 2 kolom TTD (tanpa Mengetahui),
QR verifikasi. Nomor diisi saat FINAL pertama (respons `ba_number`),
stabil lintas versi/reopen; sekuens per ranting (BA PPK) / per MWC (BA
ranting) jalan terus lintas bulan. Respons submission memuat `ba_number`
(null pra-FINAL).

**Endpoint publik:** `GET /v1/verify/ba?type=ppk|branch&id=&version=&hash=`
→ `{ valid: true|false }` saja (tanpa nominal/nama/pihak). `valid: true`
berarti "BA SAH (FINAL/FINAL_NOL) + konten cocok hash" (C1-T6 F3).

**Endpoint:** `DELETE /admin/signatures` (ADMIN_KECAMATAN) — hapus coretan
TTD (retensi UU 27/2022), body `{ key, reason }`.

### 4.13 Kunci Periode MWC — Berlapis 2 Tahap (C1-T6, §14.7)

Tombol aktif sejak 27 00:00 bulan berjalan. Hanya `ADMIN_KECAMATAN`
sedistrik; massal hanya `kind=RANTING` (program MWC/Taqwa dikecualikan).
`FINAL_NOL` tidak dihitung "sudah lapor" (flag merah UI) — `reported_count`
= FINAL saja. Notifikasi staf melalui aplikasi = T11 (tiket ini audit + daftar untuk UI).

**Endpoint:** `POST /admin/kunci-periode` — body `{ "year": 2026, "month": 9 }`.

- `<27 00:00` → `400 VALIDATION_ERROR` (belum saatnya).
- `27 00:00–9 23:59` → fase `REKAP`: tarik FINAL saja, tanpa tulis
  submission/LOCKED (baris kalender di-ensure bila belum ada). Balasan
  `{ phase: "REKAP", final_count, final_nol_count, reported_count,
  pending_count, pending[], created_final_nol: [] }`.
- `≥10 00:00` → fase `KUNCI_KERAS`: buat `FINAL_NOL` (0 + `KOREKSI_ADMIN` +
  snapshot kaleng + `finalizedBy=MWC`, signer NULL = segel sistem) untuk tiap
  ranting TANPA baris submission DAN TANPA baris PPK (DRAFT/ranting parsial
  dibiarkan pending manual — tidak menghapus uang) + `period_calendar=LOCKED`
  + audit. Idempoten (panggil dua kali → `created_final_nol: []` kedua kali).

**Response (200) KUNCI_KERAS:**
```json
{
  "success": true,
  "data": {
    "period": "2026-09",
    "phase": "KUNCI_KERAS",
    "period_status": "LOCKED",
    "total_ranting": 5,
    "final_count": 1,
    "final_nol_count": 1,
    "reported_count": 1,
    "pending_count": 3,
    "pending": [{ "branch_id": "uuid", "branch_name": "Ranting", "submission_status": "DRAFT", "has_ppk_rows": true }],
    "created_final_nol": [{ "branch_id": "uuid", "branch_name": "Ranting diam", "submission_id": "uuid" }],
    "program_mwc_total": 1,
    "program_mwc_final": 0,
    "calendar_locked": true
  }
}
```

### 4.14 Reopen Menular + Arsip PDF per Versi (C1-T7, §14.8)

Reopen 1 PPK FINAL → DRAFT + otomatis menurunkan branch pasangannya yang
sudah FINAL/FINAL_NOL ke DRAFT + TTD tingkat 2 hangus. Reopen langsung 1
ranting (mis. FINAL_NOL massal T6 yang butuh koreksi susulan) juga didukung.
Hanya Admin Ranting pemilik + MWC sedistrik; wajib alasan min 10 + audit.
Jendela koreksi 48 jam (`reopened_until`): tulis lewat jendela ditolak
`VALIDATION_ERROR` (`details.reason: REOPEN_WINDOW_CLOSED`) — perpanjang via
reopen ulang. DRAFT normal (`reopened_until` NULL) tidak terpengaruh.
PPK re-FINAL menyegarkan jendela branch pasangan (satu episode koreksi).
Tiap reopen menaikkan `version`; PDF versi lama diarsipkan ke
`ba_pdf_archives` (QR lama tetap `valid: true`); coretan TTD dihapus dari R2
(bytes PDF lama dipertahankan sebagai arsip imut).

**Endpoint:** `POST /mobile/submissions/{id}/reopen` (ADMIN_RANTING,
ADMIN_KECAMATAN) • `POST /admin/branch-submissions/{id}/reopen` (sama) —
body `{ "reason": "...", "expected_version": 2 }`.

**Response (200):** `{ ...submission, reopened_until, archived_version,
extended: false, contagion: { ...branch, reopened_until, archived_version } }`
(`extended: true` = perpanjangan jendela tanpa arsip/bump).

### 4.15 Laporan MWC + Agregat Insiden (C1-T8, §8 + §14 #5b/#5c)

MWC hanya menarik yang FINAL/FINAL_NOL — DRAFT tak berangka (belum lapor).
Dua kartu (§8b): Perolehan Ranting (`kind=RANTING`, dengan share 30%) dan
Perolehan Program MWC (`kind=PROGRAM_MWC`, bruto penuh, gerbang selisih
dilepas). Angka dari snapshot beku submission (bukan hitung ulang).
Flag merah otomatis: `SELISIH_TANPA_ALASAN` (defensif), `BELUM_LAPOR` /
`MASIH_DRAFT` (rekonsiliasi hilang), `GABUNG_PERIODE`, `INSIDEN_*`,
`MEMUAT_AGREGAT`.

Agregat darurat: HP + kertas hilang → admin catat 1 angka uang fisik + saksi
bendahara + `HP_HILANG`; masuk total, tak masuk rincian kaleng (satu baris
aktif per officer+periode, upsert-ganti + audit). Salin manual: catatan
kertas → admin salin per kaleng + alasan (min 10); validasi inti sama dengan
submit PPK; provenance di audit `MANUAL_COLLECTION`; tanpa WA donatur.

**Endpoint:** `GET /admin/laporan-mwc?year=&month=` (ADMIN_KECAMATAN) →
`{ period, kartu_ranting, kartu_program, rows[] }`.

**Endpoint:** `POST /admin/emergency-aggregates` (ADMIN_RANTING pemilik /
ADMIN_KECAMATAN sedistrik) — body `{ officer_id, year, month, amount (>0),
reason: HP_HILANG|KOREKSI_ADMIN, witness_user_id (Keuangan seranting),
note (min 10) }`.

**Endpoint:** `POST /admin/collections/manual` (sama) — body
`{ assignment_id, can_id, officer_id, nominal, collected_at, reason (min 10) }`.

### 4.16 Mobile 1 APK Peran (C1-T9, §14.6/13/15)

Satu APK, tampil beda per kartu (penjaga tetap di server): PPK = tab penuh +
layar Setoran (status/TTD/BA/riwayat versi); Staf Pengumpulan = Persetujuan
(ringkasan scope + setujui draft); Keuangan = antrean TTD + unduh;
Manager = Rekap (MWC: 2 kartu; ranting: info web). Chip toleransi +
countdown dari `period-info`; pengingat deadline di aplikasi (push = T11);
auto-sync saat foreground; TTD interaktif = T10 (perlu canvas→PNG +
verifikasi perangkat). Token perangkat siap di `device-token` (T11 memanggil
pasca integrasi messaging).

**Endpoint:** `GET /mobile/period-info?year=&month=` (semua peran) →
`{ period, *_date, period_status, days_to_due, days_to_lock, in_tolerance }`.

**Endpoint:** `POST /mobile/device-token` — body `{ fcm_token (1–255) }`
(milik sesi sendiri).

**Endpoint:** `GET /mobile/staf/ringkasan?year=&month=` (STAF_PENGUMPULAN) →
`{ period, scope, drafts{pending,escalated,approved}, ppk{final,total}, tugas_active }`.

**Endpoint:** `GET /mobile/keuangan/inbox?year=&month=` (STAF_KEUANGAN) →
PPK_SIGNED seranting / branch-signed sedistrik + `needs_force`.

**Endpoint:** `GET /mobile/submissions/:id/pdf-versions` •
`GET /admin/branch-submissions/:id/pdf-versions` (gerbang = berita-acara) →
riwayat `{ version, status, pdf_hash, content_hash, verify_url, archived_at,
is_current }` (tanpa `pdf_key`; `pdf_hash` NULL = belum diunduh, bukan rusak).

### 4.17 Web Peran + TTD Interaktif (C1-T10, §14.7/13 + §14.6)

Web (Batch 11): Staf Pengumpulan, Staf Keuangan, dan Petugas tidak lagi
memakai menu dashboard; login, middleware, dan penjaga layout mengarahkan
mereka ke `/dashboard/aplikasi` (halaman informasi bahwa persetujuan draf,
tanda tangan BA, dan pencatatan tugas dilakukan di Aplikasi Mobile/PWA, dengan
tombol Keluar). Halaman `/dashboard/persetujuan` sudah dihapus — admin yang
membukanya mendapat 404. Ranting = `/dashboard/setoran` (rincian + TTD kanvas
+ BA + unduh + riwayat versi); MWC = `/dashboard/rekap-mwc` (2 kartu FINAL +
flag + tabel). Menu sidebar difilter peran (`menu-config`; Staf dan Petugas
tidak punya menu). Log Aktivitas melabeli aksi C1 (`PPK_SIGNED`,
`*_FINALIZED`, `*_REOPENED`, `KUNCI_PERIODE_*`, `EMERGENCY_*`, `MANUAL_*`,
`DRAFT_*`, `BA_DOWNLOADED`) + tone kunci/warning.

Mobile TTD interaktif: kanvas coretan → raster → PNG grayscale 240×120 via
encoder murni (blok stored, tanpa dep native) → `signature_png` (kontrak T5:
PNG ≤ 50KB + consent). `POST /mobile/submissions/:id/sign` (PPK) +
`countersign` (Bendahara Ranting) dipanggil dari HP. Sesudah BA PPK berstatus
`FINAL`, periode tuntas; tidak ada lagi tanda tangan BA ranting-ke-MWC.

### 4.18 Notifikasi staf melalui aplikasi (C1-T11, §14.15)

Push FCM per token (APK Android) dan Web Push VAPID (browser PWA, Batch 12);
tidak ada pengiriman atau antrean WhatsApp untuk staf,
termasuk ketika push gagal atau token tidak tersedia. Kegagalan dan token
yang tidak ada tercermin di hasil/audit; pengiriman ulang push dan kotak masuk
notifikasi yang tahan offline belum dibuktikan. Dispatcher tidak menggagalkan
tugas dan audit bersifat best-effort. Template: tugas
digenerate (approve → PPK+Staf), approve diminta (robot → Staf, dedup 20 jam),
eskalasi (sapu harian → Keuangan), H-3 + mendekati kunci (sapu → PPK ACTIVE),
PPK FINAL (→ Admin Ranting) + BA siap (→ PPK), reopen (→ PPK + Admin + MWC
bila ranting), selisih besar (→ Admin + MWC), BA ranting siap (→ Admin).

**Endpoint:** `POST /scheduler/notifikasi-sapu` (kunci internal)
— body `{ year, month }` (periode disapu; cron harian 07:00 WIB = T12) →
`{ eskalasi_terkirim, pengingat_h3_terkirim, mendekati_kunci_terkirim }`.

**Web Push PWA (Batch 12, keputusan pemilik 26 Des 2026):** semua 5 peran PWA
(`PETUGAS`, `STAF_PENGUMPULAN`, `STAF_KEUANGAN`, `ADMIN_RANTING`,
`ADMIN_KECAMATAN`) dapat mengaktifkan notifikasi browser. Langganan browser
disimpan di tabel `web_push_subscriptions` (migrasi
`0038_web_push_subscriptions`) terpisah dari `users.fcm_token`, sehingga push
APK Android tetap berjalan. Dispatcher mengirim ke FCM dan semua langganan
browser milik user (`wa_queued` tetap 0); payload tetap generik. Kunci VAPID
lewat env `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (wajib
berpasangan; kosong = Web Push nonaktif dan `/config` mengembalikan
`enabled: false`).

**Endpoint:** `GET /mobile/web-push/config` (semua peran terautentikasi) →
`{ enabled, public_key }` (`public_key: null` bila VAPID belum diisi).

**Endpoint:** `POST /mobile/web-push/subscriptions` — body ketat
`{ endpoint, keys: { p256dh, auth } }` (endpoint HTTPS publik tanpa IP
literal/privat; `p256dh` 65 byte dan `auth` 16 byte base64url). Endpoint unik;
menyimpan ulang endpoint yang sama memindahkan kepemilikan ke akun sesi
sekarang secara atomik. Audit `WEB_PUSH_SUBSCRIBED`.

**Endpoint:** `DELETE /mobile/web-push/subscriptions` — body ketat
`{ endpoint }`; hanya menghapus langganan milik akun pemanggil →
`{ removed }`.

Bila server push browser membalas HTTP 404/410, baris langganan mati dihapus
otomatis saat pengiriman. Kegagalan push tidak pernah melempar ke alur bisnis.
Catatan deploy: migrasi `0038` dan pengisian kunci VAPID dilakukan pemilik saat
deploy staging/produksi (belum dijalankan di DB lokal). Klik notifikasi PWA
diarahkan sesuai jenis + peran + `recipient_user_id`; iPhone/iPad mensyaratkan
PWA dipasang ke Layar Utama.

Pada implementasi lokal integrasi gateway yang belum diterapkan di staging,
`GET /admin/wa/logs` menambahkan `delivery` pada log gateway: `status`
(`waiting`, `sending`, `submitted`, `server`, `delivered`, `read`, `rejected`,
`unknown`, `expired`, `cancelled`, atau `blocked`), `checkedAt`, dan `stale`.
`stale` berarti informasi terbaru dari gateway tidak tersedia; status sebelumnya
tetap ditampilkan. Log lama tanpa kaitan ke gateway memiliki `delivery: null`.
`submitted` berarti permintaan pengiriman selesai, belum berarti penerima sudah
menerima pesan; `server`, `delivered`, dan `read` berasal dari receipt WhatsApp.
Backend memeriksa gateway hanya untuk ranting pada log yang sudah lolos
pembatasan akses. Dokumen audit dan runbook operasional diajukan terpisah;
endpoint dan migrasi ini belum diuji dengan database/gateway staging.

`GET /admin/wa/summary` memakai cakupan yang sama dengan logs (GW-02):
admin ranting wajib memiliki `branchId` dan admin kecamatan wajib memiliki
`districtId`; parameter `branch_id` untuk kecamatan harus berada di dalam
distrik akunnya, selain itu respons `403 FORBIDDEN`. Ringkasannya
menambahkan `total_delivered` (jumlah `gatewayDeliveryStatus` tersimpan
`delivered`/`read`), `total_read`, dan `delivery_success_rate`. Field lama
tetap ada: `total_sent` adalah hitungan status DB `SENT` — termasuk
`submitted`, ditampilkan UI sebagai “Pengiriman sudah diproses” — dan
`success_rate` tetap rasio `SENT` dari yang selesai.

Batas kirim ucapan normal adalah `collected_at + 24 jam` (GW-03) —
waktu penjemputan di HP, bukan waktu sinkronisasi/job — dan dikirim ke
gateway sebagai `expires_at` absolut yang sama pada setiap retry. Bila
batas itu sudah lewat saat notifikasi disiapkan, barisnya ditandai
`expired`/`FAILED` dan tidak dikirim; transaksi koleksi tetap tersimpan.
Pesan koreksi/resubmit memakai waktu koreksi dicatat di HP
(`corrected_at`) sebagai dasar batasnya (GW-05).

Tujuan pesan dibekukan sebagai snapshot penerima pada baris
penjemputan/koreksi saat transaksi dibuat (GW-06,
`recipient_phone_snapshot`/`recipient_name_snapshot`): pengirim pertama
dan rekonsiliasi memakai snapshot itu — bukan profil kaleng terkini —
sedangkan baris koreksi membekukan profil terkini pada saat koreksi
dibuat. Snapshot kosong berarti pesan peristiwa itu sengaja tidak
dikirim dan tidak dihidupkan kembali oleh perbaikan profil kemudian
hari.

**GW-11 — kirim ulang manual dinonaktifkan:** `POST /admin/wa/retry/:id`
tetap dikenali untuk klien lama, tetapi bagi `ADMIN_KECAMATAN` selalu membalas
`410 WA_MANUAL_RETRY_DISABLED` tanpa membaca atau menjadwalkan ulang job.
Permintaan tanpa autentikasi atau dari peran lain tetap ditolak. Pengiriman
dan percobaan ulang otomatis oleh worker/gateway tidak melalui endpoint ini.
Pada **draf lokal GW-11** yang belum digabung/deploy, `GET /admin/wa/failed`
dan `POST /admin/wa/flush-failed` hanya dapat dipakai admin kecamatan dengan
penetapan kecamatan. Keduanya membatasi job pada ranting kecamatan tersebut;
job tanpa ranting yang jelas tidak ditampilkan/dihapus. Pembersihan merespons
`removed`, `skipped`, dan `truncated`; job khusus/terkunci dilewati dan batas
pemindaian/penghapusan dapat membuat hasil belum lengkap.

`GET /admin/wa/missing` adalah daftar **baca saja**, berhalaman (`page`,
`limit`, dan `branch_id` opsional) dan dibatasi wilayah seperti logs. Daftar
berisi transaksi terbaru tanpa baris `collection_receipt` dalam tiga bulan,
beserta `reason`: `zero_amount`, `invalid_phone`, `expired`, atau `no_record`.
Ketiadaan baris bukan bukti job tidak ada. Endpoint tidak membuat/mengirim
pesan. Pembacaan gateway dan status berhenti untuk log yang berwenang
menambahkan `terminal_status`, `had_unknown`, `late_submitted`, `attempts`,
`persistence_failed`, dan `recipient_stopped`; `null` pada status berhenti
berarti belum diketahui, bukan aktif.

Draf lokal menambahkan sinkronisasi metadata berkala pada
`POST /scheduler/rekonsiliasi-whatsapp` (selama bukan `dry_run`) dan endpoint
khusus `POST /scheduler/retensi-whatsapp` (`dry_run` dan `limit` opsional;
bawaan endpoint khusus adalah `dry_run: true`). Penghapusan retensi hanya
berjalan bila `WA_MONITOR_RETENTION_ENABLED=true`; selain itu permintaan
penghapusan ditolak `503 WA_RETENTION_DISABLED`, sedangkan mode hitung tetap
tersedia. Gateway juga menyerahkan arsip metadata minimal (tanpa teks atau
nomor) ke `POST /v1/internal/whatsapp-gateway/history-sync` sebelum memangkas
riwayat 60 hari, dan pengakuan terikat versi snapshot agar hasil terlambat
tidak hilang. Pada laporan/ekspor, `NO_RECORD` berarti belum ada catatan yang
tersedia, sedangkan `HISTORY_UNAVAILABLE` dipakai untuk transaksi lama tanpa
catatan; keduanya bukan bukti pesan belum dikirim.

### 4.19 Tutup Siklus + Rollout (C1-T12)

Atribusi uang = periode assignment (§2.2, lihat catatan §5.2). Cron: robot
draft tgl 10 & 20 + sapu notifikasi harian 07:00 (detail +
dual-run/go-no-go/saklar-balik/urutan migrasi 0008→0011: lihat
`docs/implementation/C1-T12-ROLLOUT-DUALRUN-2026-09-22.md`).

---

## 5. Scheduler API (Internal)

### 5.1 Generate Monthly Tasks (dijadwalkan ditutup — D-29)

> **Status keputusan D-29 (29 Desember 2026):** endpoint ini masih ada di kode saat ini, tetapi **dilarang dipakai untuk fitur baru** karena menulis penugasan langsung tanpa persetujuan staf, dan akan ditutup pada batch kode tersendiri. Jalur penugasan resmi (lihat `docs/implementation/decisions-log.md` D-29):
> 1. Draft robot via `POST /scheduler/prepare-draft` (§5.3, tanggal 10 & 20) yang diperiksa lalu disetujui staf lewat `/v1/admin/period-drafts`;
> 2. Penugasan manual Admin Ranting lewat dashboard web.

**Endpoint:** `POST /scheduler/generate-tasks` (header internal `x-internal-api-key`, didaftarkan di `apps/backend/src/routes/scheduler.ts`)

**Request:**
```json
{
  "year": 2026,
  "month": 5
}
```

**Response (200)** — contoh bentuk; angka dan field aktual mengikuti handler di `apps/backend/src/routes/scheduler.ts`:
```json
{
  "success": true,
  "data": {
    "total_assignments": 750,
    "assigned_to_officers": 50,
    "skipped_no_officer": 10,
    "skipped_already_assigned": 0,
    "period": "2026-05"
  }
}
```

### 5.2 Calculate Summaries

**Endpoint:** `POST /scheduler/calculate-summaries`

**Request:**
```json
{
  "year": 2026,
  "month": 4
}
```

> C1-T12 (§2.2): agregat per PERIODE ASSIGNMENT (`assignment.periodYear/Month`),
> bukan bulan `collected_at`. Sama untuk `GET /mobile/dashboard` (uang bulan)
> dan `GET /mobile/tasks/stats-range` (helper bersama
> `sumCollectionsByPeriod`). Hari/Minggu Ini tetap wall-clock (aktivitas,
> bukan atribusi).

### 5.3 Prepare Draft Penugasan (C1-T3, robot)

**Endpoint:** `POST /scheduler/prepare-draft` (kunci `x-internal-api-key`)

Menyiapkan draft siap-jalan untuk `{year, month}` = **bulan berjalan**
(cron tgl 10 → bulan itu; cron tgl 20 → susulan bulan itu; bulan masa depan
ditolak). Robot tidak menulis `assignments` — hanya draft + baris
`period_calendar` yang identik `buildPeriodBoundaries(y, m)`. Idempoten
(aman cron ganda).

**Response (200):**
```json
{
  "success": true,
  "data": {
    "period": "2026-10",
    "calendar_row_written": true,
    "drafts": [
      { "branch_id": "uuid", "draft_id": "uuid", "status": "DRAFT", "added_items": 120, "total_items": 120, "direct_assignments": 0 }
    ]
  }
}
```

---

## 6. Error Handling

### Format Error Response

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Pesan error yang jelas",
    "details": {}
  }
}
```

### Kode Error Umum

| Kode | HTTP Status | Deskripsi |
|------|-------------|-----------|
| VALIDATION_ERROR | 400 | Input tidak valid |
| UNAUTHORIZED | 401 | Token tidak valid/expired |
| FORBIDDEN | 403 | Tidak punya akses |
| NOT_FOUND | 404 | Resource tidak ditemukan |
| CONFLICT | 409 | Data duplikat |
| INTERNAL_ERROR | 500 | Error server |

---

## 7. Rate Limiting

| Endpoint | Limit |
|----------|-------|
| `/auth/login` | 5 req/menit |
| `/auth/request-otp` | 3 req/menit |
| `/mobile/collections` | 100 req/menit |
| `/admin/*` | 60 req/menit |

---

## 8. Pagination

Semua list endpoint menggunakan pagination dengan format:

**Request:** `?page=1&limit=20`

**Response Meta:**
```json
{
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 150,
    "total_pages": 8
  }
}
```

---

*Document Version: 1.0*
*Last Updated: April 2026*
*Author: MiniMax Agent*
