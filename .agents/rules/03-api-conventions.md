---
trigger: manual
---

# Rule: API Conventions & Endpoints
# Scope: Backend agent, Mobile agent, Web agent

---

## Base URL

```
Development : http://localhost:3001
Staging     : https://staging-api.lazisnu.site
Production  : https://api.lazisnu.site

Mobile (from Android emulator): http://10.0.2.2:3001
```

---

## Authentication

```
All protected routes use JWT Bearer Token.
Header: Authorization: Bearer <access_token>

Access token  : expiry 15 minutes
Refresh token : expiry 365 days (semua role, D-02/D-30) — sesi per device (`user_sessions` + denylist Redis)

If access token expired → client calls POST /v1/auth/refresh with refresh token
Sesi permanen sliding (D-30; sumber apps/backend/src/services/tokenService.ts dan route refresh di apps/backend/src/routes/auth.ts):
rotasi token lunak; kegagalan jaringan, HTTP 5xx, atau gangguan Redis TIDAK boleh diperlakukan klien sebagai alasan logout paksa.
Force re-login hanya pada penolakan bisnis eksplisit dari server: REFRESH_REVOKED, ACCOUNT_DISABLED, OFFICER_DISABLED, atau logout oleh pengguna.
```

---

## Response Format — Always Consistent

```typescript
// Success
{
  success: true,
  data: T
}

// List / paginated — data berisi:
{
  items: T[],
  pagination: {
    page: number,
    limit: number,
    total: number,
    total_pages: number
  }
}

// Error
{
  success: false,
  error: {
    code   : string,   // e.g.: "UNAUTHORIZED", "QR_ALREADY_SUBMITTED", "VALIDATION_ERROR"
    message: string    // human-readable message
  }
}
```

### Standard Error Codes (common subset — not the complete list)

Sumber kebenaran kode error: `apps/backend/src/utils/errorCatalog.ts`
(`ErrorCode` + `Errors` factory, termasuk status HTTP-nya). Tabel di bawah
hanya subset yang sering dipakai; jangan perlakukan sebagai daftar lengkap
dan jangan salin seluruh katalog ke sini.

| Code | HTTP | Case |
|---|---|---|
| `UNAUTHORIZED` | 401 | Missing or expired token |
| `FORBIDDEN` | 403 | Role has no access to this resource |
| `NOT_FOUND` | 404 | Resource not found |
| `VALIDATION_ERROR` | 400 | Invalid input (from Zod) |
| `QR_INVALID` | 400 | Invalid raw QR code format or inactive can |
| `CAN_NOT_FOUND` | 404 | QR code does not match any can |
| `CAN_RETURNED` | 400 | Can already returned/withdrawn by admin |
| `QR_NOT_ASSIGNED` | 403 | Can is not assigned to this officer |
| `QR_WRONG_PERIOD` | 409 | Can is this officer's task in another period |
| `QR_PERIOD_CLOSED` | 409 | Period already locked |
| `QR_ALREADY_SUBMITTED` | 409 | Can already submitted this period |
| `INTERNAL_ERROR` | 500 | Unexpected error |

---

## Role-Based Access — Summary

```
ADMIN_KECAMATAN    → all endpoints, all data
ADMIN_RANTING      → limited endpoints, scoped to own branch (branch_id
                     filter only on tables that have it; `collections`
                     has no branch_id — scope via cans/officers/assignments)
PETUGAS            → only their own task & collections endpoints
                     (officer_id = user.officerId from the officers record,
                     NEVER officer_id = user.id)
STAF_PENGUMPULAN   → persetujuan draf periode (mobile/PWA)
STAF_KEUANGAN      → countersign BA & laporan (mobile/PWA)
```

---

## Endpoint List — Pointer to Source of Truth (no copied list)

Do not maintain a copy of the endpoint list in this file; a copied list
goes stale and has already misled agents. Find endpoints in the code:

- Registration + URL prefixes: `apps/backend/src/app.ts`
  (e.g. `/v1/auth`, `/v1/mobile`, `/v1/admin`, `/v1/laporan`,
  `/v1/scheduler`, `/v1/verify`).
- Route definitions: `apps/backend/src/routes/` —
  `auth.ts`, `laporan.ts`, `scheduler.ts`, `verify.ts`, `health.ts`,
  `metrics.ts`, `whatsappGatewayDirectory.ts`, plus `admin/` and `mobile/`
  subfolders (each with its own `index.ts` registering its route files).
- To find one endpoint: search the route files, e.g.
  `grep -rn "fastify\.\(get\|post\|put\|patch\|delete\)" apps/backend/src/routes/`
  then read the handler for its guard/role check and Zod schema
  (`routes/admin/schemas.ts`, `routes/mobile/schemas.ts`) — guards live in
  the handler/middleware, not in this document.

---

## Role Filter Query Rules

Jangan menyalin contoh filter dari dokumen ini; pakai helper yang ada:

- `apps/backend/src/utils/role-scope.ts` — filter scope per role untuk
  query list (hanya menerapkan `branchId`/`districtId` bila tabelnya
  memang punya kolom itu).
- `apps/backend/src/utils/scope.ts` — ringkasan scope user
  (`branchIds`, `districtIds`, `officerId`).
- `apps/backend/src/middleware/ownership.ts` — ownership per-record
  (mis. PETUGAS hanya collection miliknya).

Prinsip yang tidak boleh dilanggar:

- `collections.officer_id` menunjuk `officers.id`: filter petugas memakai
  `user.officerId`, **bukan** `user.id`.
- `collections` tidak punya kolom `branch_id`: scope ranting untuk
  collections harus lewat join `cans`/`officers`/`assignments`, bukan
  filter `branch_id` langsung pada collections.

---

*Lazisnu Infaq Collection System — rules/03-api-conventions.md*
