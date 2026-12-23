import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { authorize } from '../../middleware/auth';
import { sendSuccess, sendError, sendInternalError } from '../../utils/response';
import { getPaginationParams, formatPaginatedResponse } from '../../utils/pagination';
import { createCanSchema, updateCanSchema } from './schemas';
import { z } from 'zod';
import { AppError } from '../../utils/AppError';
import * as canService from '../../services/canService';
import * as regionCardService from '../../services/regionCardService';
import { generateSingleQRPDF, generateBatchQRPDF, generateQrPreviewDataUrl } from '../../services/qrPdfService';
import { db } from '../../config/database';
import * as schema from '../../database/schema';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getSignedDownloadUrl } from '../../services/r2';
import { insertActivityLog } from '../../services/auditLogService';
import { resolveDisplayPeriod } from '../../services/periodState';
import { currentOperationalPeriod } from '../../utils/operationalTimeZone';

const rantingOrKec = { preHandler: [authorize('ADMIN_RANTING', 'ADMIN_KECAMATAN')] };

export async function cansRoutes(fastify: FastifyInstance) {
  fastify.get('/cans', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const query = request.query as { page?: string; limit?: string; search?: string; status?: string; branch_id?: string; dukuh_id?: string };
      const { page, limit, offset } = getPaginationParams(query);
      const display = (await resolveDisplayPeriod(user)) ?? currentOperationalPeriod();

      const { cans, total } = await canService.getCans({
        page, limit, offset, search: query.search, status: query.status, branch_id: query.branch_id, dukuh_id: query.dukuh_id,
        period: { year: display.year, month: display.month },
      }, user);

      return sendSuccess(reply, formatPaginatedResponse(cans, total, page, limit, 'cans'));
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  // Ringkasan per wilayah untuk layer kartu. Static segment didahulukan atas
  // `/cans/:id` oleh router Fastify, jadi path ini tidak tertangkap param.
  fastify.get('/cans/region-cards', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const query = request.query as { year?: string; month?: string };
      const cards = await regionCardService.getCanRegionCards(user, query);
      return sendSuccess(reply, cards);
    } catch (error) {
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.post('/cans', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const body = createCanSchema.parse(request.body);

      const newCan = await canService.createCan(body, user);

      request.auditContext = { newData: newCan };
      return sendSuccess(reply, newCan, 201);
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      }
      if (error instanceof AppError) {
         return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.get('/cans/:id', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const user = request.currentUser!;
      
      const can = await canService.getCanDetail(id, user);

      return sendSuccess(reply, can);
    } catch (error) {
      if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.put('/cans/:id', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const body = updateCanSchema.parse(request.body);
      const user = request.currentUser!;

      const marksReturned =
        body.condition === 'DIKEMBALIKAN'
        || body.lifecycle_status === 'DIKEMBALIKAN'
        || body.is_active === false;
      if (marksReturned && body.physical_returned !== true) {
        return sendError(
          reply,
          400,
          'PHYSICAL_RETURN_REQUIRED',
          'Konfirmasi bahwa kaleng fisik sudah dikembalikan wajib dicentang',
        );
      }

      const { can, oldData } = await canService.updateCan(id, body, user);

      request.auditContext = {
        oldData,
        newData: can
      };
      return sendSuccess(reply, can);
    } catch (error) {
       if (error instanceof z.ZodError) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Input tidak valid', error.issues);
      }
       if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.delete('/cans/:id', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const user = request.currentUser!;
      const { permanent, physical_returned, period_year, period_month } = request.query as {
        permanent?: string;
        physical_returned?: string;
        period_year?: string;
        period_month?: string;
      };
      if (permanent !== 'true' && physical_returned !== 'true') {
        return sendError(
          reply,
          400,
          'PHYSICAL_RETURN_REQUIRED',
          'Konfirmasi bahwa kaleng fisik sudah dikembalikan wajib dicentang',
        );
      }
      const attribution = canService.normalizeTaskPeriodAttribution(period_year, period_month);

      const { deleted, oldData, newData } = await canService.deleteCan(
        id,
        permanent === 'true',
        user,
        attribution,
      );

      request.auditContext = {
        oldData,
        newData: deleted ? null : newData
      };
      
      return sendSuccess(reply, null);
    } catch (error) {
      if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.post('/cans/:id/generate-qr', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const user = request.currentUser!;
      const can = await db.query.cans.findFirst({
        where: eq(schema.cans.id, id),
        columns: { id: true, branchId: true },
      });
      if (!can) throw new AppError('COLLECTION_NOT_FOUND', 'Kaleng tidak ditemukan', 404);
      await canService.assertCanAccess(user, can);

      const result = await generateSingleQRPDF(id);

      return sendSuccess(reply, result);
    } catch (error) {
      if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.post('/cans/bulk', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const { branch_id, items } = request.body as {
        branch_id: string;
        items: Array<{
          owner_name: string;
          owner_whatsapp: string;
          dukuh_id?: string;
          rt?: string;
          rw?: string;
          qr_code?: string;
        }>
      };

      if (!branch_id) return sendError(reply, 400, 'MISSING_BRANCH', 'ID Ranting wajib disertakan');
      if (!items || !Array.isArray(items) || items.length === 0) {
        return sendError(reply, 400, 'INVALID_ITEMS', 'Data kaleng kosong');
      }

      if (items.some(item => item && Object.prototype.hasOwnProperty.call(item, 'owner_phone'))) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Gunakan owner_whatsapp; owner_phone tidak lagi didukung');
      }

      const inserted = await canService.createBulkCans(branch_id, items, user);

      request.auditContext = { newData: inserted };
      return sendSuccess(reply, { count: inserted.length });
    } catch (error) {
      if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.post('/cans/bulk-delete', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const { ids, permanent, physical_returned, period_year, period_month } = request.body as {
        ids: string[];
        permanent?: boolean;
        physical_returned?: boolean;
        period_year?: number;
        period_month?: number;
      };

      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return sendError(reply, 400, 'INVALID_IDS', 'Daftar ID tidak boleh kosong');
      }
      if (!permanent && physical_returned !== true) {
        return sendError(
          reply,
          400,
          'PHYSICAL_RETURN_REQUIRED',
          'Konfirmasi bahwa kaleng fisik sudah dikembalikan wajib dicentang',
        );
      }

      const attribution = canService.normalizeTaskPeriodAttribution(period_year, period_month);
      const result = await canService.deleteBulkCans(ids, permanent || false, user, attribution);

      return sendSuccess(reply, result);
    } catch (error) {
      if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  fastify.post('/cans/bulk-generate-qr', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const user = request.currentUser!;
      const { ids } = request.body as { ids: string[] };

      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return sendError(reply, 400, 'INVALID_IDS', 'Daftar ID kaleng tidak boleh kosong');
      }

      if (ids.length > 500) {
        return sendError(reply, 400, 'PAYLOAD_TOO_LARGE', 'Maksimal 500 kaleng per request. Silakan batch request Anda agar tidak menyebabkan server timeout.');
      }

      // First retrieve the cans data

      const cans = await db.query.cans.findMany({
        where: inArray(schema.cans.id, ids),
        with: { branch: { columns: { code: true, districtId: true } }, dukuhDetails: { columns: { name: true } } },
      });

      if (cans.length === 0) {
        return sendError(reply, 404, 'NOT_FOUND', 'Kaleng tidak ditemukan');
      }

      // Check role access
      if (user.role === 'ADMIN_RANTING') {
        const unauthorized = cans.some(c => c.branchId !== user.branchId);
        if (unauthorized) return sendError(reply, 403, 'FORBIDDEN', 'Beberapa kaleng bukan milik ranting Anda');
      } else if (user.role === 'ADMIN_KECAMATAN') {
        const unauthorized = cans.some(c => c.branch?.districtId !== user.districtId);
        if (unauthorized) return sendError(reply, 403, 'FORBIDDEN', 'Beberapa kaleng bukan milik kecamatan Anda');
      }

      const mappedCans = cans.map(c => ({
        qrCode: c.qrCode,
        ownerName: c.ownerName,
        dukuhName: c.dukuhDetails?.name || c.dukuh,
        rt: c.rt,
        rw: c.rw
      }));

      const branchCode = cans[0].branch?.code || 'XX';
      
      const { pdfBuffer, r2Key } = await generateBatchQRPDF(mappedCans, branchCode);

      let printUrl = '';
      if (r2Key) {
        printUrl = await getSignedDownloadUrl(r2Key) || '';
      }

      if (!printUrl) {
        printUrl = `data:application/pdf;base64,${pdfBuffer.toString('base64')}`;
      }

      // Preview PNG per kaleng (on-demand, tidak disimpan ke R2) untuk carousel modal.
      const previews = await Promise.all(
        mappedCans
          .filter(c => c.qrCode)
          .map(async c => ({
            qr_code: c.qrCode as string,
            owner_name: c.ownerName,
            qr_image_url: await generateQrPreviewDataUrl(c.qrCode as string),
          }))
      );

      return sendSuccess(reply, {
        count: cans.length,
        print_url: printUrl,
        previews,
      });
    } catch (error) {
       if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message);
      }
      return sendInternalError(reply, error, fastify.log);
    }
  });

  /** POST /admin/cans/:id/return-receipt — konfirmasi penerimaan oleh admin. */
  fastify.post('/cans/:id/return-receipt', rantingOrKec, async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const { id } = request.params as { id: string };
      const user = request.currentUser!;
      const can = await db.query.cans.findFirst({
        where: eq(schema.cans.id, id),
        columns: { id: true, branchId: true },
      });
      if (!can) throw new AppError('COLLECTION_NOT_FOUND', 'Kaleng tidak ditemukan', 404);
      await canService.assertCanAccess(user, can);

      const [pending] = await db.query.canVisits.findMany({
        where: and(
          eq(schema.canVisits.canId, id),
          eq(schema.canVisits.outcome, 'DIKEMBALIKAN'),
          isNull(schema.canVisits.receivedAt),
        ),
        orderBy: [desc(schema.canVisits.visitedAt)],
        limit: 1,
      });
      if (!pending) return sendError(reply, 409, 'RETURN_NOT_PENDING', 'Tidak ada pengembalian yang menunggu penerimaan');

      const receivedAt = new Date();
      await db.transaction(async (tx) => {
        const updated = await tx.update(schema.canVisits).set({
          receivedAt,
          receivedBy: user.userId,
        }).where(and(
          eq(schema.canVisits.id, pending.id),
          isNull(schema.canVisits.receivedAt),
        )).returning({ id: schema.canVisits.id });
        if (updated.length !== 1) {
          throw new AppError('RETURN_NOT_PENDING', 'Tidak ada pengembalian yang menunggu penerimaan', 409);
        }
        await insertActivityLog({
          userId: user.userId,
          officerId: null,
          actionType: 'CAN_RETURN_RECEIVED',
          entityType: 'can',
          entityId: id,
          oldData: { visit_id: pending.id, received_at: null },
          newData: { visit_id: pending.id, received_at: receivedAt.toISOString() },
          ipAddress: 'admin-return-receipt',
          userAgent: null,
        }, tx);
      });

      return sendSuccess(reply, { can_id: id, visit_id: pending.id, received_at: receivedAt.toISOString() });
    } catch (error: unknown) {
      if (error instanceof AppError) return sendError(reply, error.statusCode, error.code, error.message);
      return sendInternalError(reply, error, fastify.log);
    }
  });
}
