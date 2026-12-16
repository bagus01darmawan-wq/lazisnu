import fastify from 'fastify';
import { db } from '../../config/database';
import { submitCollection } from '../../services/collectionSubmission';
import { sendWhatsAppNotification } from '../../services/whatsapp';
import { collectionsRoutes } from '../mobile/collections';

const mockTransactionState = { completed: false };

jest.mock('../../config/database', () => ({
  db: {
    query: { collections: { findFirst: jest.fn() } },
    transaction: jest.fn(async (callback) => {
      const result = await callback({});
      mockTransactionState.completed = true;
      return result;
    }),
  },
}));
jest.mock('../../config/logger', () => ({ logger: { error: jest.fn() } }));
jest.mock('../../services/whatsapp', () => ({ sendWhatsAppNotification: jest.fn() }));
jest.mock('../../services/gatewayDeliveryStatus', () => ({ cancelGatewayBranchJob: jest.fn() }));
jest.mock('../../services/conditionProposalService', () => ({ evaluateEmptyStreakForCan: jest.fn() }));
jest.mock('../../services/collectionSubmission', () => ({
  ...jest.requireActual('../../services/collectionSubmission'),
  getLatestCollectionCondition: jest.fn(),
  validateAssignmentForSubmit: jest.fn(async () => ({ periodYear: 2026, periodMonth: 12 })),
  submitCollection: jest.fn(async () => ({ id: 'collection-fixture' })),
}));

describe('POST /mobile/collections confirmation', () => {
  const payload = {
    assignment_id: '00000000-0000-4000-8000-000000000001',
    can_id: '00000000-0000-4000-8000-000000000002',
    nominal: 1000,
    collected_at: '2026-12-10T00:00:00.000Z',
    offline_id: 'offline-fixture',
    physical_condition: 'BAIK',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockTransactionState.completed = false;
  });

  it.each([false, true])('reports success only if the committed row is visible (visible = %s)', async (visible) => {
    const findFirst = db.query.collections.findFirst as jest.Mock;
    findFirst.mockResolvedValueOnce(undefined) // offline_id has not been used yet.
      .mockImplementationOnce(async () => {
        // A lookup inside the transaction would not confirm persistence.
        expect(mockTransactionState.completed).toBe(true);
        return visible ? {
          id: 'collection-fixture',
          recipientPhoneSnapshot: '628111111111',
          recipientNameSnapshot: 'Nama Uji',
          can: { branchId: 'branch-fixture' },
        } : undefined;
      });

    const app = fastify();
    app.addHook('preHandler', async (request) => {
      request.currentUser = { userId: 'user-fixture', officerId: 'officer-fixture', role: 'PETUGAS' };
    });
    app.register(collectionsRoutes, { prefix: '/mobile' });

    try {
      const reply = await app.inject({ method: 'POST', url: '/mobile/collections', payload });
      expect(submitCollection).toHaveBeenCalledTimes(1);
      expect(db.query.collections.findFirst).toHaveBeenCalledTimes(2);
      if (visible) {
        expect(reply.statusCode).toBe(201);
        expect(reply.json()).toMatchObject({
          success: true, data: { id: 'collection-fixture', sync_status: 'COMPLETED', whatsapp_status: 'ENQUEUED' },
        });
        expect(sendWhatsAppNotification).toHaveBeenCalledTimes(1);
      } else {
        expect(reply.statusCode).toBe(500);
        expect(reply.json()).toMatchObject({ success: false, error: { code: 'INTERNAL_ERROR' } });
        expect(sendWhatsAppNotification).not.toHaveBeenCalled();
      }
    } finally {
      await app.close();
    }
  });
});
