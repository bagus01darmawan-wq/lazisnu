import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { authorize } from '../../middleware/auth';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import { isAppError } from '../../utils/AppError';
import { insertActivityLog } from '../../services/auditLogService';
import { purgeSignatureFile } from '../../services/cosign';
import { purgeSignatureSchema } from './schemas';
import { db } from '../../config/database';
import * as schema from '../../database/schema';

function parseSignatureSubmission(key: string): { tier: 'ppk' | 'branch'; submissionId: string } | null {
  const parts = key.split('/');
  if (parts.length < 4 || parts[0] !== 'signatures') return null;
  const tier = parts[1];
  const submissionId = parts[2];
  if ((tier !== 'ppk' && tier !== 'branch') || !submissionId) return null;
  return { tier, submissionId };
}

async function resolveSignatureDistrictId(
  parsed: { tier: 'ppk' | 'branch'; submissionId: string },
): Promise<string | null> {
  if (parsed.tier === 'ppk') {
    const rows = await db
      .select({ districtId: schema.branches.districtId })
      .from(schema.ppkSubmissions)
      .innerJoin(schema.branches, eq(schema.ppkSubmissions.branchId, schema.branches.id))
      .where(eq(schema.ppkSubmissions.id, parsed.submissionId))
      .limit(1);
    return rows[0]?.districtId ?? null;
  }
  const rows = await db
    .select({ districtId: schema.branchSubmissions.districtId })
    .from(schema.branchSubmissions)
    .where(eq(schema.branchSubmissions.id, parsed.submissionId))
    .limit(1);
  return rows[0]?.districtId ?? null;
}

// C1-T5 (UU 27/2022): hapus coretan TTD — Admin MWC beralasan + audit.
// Hanya key signatures/… (PDF tak bisa dihapus jalur ini). Catatan: arsip
// hash tetap untuk verifikasi; PDF lama tak bisa di-render ulang identik.
export async function signaturesRoutes(fastify: FastifyInstance) {
  fastify.delete(
    '/signatures',
    { preHandler: [authorize('ADMIN_KECAMATAN')] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const body = purgeSignatureSchema.parse(request.body);
        const user = request.currentUser!;
        const parsed = parseSignatureSubmission(body.key);
        if (!parsed) {
          return sendError(reply, 400, 'VALIDATION_ERROR', 'Key tanda tangan tidak valid');
        }
        const districtId = await resolveSignatureDistrictId(parsed);
        if (!districtId) {
          return sendError(reply, 404, 'NOT_FOUND', 'Dokumen tanda tangan tidak ditemukan');
        }
        if (!user.districtId || districtId !== user.districtId) {
          return sendError(reply, 403, 'FORBIDDEN', 'Tanda tangan bukan milik kecamatan Anda');
        }
        const deleted = await purgeSignatureFile(body.key);
        try {
          await insertActivityLog({
            userId: user.userId,
            officerId: null,
            actionType: 'SIGNATURE_PURGED',
            entityType: 'signature_file',
            entityId: null,
            oldData: { key: body.key },
            newData: { reason: body.reason, deleted },
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'] || null,
          });
        } catch {
          // Audit tidak boleh menggagalkan hapus yang sah.
        }
        return sendSuccess(reply, { key: body.key, deleted });
      } catch (error: unknown) {
        if (isAppError(error)) {
          return sendError(reply, error.statusCode, error.code, error.message, error.details);
        }
        if (error instanceof z.ZodError) {
          return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
        }
        return sendInternalError(reply, error, fastify.log);
      }
    },
  );
}
