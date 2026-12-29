---
trigger: manual
---

# Rule: Konvensi Kode
# Scope: Semua agent — berlaku di seluruh codebase

---

## Prinsip Utama

- Kode, database, API contract, dan TypeScript mengikuti nama aktual implementasi berbahasa Inggris.
- Label UI boleh memakai bahasa Indonesia agar sesuai pengguna lapangan/admin.
- Jangan membuat field, endpoint, atau type baru hanya karena beda istilah bahasa.
- Gunakan `packages/shared-types` untuk kontrak lintas backend, web, dan mobile.

---

## Lokasi Berkas Tes

- Tes unit backend, web, dan mobile diletakkan di folder `__tests__` di samping folder sumbernya, bukan di samping berkas sumber (D-18).
- Alasan: pencarian mudah dan satu konvensi lintas aplikasi.
- Ditegakkan oleh `node scripts/cek-lokasi-tes.mjs` yang dipanggil `bash scripts/cek-lokal.sh` dan job `verify` di CI.
- Pengecualian: `apps/pwa/test`, `apps/whatsapp-gateway/test`, dan `scripts/*.test.mjs`.

## Protokol Monorepo

Sebelum mengubah shared type atau API contract, cek `packages/shared-types`, route backend terkait,
penggunaan di `apps/web`, `apps/mobile`, dan `apps/pwa`, lalu jelaskan alur data end-to-end.

## Prioritas Review

Saat review, prioritaskan correctness, type safety, konsistensi data flow backend-web-mobile/PWA,
security/validasi, offline-first mobile/PWA, maintainability, dan testability.

---

## TypeScript — Aturan Umum

```typescript
// 1. STRICT MODE disarankan di semua tsconfig.json.
// Jika strict mode belum aktif, jangan mematikan safety yang sudah ada.
{
  "compilerOptions": {
    "strict": true
  }
}

// 2. NAMING CONVENTION
// Variables & functions  → camelCase (internal TypeScript)
// Payload API (request/response JSON) → snake_case, mengikuti kontrak backend
//   (mis. can_id, assignment_id, result_outcome). Jangan mengubah payload
//   menjadi camelCase hanya karena gaya internal TypeScript.
// Types & Interfaces     → PascalCase
// Constants              → UPPER_SNAKE_CASE
// File names             → kebab-case.ts atau sesuai konvensi framework yang sudah ada
// Database columns       → snake_case (Drizzle mapping)
// React components       → PascalCase.tsx

// 3. Definisikan return type untuk fungsi async penting/service/public API.
async function getCan(id: string): Promise<Can | null> { ... }
async function submitCollection(dto: SubmitCollectionDto, user: JwtPayload): Promise<Collection> { ... }

// 4. Gunakan Zod untuk validasi input di boundary API/form penting.
// Kontrak nominal aktual (sumber kebenaran: skema route backend, mis.
// apps/backend/src/routes/mobile/schemas.ts — contoh ini hanya ilustrasi):
// - result_outcome 'BERISI' wajib nominal bilangan bulat > 0.
// - result_outcome 'KOSONG' tidak membawa nominal; server menetapkan 0
//   internal. Rp0 bukan input petugas.
// - Resubmit/koreksi wajib nominal >= 1.
// Karena itu JANGAN menulis nominal: z.number().int().positive() sebagai
// aturan umum — itu menolak kontrak KOSONG yang sah.
const submitCollectionSchema = z.object({
  can_id        : z.string().uuid(),
  assignment_id : z.string().uuid(),
  result_outcome: z.enum(['BERISI', 'KOSONG']),
  nominal       : z.number().int().min(0).optional(),
  collected_at  : z.string().datetime().optional(),
})

// 5. Hindari any. Gunakan unknown + type guard jika perlu.
function process(data: unknown) {
  // validate before use
}

// 6. Gunakan type dari packages/shared-types jika tersedia.
import type { Collection, OfflineRecord } from '@lazisnu/shared-types'
```

---

## Backend Pattern — Fastify

### Handler: Tipis
```typescript
// Handler hanya bertugas:
// 1. Parse dan validasi input (via Zod atau validation boundary lain)
// 2. Call service
// 3. Return response sesuai API convention

export async function submitCollectionHandler(
  req: FastifyRequest<{ Body: SubmitCollectionDto }>,
  reply: FastifyReply
) {
  const body = submitCollectionSchema.parse(req.body)
  const result = await collectionService.submit(body, req.user)
  return reply.code(201).send({ success: true, data: result })
}
```

### Service: Berisi Business Logic
```typescript
// Service berisi aturan bisnis:
// - validasi assignment aktif;
// - cek duplikasi submit periode;
// - query database;
// - push job ke queue;
// - return domain object.

export async function submit(
  dto: SubmitCollectionDto,
  user: JwtPayload
): Promise<Collection> {
  const assignment = await validateAssignment(dto.assignmentId, user.id)
  await checkNotSubmittedThisPeriod(dto.canId, assignment)

  // INSERT collection baru. Jangan UPDATE nominal/identitas transaksi record lama.
  const collection = await db.insert(collections).values({ ... }).returning()

  // Job diteruskan worker ke gateway Baileys (satu-satunya jalur WhatsApp).
  await whatsappQueue.add('send-whatsapp-notification', { collectionId: collection.id })

  return collection
}
```

### Error Handling
```typescript
throw new AppError('QR_ALREADY_SUBMITTED', 'Kaleng sudah disubmit periode ini', 400)
throw new AppError('FORBIDDEN', 'Akses ditolak', 403)
```

Error harus dikembalikan sesuai format standar API:

```typescript
{
  success: false,
  error: {
    code: 'VALIDATION_ERROR',
    message: 'Pesan yang bisa dipahami manusia'
  }
}
```

---

## Mobile Pattern — React Native

### Layering yang Wajib Diikuti
```
Screen
  ↓ panggil hook
Custom Hook (useMyTasks, useSubmitCollection)
  ↓ panggil service
Service Layer (collectionService.ts)
  ↓ call API atau queue
Store Layer (offlineQueueStore.ts) / HTTP Client
```

```typescript
export default function DashboardScreen() {
  const { tasks, isLoading, error } = useMyTasks()
  if (isLoading) return <LoadingOverlay />
  return <TaskList tasks={tasks} />
}

export const taskService = {
  getMyTasks: () => apiClient.get<Task[]>('/v1/mobile/tasks'),
}
```

### Penyimpanan Sensitif Mobile (MMKV + Keystore/Keychain)

Sesuai kode aktual — jangan menyederhanakannya menjadi "semua di MMKV"
atau "semua di Keystore":

- Access token dan refresh token sesi aktif disimpan di MMKV terenkripsi
  (`apps/mobile/src/services/api.ts`, `getAuthStorage()`).
- Kunci enkripsi MMKV disimpan di Android Keystore / iOS Keychain lewat
  `react-native-keychain` (`apps/mobile/src/services/secureKey.ts`);
  inisialisasi gabungannya di `apps/mobile/src/services/secureStorage.ts`.
- Salinan refresh token juga disimpan di Keystore/Keychain untuk jalur
  biometrik dan pemulihan sesi diam-diam
  (`apps/mobile/src/services/biometric.ts`).
- Antrean offline dan cache tugas memakai MMKV terenkripsi terpisah
  (`apps/mobile/src/services/offline/mmkv.ts`).
- MMKV key harus konsisten dan tidak dipakai ulang untuk makna berbeda.
- Jangan gunakan AsyncStorage untuk data sensitif.

---

## Web Pattern — Next.js

Gunakan App Router modern sesuai versi aktual project.

```typescript
// Server Component: cocok untuk data display yang tidak perlu interaksi client.
async function ReportsPage() {
  const data = await getReportSummary()
  return <ReportsView data={data} />
}

// Client Component: cocok untuk form, modal, tombol, chart, state interaktif.
'use client'
export function CanFormModal({ onSubmit }: Props) {
  const form = useForm<CanFormDto>({ resolver: zodResolver(canSchema) })
  // ...
}
```

Data fetching client-side boleh memakai SWR jika memang perlu revalidation/interaksi.

---

## Penamaan yang Konsisten Lintas Platform

| Konsep | Database/API/Code | TypeScript | Tampilan UI |
|---|---|---|---|
| Kotak/kaleng infaq | `cans` | `can`, `canId` | “Kaleng” |
| Pengambilan uang | `collections` | `collection`, `collectionId` | “Koleksi” / “Pengambilan” |
| Penugasan | `assignments` | `assignment`, `assignmentId` | “Penugasan” |
| Petugas lapangan | `officers` / user role | `officer`, `officerId` | “Petugas” |
| Re-submit/koreksi | `submit_sequence`, `alasan_resubmit` | `submitSequence` | “Laporkan Koreksi” / “Revisi” |
| Periode | `period_month`, `period_year` atau schema aktual | `periodMonth`, `periodYear` | “Periode Bulan/Tahun” |

Jika schema aktual berbeda, ikuti implementasi aktual dan jangan melakukan rename besar tanpa migrasi yang jelas.

---

## Mode Kerja Agent-Driven (D-16)

Mode kerja baku bersifat agent-driven: agent mengerjakan tugas langsung tanpa wajib Learning Checkpoint.
Skill belajar `lazisnu-*` tetap tersedia bila pengguna memintanya. Saat diminta menjelaskan, jelaskan
alasan perubahan, risiko, dan cara test yang relevan.

---

*Lazisnu Infaq Collection System — rules/05-konvensi-kode.md*
