import Fastify from 'fastify';

jest.mock('../../config/env', () => ({
  config: {
    INTERNAL_API_KEY: 'internal-test-key-gw11',
    get WA_MONITOR_RETENTION_ENABLED() {
      return (globalThis as { __gw11RetentionEnabled?: string }).__gw11RetentionEnabled;
    },
  },
}));
jest.mock('../../config/database', () => ({ db: {} }));
jest.mock('../../services/collectionSubmission', () => ({
  getLatestCollectionCondition: () => require('drizzle-orm').sql`true`,
}));
const mockReconcile = jest.fn();
const mockSyncHistory = jest.fn();
const mockPurgeRetention = jest.fn();
const mockAuditLog = jest.fn();
jest.mock('../../services/whatsappReconciliation', () => ({
  reconcileMissingWhatsappNotifications: (...args: unknown[]) => mockReconcile(...args),
}));
jest.mock('../../services/waMonitorSync', () => ({
  syncMonitorHistory: (...args: unknown[]) => mockSyncHistory(...args),
}));
jest.mock('../../services/whatsappRetention', () => ({
  purgeExpiredWhatsappHistory: (...args: unknown[]) => mockPurgeRetention(...args),
}));
jest.mock('../../services/auditLogService', () => ({
  insertActivityLog: (...args: unknown[]) => mockAuditLog(...args),
}));

import { schedulerRoutes } from '../scheduler';

describe('scheduler retensi & rekonsiliasi WhatsApp (GW-11)', () => {
  beforeEach(() => {
    (globalThis as { __gw11RetentionEnabled?: string }).__gw11RetentionEnabled = 'true';
    jest.clearAllMocks();
    mockReconcile.mockResolvedValue({ candidates: 0, enqueued: 0, failed: 0, skippedInvalidPhone: 0, deferredCorrections: 0, dryRun: false });
    mockSyncHistory.mockResolvedValue({ configured: true, scanned: 0, saved: 0, missing: 0, failed: 0 });
    mockPurgeRetention.mockResolvedValue({ groups: 2, records: 3, dryRun: false });
    mockAuditLog.mockResolvedValue(undefined);
  });

  async function buildApp() {
    const app = Fastify({ logger: false });
    await app.register(schedulerRoutes, { prefix: '/v1/scheduler' });
    return app;
  }

  it('retensi-whatsapp menolak tanpa kunci internal dan mengaudit saat records > 0', async () => {
    const app = await buildApp();
    try {
      const forbidden = await app.inject({ method: 'POST', url: '/v1/scheduler/retensi-whatsapp', payload: {} });
      expect(forbidden.statusCode).toBe(403);
      expect(mockPurgeRetention).not.toHaveBeenCalled();
      expect(mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({ actionType: 'SCHEDULER_MISMATCH' }));
      mockAuditLog.mockClear();

      mockPurgeRetention.mockResolvedValueOnce({ groups: 1, records: 2, dryRun: true });
      const dry = await app.inject({
        method: 'POST',
        url: '/v1/scheduler/retensi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: { dry_run: true, limit: 50 },
      });
      expect(dry.statusCode).toBe(200);
      expect(dry.json().data).toEqual({ groups: 1, records: 2, dry_run: true });
      expect(mockPurgeRetention).toHaveBeenCalledWith({ dryRun: true, limit: 50 });
      expect(mockAuditLog).not.toHaveBeenCalled();

      mockPurgeRetention.mockResolvedValueOnce({ groups: 0, records: 0, dryRun: true });
      await app.inject({
        method: 'POST', url: '/v1/scheduler/retensi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: {},
      });
      expect(mockPurgeRetention).toHaveBeenLastCalledWith({ dryRun: true, limit: undefined });
      expect(mockAuditLog).not.toHaveBeenCalled();

      const live = await app.inject({
        method: 'POST',
        url: '/v1/scheduler/retensi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: { dry_run: false, limit: 25 },
      });
      expect(live.statusCode).toBe(200);
      expect(live.json().data).toEqual({ groups: 2, records: 3, dry_run: false });
      expect(mockPurgeRetention).toHaveBeenCalledWith({ dryRun: false, limit: 25 });
      expect(mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
        actionType: 'SCHEDULER_WHATSAPP_RETENTION',
        newData: { groups: 2, records: 3, dryRun: false },
      }));
    } finally {
      await app.close();
    }
  });

  it('penghapusan ditolak saat saklar retensi belum diaktifkan, tetapi dry-run tetap berjalan', async () => {
    (globalThis as { __gw11RetentionEnabled?: string }).__gw11RetentionEnabled = 'false';
    const app = await buildApp();
    try {
      const disabled = await app.inject({
        method: 'POST', url: '/v1/scheduler/retensi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: { dry_run: false },
      });
      expect(disabled.statusCode).toBe(503);
      expect(disabled.json().error.code).toBe('WA_RETENTION_DISABLED');
      expect(mockPurgeRetention).not.toHaveBeenCalled();

      const dry = await app.inject({
        method: 'POST', url: '/v1/scheduler/retensi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: {},
      });
      expect(dry.statusCode).toBe(200);
      expect(mockPurgeRetention).toHaveBeenCalledWith({ dryRun: true, limit: undefined });

      mockPurgeRetention.mockClear();
      const reconcile = await app.inject({
        method: 'POST', url: '/v1/scheduler/rekonsiliasi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: {},
      });
      expect(reconcile.statusCode).toBe(200);
      expect(reconcile.json().data.whatsapp_retention).toBeNull();
      expect(mockPurgeRetention).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('rekonsiliasi-whatsapp menjalankan retensi pada jalan normal dan melewatinya saat dry_run', async () => {
    const app = await buildApp();
    try {
      mockReconcile.mockResolvedValueOnce({ candidates: 0, enqueued: 0, failed: 0, skippedInvalidPhone: 0, deferredCorrections: 0, dryRun: true });
      const dry = await app.inject({
        method: 'POST',
        url: '/v1/scheduler/rekonsiliasi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: { dry_run: true },
      });
      expect(dry.statusCode).toBe(200);
      expect(dry.json().data.whatsapp_retention).toBeNull();
      expect(mockPurgeRetention).not.toHaveBeenCalled();

      const live = await app.inject({
        method: 'POST',
        url: '/v1/scheduler/rekonsiliasi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: {},
      });
      expect(live.statusCode).toBe(200);
      expect(live.json().data.whatsapp_retention).toEqual({ groups: 2, records: 3, dry_run: false });
      expect(mockPurgeRetention).toHaveBeenCalledTimes(1);
      expect(mockAuditLog).toHaveBeenCalledWith(expect.objectContaining({
        actionType: 'SCHEDULER_WHATSAPP_RETENTION',
      }));

      // Kegagalan retensi tidak menggagalkan respons rekonsiliasi utama.
      mockPurgeRetention.mockRejectedValueOnce(new Error('retention failed'));
      const resilient = await app.inject({
        method: 'POST',
        url: '/v1/scheduler/rekonsiliasi-whatsapp',
        headers: { 'x-internal-api-key': 'internal-test-key-gw11' },
        payload: {},
      });
      expect(resilient.statusCode).toBe(200);
      expect(resilient.json().data.whatsapp_retention).toBeNull();
    } finally {
      await app.close();
    }
  });

  it('endpoint generate-tasks sudah ditutup dan prepare-draft tetap terdaftar (D-29)', async () => {
    const app = await buildApp();
    try {
      const routes = app.printRoutes();
      expect(routes).not.toContain('generate-tasks');
      expect(routes).toContain('prepare-draft');

      const closed = await app.inject({
        method: 'POST',
        url: '/v1/scheduler/generate-tasks',
        payload: { year: 2026, month: 12 },
      });
      expect(closed.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
