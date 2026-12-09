import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';

let mockDatabase: any;
jest.mock('../../config/database', () => ({
  db: new Proxy({}, {
    get(_target, key) {
      const value = mockDatabase[key];
      return typeof value === 'function' ? value.bind(mockDatabase) : value;
    },
  }),
}));
jest.mock('../../config/env', () => ({ config: {} }));
import { persistMonitorSnapshot } from '../../services/waMonitorSnapshot';
import type { GatewayJobSnapshot } from '../../services/gatewayDeliveryStatus';

let enabled = false;
try {
  const url = new URL(process.env.DATABASE_URL ?? '');
  enabled = process.env.CI === 'true' && process.env.NODE_ENV === 'test'
    && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
    && url.pathname === '/lazisnu_test';
} catch { enabled = false; }
const suite = enabled ? describe : describe.skip;

suite('penyimpanan riwayat bersamaan pada PostgreSQL terisolasi', () => {
  it('mempertahankan kedua percobaan dan bukti terkuat pada transaksi paralel', async () => {
    // Only the freshly generated test schema is created and removed. No data
    // in public or any existing schema is touched.
    const schemaName = `gw11_${randomUUID().replace(/-/g, '')}`;
    const admin = postgres(process.env.DATABASE_URL!, { max: 1 });
    let created = false;
    let client: ReturnType<typeof postgres> | undefined;
    try {
      await admin.unsafe(`create schema "${schemaName}"`);
      created = true;
      await admin.unsafe(`create table "${schemaName}".notifications (
        id uuid primary key, collection_id uuid, message_template text, created_at timestamp not null default now(),
        gateway_branch_id uuid not null, gateway_request_id uuid not null,
        gateway_delivery_status varchar(32), gateway_terminal_status varchar(16),
        gateway_had_unknown boolean not null default false, gateway_late_submitted boolean not null default false,
        gateway_attempts jsonb not null default '[]', gateway_checked_at timestamp,
        status varchar(20) not null default 'PENDING'
      )`);
      await admin.unsafe(`insert into "${schemaName}".notifications (id, gateway_branch_id, gateway_request_id)
        values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001')`);
      client = postgres(process.env.DATABASE_URL!, { max: 4, connection: { search_path: schemaName } });
      mockDatabase = drizzle(client);
      const identity = {
        id: '10000000-0000-4000-8000-000000000001',
        branchId: '20000000-0000-4000-8000-000000000001',
        requestId: '30000000-0000-4000-8000-000000000001',
      };
      const first: GatewayJobSnapshot = {
        status: 'unknown', terminalStatus: null, hadUnknown: true, lateSubmitted: false,
        attempts: [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', started: 100, result: 'unknown' }],
      };
      const second: GatewayJobSnapshot = {
        status: 'delivered', terminalStatus: 'expired', hadUnknown: false, lateSubmitted: true,
        attempts: [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', started: 200, result: 'unknown', late: 'submitted', receipt: 'delivered' }],
      };
      await Promise.all(Array.from({ length: 12 }, (_, index) =>
        persistMonitorSnapshot(identity, index % 2 ? first : second, new Date('2026-12-09T00:00:00Z'))));
      const rows = await admin.unsafe<{ gateway_delivery_status: string; gateway_terminal_status: string; gateway_had_unknown: boolean; gateway_late_submitted: boolean; gateway_attempts: Array<{ id: string }> }[]>(
        `select gateway_delivery_status, gateway_terminal_status, gateway_had_unknown, gateway_late_submitted, gateway_attempts
         from "${schemaName}".notifications`,
      );
      expect(rows[0].gateway_delivery_status).toBe('delivered');
      expect(rows[0].gateway_terminal_status).toBe('expired');
      expect(rows[0].gateway_had_unknown).toBe(true);
      expect(rows[0].gateway_late_submitted).toBe(true);
      expect(rows[0].gateway_attempts.map((attempt) => attempt.id)).toEqual([
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      ]);
    } finally {
      if (client) await client.end();
      if (created) await admin.unsafe(`drop schema "${schemaName}" cascade`);
      await admin.end();
    }
  });
});
