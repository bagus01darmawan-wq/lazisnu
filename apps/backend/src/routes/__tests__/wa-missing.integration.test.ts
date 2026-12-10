import Fastify from 'fastify';
import { sql } from 'drizzle-orm';
import * as schema from '../../database/schema';
import type { JWTPayload } from '../../middleware/auth';

let mockDatabase: any;
jest.mock('../../config/database', () => ({
  db: new Proxy({}, {
    get(_target, key) {
      const value = mockDatabase[key];
      return typeof value === 'function' ? value.bind(mockDatabase) : value;
    },
  }),
}));
const mockSendNotification = jest.fn();
const mockGatewayJobs = jest.fn();
jest.mock('../../services/whatsapp', () => ({
  getWhatsAppQueue: jest.fn(),
  sendWhatsAppNotification: (...args: unknown[]) => mockSendNotification(...args),
}));
jest.mock('../../config/env', () => ({ config: {} }));
jest.mock('../../services/gatewayDeliveryStatus', () => {
  const actual = jest.requireActual('../../services/gatewayDeliveryStatus');
  return { ...actual, fetchGatewayBranchJobs: (...args: unknown[]) => mockGatewayJobs(...args) };
});
import { waRoutes } from '../admin/wa';
import { syncMonitorHistory } from '../../services/waMonitorSync';
import { createGatewayDirectoryRoutes, isRecipientEligible, syncGatewayHistoryBatch } from '../whatsappGatewayDirectory';

// CI uses its dedicated local database; all fixtures are temporary tables in
// one transaction. PGlite can be explicitly supplied for a local SQL check,
// but does not substitute for PostgreSQL/Redis concurrency testing.
const pglitePath = process.env.GW11_TEST_PGLITE_PATH;
let safeCiDatabase = false;
try {
  const url = new URL(process.env.DATABASE_URL ?? '');
  safeCiDatabase = process.env.CI === 'true' && process.env.NODE_ENV === 'test'
    && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
    && url.pathname === '/lazisnu_test';
} catch { safeCiDatabase = false; }
const safePglite = pglitePath === '/tmp/opencode/gw11-pglite/node_modules/@electric-sql/pglite';
const suite = safeCiDatabase || safePglite ? describe : describe.skip;

suite('transaksi tanpa catatan WA: SQL dan otorisasi wilayah', () => {
  it('memfilter wilayah dan status tanpa membuat atau mengirim tugas', async () => {
    let source: any;
    let close: () => Promise<void>;
    if (safePglite) {
      const { PGlite } = require(pglitePath!);
      const { drizzle } = require('drizzle-orm/pglite');
      const client = new PGlite();
      source = drizzle(client, { schema });
      close = () => client.close();
    } else {
      const actual = jest.requireActual('../../config/database') as typeof import('../../config/database');
      source = actual.db;
      close = actual.closeDbConnection;
    }
    try {
      await source.transaction(async (tx: any) => {
        mockDatabase = tx;
        await tx.execute(sql`create temporary table branches (
          id uuid primary key, district_id uuid, name text not null
        ) on commit drop`);
        await tx.execute(sql`create temporary table cans (
          id uuid primary key, branch_id uuid not null, owner_whatsapp text, owner_phone text, owner_name text not null
        ) on commit drop`);
        await tx.execute(sql`create temporary table collections (
          id uuid primary key, assignment_id uuid not null, can_id uuid not null,
          nominal bigint not null, collected_at timestamp not null, corrected_at timestamp,
          submitted_at timestamp, sync_status text not null, submit_sequence int not null,
          recipient_phone_snapshot text, recipient_name_snapshot text, created_at timestamp not null
        ) on commit drop`);
        await tx.execute(sql`create temporary table notifications (
          id uuid primary key, collection_id uuid, recipient_phone varchar(20) not null default '',
          recipient_name varchar(100), message_template varchar(50), message_content text not null default '',
          status varchar(20) not null default 'PENDING', sent_at timestamp, error_message text,
          wa_message_id varchar(100), gateway_request_id uuid, gateway_branch_id uuid,
          gateway_payload_hash varchar(64), gateway_delivery_status varchar(32), gateway_checked_at timestamp,
          gateway_terminal_status varchar(16), gateway_had_unknown boolean not null default false,
          gateway_late_submitted boolean not null default false, gateway_attempts jsonb not null default '[]',
          gateway_poll_attempted_at timestamp, created_at timestamp not null default (now() at time zone 'UTC'),
          updated_at timestamp not null default (now() at time zone 'UTC')
        ) on commit drop`);
        await tx.execute(sql`
          insert into branches values
          ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'A'),
          ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'B');
        `);
        await tx.execute(sql`
          insert into cans (id, branch_id, owner_whatsapp, owner_name) values
          ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '081234567890', 'Donatur A'),
          ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '081234567890', 'Donatur B');
        `);
        await tx.execute(sql`
          insert into collections values
          ('40000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 1000, (now() at time zone 'UTC'), null, (now() at time zone 'UTC'), 'COMPLETED', 1, '081234567890', 'A valid', (now() at time zone 'UTC')),
          ('40000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', 1000, (now() at time zone 'UTC'), null, (now() at time zone 'UTC'), 'COMPLETED', 1, '081234567890', 'B rahasia', (now() at time zone 'UTC')),
          ('40000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001', 1000, (now() at time zone 'UTC'), null, (now() at time zone 'UTC'), 'COMPLETED', 1, '', 'A kosong', (now() at time zone 'UTC')),
          ('40000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000001', 1000, (now() at time zone 'UTC'), null, (now() at time zone 'UTC'), 'COMPLETED', 1, '081234567890', 'A versi lama', (now() at time zone 'UTC')),
          ('40000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000001', 0, (now() at time zone 'UTC'), (now() at time zone 'UTC'), (now() at time zone 'UTC'), 'COMPLETED', 2, '081234567890', 'A koreksi nol', (now() at time zone 'UTC')),
          ('40000000-0000-4000-8000-000000000006', '50000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000001', 1000, (now() at time zone 'UTC'), null, (now() at time zone 'UTC'), 'COMPLETED', 1, '081234567890', 'A tercatat', (now() at time zone 'UTC')),
          ('40000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000007', '30000000-0000-4000-8000-000000000001', 1000, (now() at time zone 'UTC') - interval '4 months', null, (now() at time zone 'UTC') - interval '4 months', 'COMPLETED', 1, '081234567890', 'A riwayat lama', (now() at time zone 'UTC') - interval '4 months'),
          ('40000000-0000-4000-8000-000000000008', '50000000-0000-4000-8000-000000000008', '30000000-0000-4000-8000-000000000002', 1000, (now() at time zone 'UTC'), null, (now() at time zone 'UTC'), 'COMPLETED', 1, '081234567890', 'B tercatat', (now() at time zone 'UTC')),
          ('40000000-0000-4000-8000-000000000009', '50000000-0000-4000-8000-000000000009', '30000000-0000-4000-8000-000000000001', 1000, (now() at time zone 'UTC'), null, (now() at time zone 'UTC'), 'COMPLETED', 1, '081234567890', 'Cabang tidak cocok', (now() at time zone 'UTC'));
        `);
        await tx.execute(sql`insert into notifications (id, collection_id, message_template, recipient_name, status, gateway_branch_id) values
          ('60000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000006', 'collection_receipt', 'Catatan A', 'SENT', null),
          ('60000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000008', 'collection_receipt', 'Catatan B', 'SENT', null),
          ('60000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000009', 'collection_receipt', 'Cabang tidak cocok', 'SENT', '10000000-0000-4000-8000-000000000002')`);

        let user: JWTPayload = { userId: 'uji', role: 'ADMIN_RANTING', branchId: '10000000-0000-4000-8000-000000000001' };
        const app = Fastify({ logger: false });
        app.addHook('preHandler', async (request) => { request.currentUser = user; });
        await app.register(waRoutes, { prefix: '/admin' });
        const directoryToken = 'A'.repeat(43);
        await app.register(createGatewayDirectoryRoutes({
          token: directoryToken, listBranches: async () => [], syncHistory: syncGatewayHistoryBatch,
        }), { prefix: '/internal/whatsapp-gateway' });
        try {
          const branchResponse = await app.inject({ method: 'GET', url: '/admin/wa/missing' });
          expect(branchResponse.statusCode).toBe(200);
          const records = branchResponse.json().data.records;
          expect(records).toHaveLength(3);
          expect(records.map((row: any) => row.reason).sort()).toEqual(['invalid_phone', 'no_record', 'zero_amount']);
          expect(branchResponse.body).not.toContain('B rahasia');
          expect(branchResponse.body).not.toContain('A versi lama');
          expect(branchResponse.body).not.toContain('A tercatat');
          expect(branchResponse.body).not.toContain('A riwayat lama');

          const logs = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
          expect(logs.statusCode).toBe(200);
          expect(logs.json().data.logs.map((row: any) => row.recipient_name)).toEqual(['Catatan A']);
          const summary = await app.inject({ method: 'GET', url: '/admin/wa/summary' });
          expect(summary.statusCode).toBe(200);
          expect(summary.json().data.summary.total).toBe(1);

          user = { userId: 'uji', role: 'ADMIN_KECAMATAN', districtId: '20000000-0000-4000-8000-000000000001' };
          const districtResponse = await app.inject({ method: 'GET', url: '/admin/wa/missing' });
          expect(districtResponse.statusCode).toBe(200);
          expect(districtResponse.json().data.records).toHaveLength(3);
          expect(districtResponse.body).not.toContain('B rahasia');
          const districtLogs = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
          expect(districtLogs.statusCode).toBe(200);
          expect(districtLogs.json().data.logs.map((row: any) => row.recipient_name)).toEqual(['Catatan A']);
          const districtSummary = await app.inject({ method: 'GET', url: '/admin/wa/summary' });
          expect(districtSummary.statusCode).toBe(200);
          expect(districtSummary.json().data.summary.total).toBe(1);
          const forbidden = await app.inject({ method: 'GET', url: '/admin/wa/missing?branch_id=10000000-0000-4000-8000-000000000002' });
          expect(forbidden.statusCode).toBe(403);
          user = { userId: 'uji', role: 'ADMIN_KECAMATAN' };
          expect((await app.inject({ method: 'GET', url: '/admin/wa/missing' })).statusCode).toBe(403);

          user = { userId: 'uji', role: 'ADMIN_RANTING', branchId: '10000000-0000-4000-8000-000000000001' };
          await tx.execute(sql`update notifications set gateway_branch_id = '10000000-0000-4000-8000-000000000001',
            gateway_request_id = '70000000-0000-4000-8000-000000000001'
            where id = '60000000-0000-4000-8000-000000000001'`);
          const attemptId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
          mockGatewayJobs.mockResolvedValue(new Map([['70000000-0000-4000-8000-000000000001', {
            status: 'delivered', terminalStatus: 'expired', hadUnknown: true, lateSubmitted: true,
            attempts: [{ id: attemptId, started: 100, result: 'unknown', late: 'submitted', receipt: 'delivered', receipt_at: 200 }],
          }]]));
          const latest = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
          expect(latest.statusCode).toBe(200);
          expect(latest.json().data.logs[0].delivery).toMatchObject({ status: 'delivered', terminal_status: 'expired', had_unknown: true, persistence_failed: false });
          mockGatewayJobs.mockResolvedValue(new Map([['70000000-0000-4000-8000-000000000001', {
            status: 'waiting', terminalStatus: null, hadUnknown: false, lateSubmitted: false,
            attempts: [{ id: attemptId, started: 100, result: 'running' }],
          }]]));
          const older = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
          expect(older.statusCode).toBe(200);
          expect(older.json().data.logs[0].delivery).toMatchObject({
            status: 'delivered', terminal_status: 'expired', had_unknown: true, late_submitted: true,
            attempts: [{ result: 'unknown', receipt: 'delivered' }],
          });
          mockGatewayJobs.mockResolvedValue(new Map([['70000000-0000-4000-8000-000000000001', {
            status: 'read', terminalStatus: 'expired', hadUnknown: true, lateSubmitted: true,
            attempts: [{ id: attemptId, started: 100, result: 'unknown', late: 'submitted', receipt: 'read', receipt_at: 300 }],
          }]]));
          expect(await syncMonitorHistory({ configured: true, fetchJobs: mockGatewayJobs })).toEqual({
            configured: true, scanned: 1, saved: 1, missing: 0, failed: 0,
          });
          mockGatewayJobs.mockRejectedValue(new Error('gateway tidak tersedia'));
          const offline = await app.inject({ method: 'GET', url: '/admin/wa/logs' });
          expect(offline.statusCode).toBe(200);
          expect(offline.json().data.logs[0].delivery).toMatchObject({
            status: 'read', stale: true, terminal_status: 'expired', had_unknown: true,
            attempts: [{ result: 'unknown', receipt: 'read' }],
          });
          // Batas arsip dihitung dari catatan pertama, bukan waktu job gateway
          // atau catatan kedua. Fixture mencakup akhir bulan.
          await tx.execute(sql`update notifications set created_at = '2026-03-01 12:30:00'
            where id = '60000000-0000-4000-8000-000000000001'`);
          await tx.execute(sql`insert into notifications (id, collection_id, message_template, created_at) values
            ('60000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000006', 'collection_receipt', '2026-01-31 12:30:00')`);
          const snapshot = {
            status: 'read' as const, terminalStatus: 'expired' as const, hadUnknown: true, lateSubmitted: true,
            attempts: [{ id: attemptId, started: 100, result: 'unknown' as const, receipt: 'read' as const }],
          };
          const handoff = await syncGatewayHistoryBatch([
            { id: '70000000-0000-4000-8000-000000000001', branchId: '10000000-0000-4000-8000-000000000001', version: 2, snapshot },
            { id: '70000000-0000-4000-8000-000000000099', branchId: '10000000-0000-4000-8000-000000000001', version: 1, snapshot },
          ]);
          expect(handoff).toEqual([
            { id: '70000000-0000-4000-8000-000000000001', branch_id: '10000000-0000-4000-8000-000000000001',
              version: 2, outcome: 'saved', retain_until: Date.parse('2026-04-30T12:30:00.000Z') },
            { id: '70000000-0000-4000-8000-000000000099', branch_id: '10000000-0000-4000-8000-000000000001',
              version: 1, outcome: 'not_found', retain_until: null },
          ]);
          const handoffResponse = await app.inject({
            method: 'POST', url: '/internal/whatsapp-gateway/history-sync', remoteAddress: '127.0.0.1',
            headers: { authorization: `Bearer ${directoryToken}` },
            payload: { items: [{
              id: '70000000-0000-4000-8000-000000000001', branch_id: '10000000-0000-4000-8000-000000000001',
              version: 3, status: 'expired', receipt: 'read', unknown: true,
              attempts: [{ id: attemptId, started: 100, result: 'unknown', receipt: 'read' }],
            }] },
          });
          expect(handoffResponse.statusCode).toBe(200);
          expect(handoffResponse.json()).toEqual({ acked: [{
            id: '70000000-0000-4000-8000-000000000001', branch_id: '10000000-0000-4000-8000-000000000001',
            version: 3, outcome: 'saved', retain_until: Date.parse('2026-04-30T12:30:00.000Z'),
          }] });
          await tx.execute(sql`update collections set recipient_phone_snapshot = '089999999999',
            collected_at = '2026-03-01 12:00:00'
            where id = '40000000-0000-4000-8000-000000000009'`);
          await tx.execute(sql`insert into notifications (
            id, recipient_phone, message_template, gateway_branch_id, created_at
          ) values (
            '60000000-0000-4000-8000-000000000005', '6287777777777', 'collection_receipt',
            '10000000-0000-4000-8000-000000000001', '2026-03-01 12:00:00'
          )`);
          const lastDay = new Date('2026-05-31T12:00:00.000Z'); // 91 hari, masih dalam 3 bulan.
          const deadline = new Date('2026-06-01T12:00:00.000Z');
          const branchA = '10000000-0000-4000-8000-000000000001';
          const branchB = '10000000-0000-4000-8000-000000000002';
          // Kaleng tanpa riwayat; sengaja isi dua kolom dengan nomor berbeda.
          await tx.execute(sql`insert into cans (id, branch_id, owner_whatsapp, owner_phone, owner_name) values (
            '30000000-0000-4000-8000-000000000003', ${branchA}, '082222222222', '083333333333', 'Donatur fixture'
          )`);
          expect(await isRecipientEligible(branchA, '6282222222222', lastDay)).toBe(true);
          expect(await isRecipientEligible(branchA, '6283333333333', lastDay)).toBe(false);
          expect(await isRecipientEligible(branchB, '6282222222222', lastDay)).toBe(false);
          expect(await isRecipientEligible('10000000-0000-4000-8000-000000000001', '6289999999999', lastDay)).toBe(true);
          expect(await isRecipientEligible('10000000-0000-4000-8000-000000000002', '6289999999999', lastDay)).toBe(false);
          expect(await isRecipientEligible('10000000-0000-4000-8000-000000000001', '6289999999999', deadline)).toBe(false);
          expect(await isRecipientEligible('10000000-0000-4000-8000-000000000001', '6287777777777', lastDay)).toBe(true);
          expect(await isRecipientEligible('10000000-0000-4000-8000-000000000001', '6287777777777', deadline)).toBe(false);
          expect(mockSendNotification).not.toHaveBeenCalled();
        } finally {
          await app.close();
        }
      });
    } finally {
      await close();
    }
  });
});
