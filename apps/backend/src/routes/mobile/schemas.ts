import { z } from 'zod';
import {
  MAX_OFFICER_CORRECTION_NOMINAL,
  OFFICER_CORRECTION_NOMINAL_MESSAGE,
} from '@lazisnu/shared-types';

/**
 * Kondisi fisik tiga nilai — kontrak baru (2026-11-13).
 * `condition` lama tetap diterima sebagai alias; pasangan yang bertentangan
 * ditolak di superRefine, bukan diam-diam dipilih salah satu.
 */
const physicalConditionSchema = z.enum(['BAIK', 'RUSAK', 'HILANG']);
const legacyBatchConditionSchema = z.enum(['AKTIF', 'RUSAK', 'HILANG']);

type ConditionPair = {
  condition?: 'AKTIF' | 'RUSAK' | 'HILANG';
  physical_condition?: 'BAIK' | 'RUSAK' | 'HILANG';
};

const physicalOfLegacy = (
  condition: 'AKTIF' | 'RUSAK' | 'HILANG',
): 'BAIK' | 'RUSAK' | 'HILANG' => (condition === 'AKTIF' ? 'BAIK' : condition);

const legacyOfPhysical = (
  physical: 'BAIK' | 'RUSAK' | 'HILANG',
): 'AKTIF' | 'RUSAK' | 'HILANG' => (physical === 'BAIK' ? 'AKTIF' : physical);

function refineConditionPair(
  body: ConditionPair,
  ctx: z.RefinementCtx,
  required: boolean,
): void {
  if (!body.condition && !body.physical_condition) {
    if (required) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['physical_condition'],
        message: 'physical_condition (atau condition legacy) wajib diisi',
      });
    }
    return;
  }
  if (body.condition && body.physical_condition) {
    const projected = physicalOfLegacy(body.condition);
    if (projected !== body.physical_condition) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['physical_condition'],
        message: `physical_condition ${body.physical_condition} bertentangan dengan condition ${body.condition} (proyeksi ${projected})`,
      });
    }
  }
}

function normalizeConditionPair<T extends ConditionPair>(
  body: T,
): T & { condition: 'AKTIF' | 'RUSAK' | 'HILANG'; physical_condition: 'BAIK' | 'RUSAK' | 'HILANG' } {
  const physical = body.physical_condition ?? physicalOfLegacy(body.condition as 'AKTIF' | 'RUSAK' | 'HILANG');
  return {
    ...body,
    physical_condition: physical,
    condition: body.condition ?? legacyOfPhysical(physical),
  };
}

type ResultAndNominalFields = {
  nominal?: number;
  result_outcome?: 'BERISI' | 'KOSONG';
  visit_outcome?: 'ISI';
};

/**
 * Kontrak hasil:
 * - BERISI wajib nominal bilangan bulat positif.
 * - KOSONG tidak memerlukan nominal; server menetapkan 0 internal.
 * - Bentuk transisi lama (KOSONG + nominal 0, atau tanpa result_outcome)
 *   tetap diterima agar antrean APK lama tidak terputus.
 */
function refineResultAndNominal(body: ResultAndNominalFields, ctx: z.RefinementCtx): void {
  const nominal = body.nominal;
  if (body.result_outcome === 'KOSONG') {
    if (nominal !== undefined && nominal > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['nominal'],
        message: 'Hasil Kosong tidak boleh membawa nominal',
      });
    }
  } else if (body.result_outcome === 'BERISI') {
    if (nominal === undefined || nominal <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['nominal'],
        message: 'Hasil Berisi wajib bernominal lebih dari Rp0',
      });
    }
  } else if (nominal === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['nominal'],
      message: 'nominal wajib diisi untuk kontrak lama',
    });
  }

  if (body.visit_outcome === 'ISI' && (nominal ?? 0) <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['nominal'],
      message: 'Nominal kunjungan ISI harus lebih dari Rp0',
    });
  }
  if (body.result_outcome && body.visit_outcome === 'ISI' && body.result_outcome !== 'BERISI') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['result_outcome'],
      message: 'Kaleng Isi harus memakai hasil BERISI',
    });
  }
}

function normalizeResultNominal<T extends ResultAndNominalFields>(
  body: T,
): T & { nominal: number } {
  return {
    ...body,
    nominal: body.result_outcome === 'KOSONG' ? 0 : (body.nominal as number),
  };
}

const collectionFields = {
  assignment_id: z.string().uuid(),
  can_id: z.string().uuid(),
  /** Kontrak baru Kosong boleh tanpa nominal; Berisi wajib positif. */
  nominal: z
    .number()
    .int()
    .min(0)
    .max(MAX_OFFICER_CORRECTION_NOMINAL, OFFICER_CORRECTION_NOMINAL_MESSAGE)
    .optional(),
  collected_at: z.string().datetime(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  device_info: z.object({
    model: z.string(),
    os_version: z.string(),
    app_version: z.string(),
  }).optional(),
  offline_id: z.string().optional(),
  /** @deprecated Alias legacy; selalu konsisten dengan physical_condition. */
  condition: legacyBatchConditionSchema.optional(),
  /** Kondisi fisik eksplisit; batch biasa tidak menerima status lifecycle. */
  physical_condition: physicalConditionSchema.optional(),
  /** Penanda satu-satunya jalur NOMINAL untuk NON_AKTIF. */
  visit_outcome: z.literal('ISI').optional(),
  /** Kontrak baru: hasil eksplisit. Kosong tidak mengirim nominal. */
  result_outcome: z.enum(['BERISI', 'KOSONG']).optional(),
} as const;

const collectionBaseSchema = z.object({
  ...collectionFields,
  assignment_updated_at: z.string().datetime().optional(),
  replay_only: z.literal(true).optional(),
}).strict();

export const collectionSchema = collectionBaseSchema
  .superRefine((body, ctx) => {
    if ((body.assignment_updated_at || body.replay_only) && (!body.visit_outcome || !body.offline_id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['offline_id'], message: 'Revisi/replay memerlukan operasi kunjungan Kaleng Isi' });
    }
    refineConditionPair(body, ctx, true);
    refineResultAndNominal(body, ctx);
  })
  .transform((body) => normalizeResultNominal(normalizeConditionPair(body)));

const batchItemBaseSchema = z.object({
  offline_id: z.string(),
  assignment_id: z.string().uuid(),
  can_id: z.string().uuid(),
  /** Kontrak baru Kosong boleh tanpa nominal; Berisi wajib positif. */
  nominal: z
    .number()
    .int()
    .min(0)
    .max(MAX_OFFICER_CORRECTION_NOMINAL, OFFICER_CORRECTION_NOMINAL_MESSAGE)
    .optional(),
  collected_at: z.string().datetime(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  device_info: z.object({
    model: z.string(),
    os_version: z.string(),
    app_version: z.string(),
  }).optional(),
  /** @deprecated Alias legacy; selalu konsisten dengan physical_condition. */
  condition: legacyBatchConditionSchema.optional(),
  /** Kondisi fisik eksplisit. */
  physical_condition: physicalConditionSchema.optional(),
  /** Penanda satu-satunya jalur NOMINAL untuk NON_AKTIF. */
  visit_outcome: z.literal('ISI').optional(),
  assignment_updated_at: z.string().datetime().optional(),
  /** Kontrak baru: hasil eksplisit. Kosong tidak mengirim nominal. */
  result_outcome: z.enum(['BERISI', 'KOSONG']).optional(),
}).strict();

export const batchCollectionItemSchema = batchItemBaseSchema
  .superRefine((body, ctx) => {
    refineConditionPair(body, ctx, true);
    refineResultAndNominal(body, ctx);
  })
  .transform((body) => normalizeResultNominal(normalizeConditionPair(body)));

export const batchCollectionSchema = z.object({
  collections: z.array(batchCollectionItemSchema),
}).strict();

// Koreksi yang dipakai petugas: selalu nominal bulat positif, maksimal
// Rp10.000.000 — sejalan dengan batas jalur penjemputan/petugas lain.
// Konstanta bersama (@lazisnu/shared-types) supaya backend, mobile, dan web
// menegakkan batas yang sama.
export const MAX_PETUGAS_CORRECTION_NOMINAL = MAX_OFFICER_CORRECTION_NOMINAL;
export const resubmitSchema = z.object({
  nominal: z
    .number({message: OFFICER_CORRECTION_NOMINAL_MESSAGE})
    .int(OFFICER_CORRECTION_NOMINAL_MESSAGE)
    .min(1, OFFICER_CORRECTION_NOMINAL_MESSAGE)
    .max(MAX_PETUGAS_CORRECTION_NOMINAL, OFFICER_CORRECTION_NOMINAL_MESSAGE),
  alasan_resubmit: z.string().min(5, "Alasan resubmit minimal 5 karakter"),
  operation_id: z.string().min(1).max(100).optional(),
  // GW-05: waktu koreksi dicatat di HP. Opsional untuk kompatibilitas
  // aplikasi lama; bila tidak ada, server memakai waktu penerimaan.
  corrected_at: z.string().datetime().optional(),
}).strict();

export const skipAssignmentSchema = z.object({
  /** Alasan tidak dijemput yang masih menjadi jalur ordinary. */
  reason_code: z.enum([
    'OWNER_ABSENT',
    'OWNER_REFUSED',
    'ACCESS_DIFFICULT',
    'OTHER',
  ]).optional(),
  notes: z.string().max(255).optional(),
  operation_id: z.string().uuid().optional(),
  assignment_updated_at: z.string().datetime({ precision: 3 }).optional(),
}).strict().refine(body => body.operation_id
  ? Boolean(body.assignment_updated_at && body.reason_code)
  : body.assignment_updated_at === undefined, {
  message: 'Operasi offline memerlukan revisi tugas dan kode alasan.',
});

/**
 * C1-T5: upacara co-sign. signer_id SELALU pemilik sesi (bukan body —
 * kunci berisi *_signer_id otomatis 400 karena .strict()).
 */
export const signSubmissionSchema = z.object({
  signature_png: z.string().min(100),
  consent: z.boolean(),
  expected_version: z.number().int().min(1).optional(),
}).strict();


/** C1-T5: force FINAL Admin Ranting (mensyaratkan PPK_SIGNED + kedua TTD). */
export const forceFinalizePpkSchema = z.object({
  force_reason: z.string().min(5).max(255),
  expected_version: z.number().int().min(1).optional(),
}).strict();

/**
 * C1-T7 (§14.8): reopen PPK FINAL → DRAFT menular. Hanya Admin Ranting
 * pemilik + MWC (scope di service); alasan wajib min 10 untuk audit.
 */
export const reopenSubmissionSchema = z.object({
  reason: z.string().min(10).max(255),
  expected_version: z.number().int().min(1).optional(),
}).strict();

export const canVisitSubmitSchema = collectionBaseSchema.omit({ replay_only: true }).extend({
  outcome: z.literal('ISI'),
  notes: z.string().max(255).optional(),
}).strict()
  .superRefine((body, ctx) => {
    refineConditionPair(body, ctx, true);
    if (body.result_outcome && body.result_outcome !== 'BERISI') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['result_outcome'],
        message: 'Kaleng Isi harus memakai hasil BERISI',
      });
    }
    refineResultAndNominal({...body, result_outcome: 'BERISI'}, ctx);
  })
  .transform((body) => normalizeResultNominal(normalizeConditionPair(body)));

/** POST /mobile/cans/:canId/visits — tindakan NON_AKTIF tanpa nominal. */
export const canVisitSchema = z.object({
  outcome: z.enum(['ISI', 'KOSONG', 'DIKEMBALIKAN', 'TIDAK_DIKUNJUNGI']),
  /** @deprecated Alias legacy; selalu konsisten dengan physical_condition. */
  condition: legacyBatchConditionSchema.optional(),
  /** Kondisi fisik eksplisit untuk outcome ISI. */
  physical_condition: physicalConditionSchema.optional(),
  /** Tugas VISIT yang sedang dikerjakan (wajib untuk APK baru). */
  assignment_id: z.string().uuid().optional(),
  assignment_updated_at: z.string().datetime().optional(),
  replay_only: z.literal(true).optional(),
  offline_id: z.string().min(1).max(100).optional(),
  visited_at: z.string().datetime().optional(),
  reason_code: z.enum([
    'OWNER_ABSENT',
    'OWNER_REFUSED',
    'ACCESS_DIFFICULT',
    'OTHER',
  ]).optional(),
  notes: z.string().max(255).optional(),
}).strict().superRefine((body, ctx) => {
  if ((body.assignment_updated_at || body.replay_only) && (!body.assignment_id || !body.offline_id || !body.visited_at)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['assignment_id'], message: 'Revisi/replay memerlukan identitas tugas, operasi dan waktu kunjungan' });
  }
  if (body.outcome === 'ISI') {
    refineConditionPair(body, ctx, true);
    return;
  }
  if (body.condition || body.physical_condition) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['condition'],
      message: 'condition hanya boleh diisi untuk Kaleng Isi',
    });
  }
}).transform((body) => {
  if (!body.condition && !body.physical_condition) return body;
  const normalized = normalizeConditionPair(body);
  return {
    ...body,
    condition: normalized.condition,
    physical_condition: normalized.physical_condition,
  };
});

/** POST /mobile/cans/:canId/visits — form nominal untuk Kaleng Isi. */
export const canVisitWithNominalSchema = z.object({
  outcome: z.literal('ISI'),
  /** @deprecated Alias legacy; selalu konsisten dengan physical_condition. */
  condition: legacyBatchConditionSchema.optional(),
  physical_condition: physicalConditionSchema.optional(),
  /** Kaleng Isi juga dibatasi Rp10.000.000 untuk jalur petugas. */
  nominal: z.number().int().min(1).max(MAX_OFFICER_CORRECTION_NOMINAL, OFFICER_CORRECTION_NOMINAL_MESSAGE),
  collected_at: z.string().datetime(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  device_info: z.object({
    model: z.string(),
    os_version: z.string(),
    app_version: z.string(),
  }).optional(),
  offline_id: z.string().optional(),
}).strict()
  .superRefine((body, ctx) => refineConditionPair(body, ctx, true))
  .transform((body) => normalizeConditionPair(body));

/**
 * C1-T9: token perangkat milik sendiri (fondasi push T11). Token milik sesi
 * login — tanpa userId body.
 */
export const deviceTokenSchema = z.object({
  fcm_token: z.string().min(1).max(255),
}).strict();

/** Batch 12: langganan Web Push milik sesi login (tanpa userId body). */
export const webPushSubscriptionSchema = z.object({
  endpoint: z.string().min(1).max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(255),
    auth: z.string().min(1).max(255),
  }).strict(),
}).strict();

export const webPushUnsubscribeSchema = z.object({
  endpoint: z.string().min(1).max(2048),
}).strict();
