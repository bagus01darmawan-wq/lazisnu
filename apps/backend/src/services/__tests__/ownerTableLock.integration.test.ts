/** Real PostgreSQL table-lock experiment; opt-in disposable local DB only. */
import postgres from 'postgres';
import { randomUUID } from 'node:crypto';

const integration = process.env.RUN_OWNER_LOCK_INTEGRATION === '1' ? describe : describe.skip;
integration('eksperimen kunci tabel cans pada database lokal khusus', () => {
  let owner: postgres.Sql, writer: postgres.Sql, reader: postgres.Sql;
  const district = randomUUID(), branch = randomUUID(), can = randomUUID();
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  beforeAll(async () => {
    let url: URL;
    try { url = new URL(process.env.DATABASE_URL || ''); } catch { throw new Error('URL database uji tidak valid'); }
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/lazisnu_owner_integration' || url.search || url.hash) {
      throw new Error('Ditolak: wajib PostgreSQL lokal khusus untuk uji');
    }
    owner = postgres(process.env.DATABASE_URL!, { max: 1 });
    writer = postgres(process.env.DATABASE_URL!, { max: 1 });
    reader = postgres(process.env.DATABASE_URL!, { max: 1 });
    await owner`insert into districts (id, code, name, region_code) values (${district}, ${`LI${tag}`}, 'Lock test', '33')`;
    await owner`insert into branches (id, district_id, code, name) values (${branch}, ${district}, ${`LB${tag}`}, 'Lock test')`;
    await owner`insert into cans (id, branch_id, qr_code, owner_name, owner_phone, owner_whatsapp) values (${can}, ${branch}, ${`LOCK-${tag}`}, 'Lock test', '081111111111', '081111111111')`;
  });
  afterAll(async () => {
    if (!owner) return;
    try {
      await owner`delete from cans where id = ${can}`;
      await owner`delete from branches where id = ${branch}`;
      await owner`delete from districts where id = ${district}`;
    } finally { await Promise.all([owner.end(), writer.end(), reader.end()]); }
  });

  it('menahan penulis lama, penulis baru dan status; SELECT tetap dapat berjalan', async () => {
    await owner.begin(async tx => {
      await tx`lock table cans in share mode`;
      const rows = await reader`select count(*)::int as total from cans where id = ${can}`;
      expect(rows[0].total).toBe(1);
      const blocked = async (operation: (tx: postgres.TransactionSql) => Promise<unknown>) => {
        await expect(writer.begin(async w => {
          await w`set local lock_timeout = '300ms'`;
          await operation(w);
        })).rejects.toMatchObject({ code: '55P03' });
      };
      await blocked(w => w`update cans set owner_phone = '082222222222' where id = ${can}`);
      await blocked(w => w`update cans set owner_phone = '083333333333', owner_whatsapp = '083333333333' where id = ${can}`);
      await blocked(w => w`update cans set condition = 'RUSAK' where id = ${can}`);
      await blocked(w => w`insert into cans (branch_id, qr_code, owner_name, owner_whatsapp) values (${branch}, ${`BLOCK-${tag}`}, 'Blocked', '081111111111')`);
    });
    // Transaction ends => lock disappears. There is no fail-closed protection.
    await writer`update cans set owner_phone = '082222222222' where id = ${can}`;
    const rows = await reader`select owner_phone = owner_whatsapp as aligned from cans where id = ${can}`;
    expect(rows[0].aligned).toBe(false);
  });

  it('koneksi pengunci terputus melepas lock dan penulis yang menunggu dapat lanjut', async () => {
    const locker = postgres(process.env.DATABASE_URL!, { max: 1 });
    let locked!: (pid: number) => void, unblock!: () => void;
    const ready = new Promise<number>(resolve => { locked = resolve; });
    const release = new Promise<void>(resolve => { unblock = resolve; });
    const lockTask = locker.begin(async tx => {
      await tx`lock table cans in share mode`;
      const result = await tx`select pg_backend_pid() as pid`;
      locked(result[0].pid);
      await release;
      await tx`select 1`;
    }).catch(() => undefined);
    const pid = await ready;
    let completed = false;
    const waiting = writer.begin(async tx => {
      await tx`set local lock_timeout = '5s'`;
      await tx`update cans set owner_phone = '086666666666' where id = ${can}`;
      completed = true;
    });
    try {
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(completed).toBe(false);
      const terminated = await reader`select pg_terminate_backend(${pid}) as terminated`;
      expect(terminated[0].terminated).toBe(true);
      await waiting;
      expect(completed).toBe(true);
    } finally {
      unblock();
      await lockTask;
      await locker.end();
    }
  });

  it('menunggu transaksi penulis yang sudah berjalan sebelum lock diperoleh', async () => {
    let writerHasLock!: () => void, finishWriter!: () => void;
    const started = new Promise<void>(resolve => { writerHasLock = resolve; });
    const release = new Promise<void>(resolve => { finishWriter = resolve; });
    const priorWriter = writer.begin(async w => {
      await w`update cans set owner_phone = owner_whatsapp where id = ${can}`;
      writerHasLock();
      await release;
    });
    await started;
    let acquired = false;
    const freeze = owner.begin(async tx => { await tx`lock table cans in share mode`; acquired = true; });
    try {
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(acquired).toBe(false);
    } finally { finishWriter(); }
    await priorWriter;
    await freeze;
    expect(acquired).toBe(true);
  });
});
