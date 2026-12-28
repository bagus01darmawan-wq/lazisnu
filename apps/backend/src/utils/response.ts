import { FastifyReply } from 'fastify';
import { ApiResponse } from '@lazisnu/shared-types';
import { serializeOutput } from './serializer';
import { translateDatabaseError } from './dbErrorMessages';

/**
 * Standardize success response
 */
export function sendSuccess<T>(reply: FastifyReply, data?: T, statusCode = 200) {
  const response: ApiResponse<T> = {
    success: true,
  };
  
  if (data !== undefined) {
    // Auto-transform camelCase to snake_case and handle BigInt for all API outputs
    response.data = serializeOutput(data);
  }

  return reply.status(statusCode).send(response);
}

/**
 * Standardize error response
 */
export function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: any
) {
  const response: ApiResponse<any> = {
    success: false,
    error: {
      code,
      message,
    },
  };

  if (details !== undefined) {
    response.error!.details = details;
  }

  return reply.status(statusCode).send(response);
}

type LoggableError = Error & {
  code?: string;
  detail?: string;
  hint?: string;
  constraint?: string;
  table?: string;
  column?: string;
  statusCode?: number;
};

/** Field string error DB yang layak ikut ke log (setelah dibersihkan). */
const LOG_STRING_FIELDS = ['code', 'detail', 'hint', 'constraint', 'table', 'column'] as const;

/**
 * Buang CR/LF dan karakter kontrol dari teks yang masuk log (CWE-117):
 * nilai dari pengguna yang terinterpolasi ke pesan Error tidak boleh bisa
 * membentuk baris log palsu. Penggantian dengan '' adalah bentuk yang
 * dikenali pemindai CodeQL (js/log-injection) sebagai sanitizer.
 */
function sanitizeLogText(value: string): string {
  return value
    .replace(/[\r\n]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

/**
 * Salinan Error khusus log: name/message/stack dan field string yang dikenal
 * sudah dibersihkan dari CR/LF. Properti lain (termasuk `cause` dan properti
 * khusus) TIDAK ikut — hanya teks yang sudah dibersihkan yang boleh mengalir
 * ke logger. Error asli tidak diubah; pemanggil tetap menerjemahkannya untuk
 * respons lewat `translateDatabaseError`.
 */
function toLoggableError(error: unknown): LoggableError {
  const clean = new Error(
    sanitizeLogText(error instanceof Error ? error.message : String(error)),
  ) as LoggableError;
  if (error instanceof Error) {
    clean.name = sanitizeLogText(error.name);
    if (error.stack) clean.stack = sanitizeLogText(error.stack);
  }
  if (typeof error === 'object' && error !== null) {
    const source = error as Record<string, unknown>;
    for (const field of LOG_STRING_FIELDS) {
      const value = source[field];
      if (typeof value === 'string') clean[field] = sanitizeLogText(value);
    }
    if (typeof source.statusCode === 'number') {
      const statusCode = Number(sanitizeLogText(String(source.statusCode)));
      if (Number.isFinite(statusCode)) clean.statusCode = statusCode;
    }
  }
  return clean;
}

/**
 * Common internal server error response.
 *
 * Sebelum menjawab 500, error database yang bisa dijelaskan (pelanggaran foreign
 * key / nilai unik / isian wajib) diterjemahkan lebih dulu menjadi 4xx dengan
 * pesan yang menyebut penyebabnya — lihat `utils/dbErrorMessages.ts`. Tanpa
 * langkah ini, penolakan database yang wajar (mis. "kaleng masih tercatat di
 * draft penugasan") tampil sebagai "Terjadi kesalahan server" yang menyesatkan.
 *
 * Detail mesin (kode Postgres, nama constraint) TIDAK ikut ke respons — hanya
 * ke log — supaya nama tabel tidak bocor ke klien. Yang di-log adalah salinan
 * yang sudah dibersihkan dari CR/LF (`toLoggableError`), supaya nilai dari
 * pengguna di dalam pesan error tidak bisa menyuntikkan baris log palsu.
 */
export function sendInternalError(reply: FastifyReply, error?: unknown, logger?: { error: (error: unknown) => void }) {
  if (error) {
    const loggable = toLoggableError(error);
    if (logger) {
      logger.error(loggable);
    } else {
      console.error(loggable);
    }
  }

  const translated = translateDatabaseError(error);
  if (translated) {
    return sendError(reply, translated.statusCode, translated.code, translated.message);
  }

  return sendError(reply, 500, 'INTERNAL_ERROR', 'Terjadi kesalahan server');
}
