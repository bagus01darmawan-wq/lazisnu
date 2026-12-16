import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { config, corsOrigins, isProduction } from './config/env';
import { authRoutes } from './routes/auth';
import { mobileRoutes } from './routes/mobile';
import { versionRoutes } from './routes/mobile/version';
import adminRoutes from './routes/admin';
import { bendaharaRoutes } from './routes/bendahara';
import { schedulerRoutes } from './routes/scheduler';
import { healthRoutes } from './routes/health';
import { whatsappGatewayDirectoryRoutes } from './routes/whatsappGatewayDirectory';
import { verifyRoutes } from './routes/verify';
import { metricsRoutes } from './routes/metrics';
import { httpRequestDurationMs, httpRequestsTotal } from './routes/metrics';
import { correlationIdHook } from './middleware/correlationId';
import { auditLogger } from './middleware/audit-logger';
import { createSystemBreaker } from './utils/systemBreaker';
import { initRollbar, captureError } from './config/rollbar';
import { isAppError } from './utils/AppError';
import { isJwtErrorLike } from './utils/error-guards';
import { translateDatabaseError } from './utils/dbErrorMessages';
import { z } from 'zod';

export async function buildApp() {
  // Inisialisasi Rollbar (no-op jika ROLLBAR_ACCESS_TOKEN tidak diset)
  initRollbar();

  const server = Fastify({
    // Hanya percaya header X-Forwarded-For bila koneksi datang dari jaringan
    // Docker internal (172.18.0.0/16 = lazisnu_default, tempat nginx berada).
    //
    // Kenapa bukan `trustProxy: 1`: produksi dijalankan docker-compose.blue-green.yml
    // yang mempublikasikan backend ke 127.0.0.1, sehingga `1` juga akan mempercayai
    // header karangan dari koneksi lokal VM.
    // Kenapa bukan IP nginx tunggal (/32): alamat container diberikan Docker secara
    // dinamis — kalau nginx dibuat ulang dan alamatnya berubah, /32 diam-diam berhenti
    // bekerja. CIDR tahan terhadap perubahan itu.
    //
    // Sifat gagal-aman: bila CIDR salah, req.ip kembali menjadi alamat nginx — yaitu
    // perilaku sebelum perbaikan, bukan lebih buruk.
    // Rincian & bukti: docs/rencana-perbaikan-trustproxy-2026-11-01.md (D1, tahap 2).
    trustProxy: '172.18.0.0/16',
    logger: {
      level: config.NODE_ENV === 'production' ? 'info' : 'debug',
      redact: {
        paths: ['req.headers.authorization', 'body.password', 'body.otp'],
        censor: '[REDACTED]'
      }
    },
  });

  // Paling awal: correlation ID untuk semua request
  server.addHook('onRequest', correlationIdHook);

  // Sebagian klien mobile memasang `Content-Type: application/json` pada POST
  // tanpa body. Parser bawaan Fastify menolak body kosong dengan
  // FST_ERR_CTP_EMPTY_JSON_BODY (HTTP 400) sehingga endpoint yang tidak
  // membutuhkan body — POST /mobile/cans/:canId/ensure-assignment dan
  // POST /mobile/periods/complete — gagal sebelum handler dijalankan.
  // Body kosong diperlakukan sebagai {} dan JSON yang rusak tetap 400.
  server.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_request, body, done) => {
      const raw = typeof body === 'string' ? body.trim() : '';
      if (!raw) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(raw));
      } catch (err) {
        const parseError = err as Error & { statusCode?: number };
        parseError.statusCode = 400;
        done(parseError, undefined);
      }
    },
  );

  // Plugins
  await server.register(cors, {
    origin: isProduction ? corsOrigins : true,
    credentials: true,
    // EKSPLISIT: @fastify/cors 11 (bump PR #67) mengganti default methods
    // dari "GET,HEAD,PUT,PATCH,POST,DELETE" menjadi "GET,HEAD,POST" — tanpa
    // baris ini semua PUT/PATCH/DELETE dari web dashboard gagal preflight
    // CORS dan axios melaporkan "Network Error" (staging kena 6 Sep 2026,
    // produksi lolos hanya karena image rilisnya masih cors 9).
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
  });

  await server.register(jwt, {
    secret: config.JWT_ACCESS_SECRET,
    sign: { expiresIn: config.JWT_EXPIRES_IN },
    // KUNCI: wajibkan HS256 saat memverifikasi. Tanpa ini, penyerang bisa
    // mengirim token yang mengeklaim algoritma lain (algorithm confusion).
    // PERHATIAN: nama opsi yang dipakai fast-jwt@4.0.5 adalah `algorithms`.
    // Menulis `allowedAlgorithms` akan DIABAIKAN tanpa peringatan — pengamanan
    // terlihat ada, tetapi diam-diam tidak berfungsi. Jangan diganti.
    verify: { algorithms: ['HS256'] },
  });

  // Batas per-IP — D3 rencana trustProxy (keputusan 2 Nov 2026): 100 → 200
  // permintaan/menit. Dasar angka: puncak sah per IP yang pernah terukur
  // 58/menit × 3 ≈ 175, dan jangan sampai satu IP menyerap >30% beban puncak
  // sistem (~660/menit). Kuncinya request.ip = alamat klien nyata (trustProxy
  // CIDR, tahap 2). Limiter login dan rute auth lain punya penghitung
  // per-rute sendiri (5/menit, 3/menit, dst.) dan TIDAK berubah di sini.
  await server.register(rateLimit, {
    max: 200,
    timeWindow: '1 minute',
    errorResponseBuilder: (request, context) => {
      return {
        success: false,
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Terlalu banyak permintaan, silakan coba lagi nanti',
        }
      };
    }
  });

  // Pemutus arus sistem — D3: 3.000/menit untuk seluruh proses, jaring
  // pengaman di atas batas per-IP (50 petugas menyinkron bersamaan ≈
  // 2.900/menit — tidak boleh terpotong). Didaftarkan SETELAH plugin
  // rate-limit: keduanya onRequest, jadi permintaan yang sudah ditolak
  // per-IP berhenti di hook rate-limit dan tidak menggerus jatah global.
  server.addHook('onRequest', createSystemBreaker({ max: 3000, windowMs: 60_000 }));

  if (config.NODE_ENV !== 'production' && config.NODE_ENV !== 'test') {
    await server.register(swagger, {
      openapi: {
        info: {
          title: 'Lazisnu Collector API',
          version: '1.0.0',
          description: 'API Documentation for Lazisnu Collector App',
        },
        servers: [{ url: config.API_BASE_URL }],
        components: {
          securitySchemes: {
            bearerAuth: {
              type: 'http',
              scheme: 'bearer',
            },
          },
        },
      },
    });

    await server.register(swaggerUi, {
      routePrefix: '/docs',
    });
  }

  server.addHook('onResponse', auditLogger);

  // Hook terpisah untuk HTTP metrics — observe Histogram & inc Counter.
  // Dipisah dari auditLogger agar concerns tetap single-responsibility.
  // routeOptions.url berisi TEMPLATE (mis. /v1/users/:id) bukan instance
  // (mis. /v1/users/123) untuk mencegah cardinality explosion.
  server.addHook('onResponse', async (request, reply) => {
    const route =
      (request.routeOptions?.url as string | undefined) ?? 'unmatched';
    const labels = {
      method: request.method,
      route,
      statusCode: String(reply.statusCode),
    };
    httpRequestDurationMs.labels(labels).observe(reply.elapsedTime);
    httpRequestsTotal.labels(labels).inc();
  });

  // Error handler — satu pintu final untuk semua error
  server.setErrorHandler((error, request, reply) => {
    // Log internal detail
    if (process.env.NODE_ENV === 'test') {
      process.stderr.write(`[TEST] Error: ${error instanceof Error ? error.stack || error.message : String(error)}\n`);
    } else {
      server.log.error({ err: error, requestId: request.id }, 'Unhandled error');
    }

    // 1. AppError domain error — kirim code + message
    if (isAppError(error)) {
      (reply as any)._auditCode = error.code;
      return reply.status(error.statusCode).send({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined && { details: error.details }),
        },
      });
    }

    // 2. Zod validation error
    if (error instanceof z.ZodError) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Input tidak valid',
          details: error.issues,
        },
      });
    }

    // 3. Fastify schema validation
    // fastify 5: parameter error bertipe unknown — narrow manual ke FastifyError shape
    const fastifyError = error as { validation?: unknown };
    if (fastifyError.validation) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Input tidak valid',
          details: fastifyError.validation,
        },
      });
    }

    // 4. JSON body parsing error (SyntaxError dari Fastify body parser)
    if (error instanceof SyntaxError) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Body JSON tidak valid',
        },
      });
    }

    // 5. Rate limit error (from @fastify/rate-limit)
    // errorResponseBuilder di app.ts return plain object {success:false, error:{code:'TOO_MANY_REQUESTS',...}}
    // yang dilempar sebagai error. Object ini TIDAK punya statusCode, jadi
    // branch lama `error.statusCode === 429` tidak match dan jatuh ke fallback 500.
    // Fix: deteksi via `error.error.code === 'TOO_MANY_REQUESTS'` (object shape
    // dari errorResponseBuilder) ATAU `error.statusCode === 429` (default behavior
    // dari @fastify/rate-limit jika errorResponseBuilder tidak di-set).
    const errAny = error as unknown as Record<string, unknown>;
    const innerError = errAny.error as { code?: string } | undefined;
    const isRateLimit =
      errAny.statusCode === 429 ||
      innerError?.code === 'TOO_MANY_REQUESTS';
    if (isRateLimit) {
      return reply.status(429).send({
        success: false,
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Terlalu banyak permintaan, silakan coba lagi nanti',
        },
      });
    }

    // 6. JWT error
    if (isJwtErrorLike(error)) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Token tidak valid atau expired',
        },
      });
    }

    // 7. Pelanggaran aturan database yang bisa dijelaskan (foreign key, nilai
    //    unik, isian wajib). Ini bukan kegagalan server: permintaannya yang
    //    ditolak database, jadi jawab 4xx dengan pesan yang menyebut sebabnya.
    //    Error infrastruktur (koneksi, timeout) TIDAK ikut dipetakan dan tetap
    //    jatuh ke 500 di bawah.
    const dbError = translateDatabaseError(error);
    if (dbError) {
      captureError(error instanceof Error ? error : new Error(String(error)), {
        requestId: request.id,
        method: request.method,
        url: request.url,
        statusCode: dbError.statusCode,
        dbErrorCode: dbError.code,
      });
      return reply.status(dbError.statusCode).send({
        success: false,
        error: {
          code: dbError.code,
          message: dbError.message,
        },
      });
    }

    // 8. Unknown error — sanitize: log detail di server, response generik
    captureError(error instanceof Error ? error : new Error(String(error)), {
      requestId: request.id,
      method: request.method,
      url: request.url,
      statusCode: 500,
    });
    return reply.status(500).send({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Terjadi kesalahan server',
      },
    });
  });

  // Routes
  await server.register(healthRoutes);
  await server.register(metricsRoutes);
  await server.register(authRoutes, { prefix: '/v1/auth' });
  // Publik (tanpa auth): info rilis untuk fitur update-in-app Tingkat 1
  await server.register(versionRoutes, { prefix: '/v1/mobile' });
  // Publik (tanpa auth): verifikasi QR BA — hanya { valid }, tanpa bocor data.
  await server.register(verifyRoutes, { prefix: '/v1/verify' });
  await server.register(mobileRoutes, { prefix: '/v1/mobile' });
  await server.register(adminRoutes, { prefix: '/v1/admin' });
  await server.register(bendaharaRoutes, { prefix: '/v1/bendahara' });
  await server.register(schedulerRoutes, { prefix: '/v1/scheduler' });
  await server.register(whatsappGatewayDirectoryRoutes, { prefix: '/v1/internal/whatsapp-gateway' });

  return server;
}
