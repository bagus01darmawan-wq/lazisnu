jest.mock('../../config/env', () => ({ config: {} }));
import { deliveryStatus } from '../gatewayDeliveryStatus';

test('only a WhatsApp receipt establishes delivery or reading', () => {
  expect(deliveryStatus({ id: 'a', status: 'submitted' })).toBe('submitted');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'server' })).toBe('server');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'rejected' })).toBe('rejected');
  expect(deliveryStatus({ id: 'a', status: 'waiting_retry', receipt: 'rejected' })).toBe('unknown');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'delivered' })).toBe('delivered');
  expect(deliveryStatus({ id: 'a', status: 'submitted', receipt: 'read' })).toBe('read');
  expect(deliveryStatus({ id: 'a', status: 'unknown' })).toBe('unknown');
  expect(deliveryStatus({ id: 'a', status: 'waiting_event' })).toBe('waiting');
  expect(deliveryStatus({ id: 'a', status: 'waiting_event', unknown: true })).toBe('unknown');
});

test('late receipt is stronger evidence than expiry or cancellation', () => {
  expect(deliveryStatus({ id: 'a', status: 'expired', receipt: 'delivered' })).toBe('delivered');
  expect(deliveryStatus({ id: 'a', status: 'cancelled', receipt: 'read' })).toBe('read');
  expect(deliveryStatus({ id: 'a', status: 'expired' })).toBe('expired');
});
