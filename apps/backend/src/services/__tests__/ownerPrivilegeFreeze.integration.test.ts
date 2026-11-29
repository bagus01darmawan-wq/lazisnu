/** Local disposable DB only: demonstrate table privilege freeze and its limits. */
import postgres from 'postgres';
import { randomBytes, randomUUID } from 'node:crypto';

const integration = process.env.RUN_OWNER_PRIVILEGE_INTEGRATION === '1' ? describe : describe.skip;
integration('eksperimen pembatasan hak tulis tabel cans', () => {
  let admin: postgres.Sql, app: postgres.Sql, locker: postgres.Sql;
  const district = randomUUID(), branch = randomUUID(), can = randomUUID();
  const suffix = randomBytes(4).toString('hex');
  const role = `owner_test_${suffix}`, group = `owner_group_${suffix}`;
  const password = randomBytes(24).toString('hex');
  const code = suffix.toUpperCase();
  let rolesCreated = false;

  beforeAll(async () => {
    let url: URL;
    try { url = new URL(process.env.DATABASE_URL || ''); } catch { throw new Error('URL database uji tidak valid'); }
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/lazisnu_owner_integration' || url.search || url.hash) throw new Error('Ditolak: wajib PostgreSQL lokal khusus untuk uji');
    admin = postgres(process.env.DATABASE_URL!, { max: 1 });
    locker = postgres(process.env.DATABASE_URL!, { max: 1 });
    await admin`insert into districts (id, code, name, region_code) values (${district}, ${`PI${code}`}, 'Privilege test', '33')`;
    await admin`insert into branches (id, district_id, code, name) values (${branch}, ${district}, ${`PB${code}`}, 'Privilege test')`;
    await admin`insert into cans (id, branch_id, qr_code, owner_name, owner_phone, owner_whatsapp) values (${can}, ${branch}, ${`PRIV-${code}`}, 'Privilege test', '081111111111', '081111111111')`;
    // Identifiers and password consist solely of generated ASCII hex characters.
    await admin.unsafe(`create role ${group} nologin`);
    await admin.unsafe(`create role ${role} login password '${password}'`);
    rolesCreated = true;
    await admin.unsafe(`grant ${group} to ${role}`);
    await admin.unsafe(`grant select, insert, update, delete on public.cans to ${role}`);
    await admin.unsafe(`grant update on public.cans to ${group}`);
    url.username = role; url.password = password;
    app = postgres(url.toString(), { max: 1 });
  });
  afterAll(async () => {
    if (app) await app.end({ timeout: 2 });
    if (locker) await locker.end({ timeout: 2 });
    if (!admin) return;
    try {
      await admin`delete from cans where id = ${can}`;
      await admin`delete from branches where id = ${branch}`;
      await admin`delete from districts where id = ${district}`;
      if (rolesCreated) {
        await admin.unsafe(`drop owned by ${role}`);
        await admin.unsafe(`drop owned by ${group}`);
        await admin.unsafe(`drop role ${role}`);
        await admin.unsafe(`drop role ${group}`);
      }
    } finally { await admin.end({ timeout: 2 }); }
  });

  it('menguji hak turunan dan freeze yang bertahan saat sesi lock putus', async () => {
    await app`update cans set owner_phone = '082222222222' where id = ${can}`;
    // Revoking only the direct grant is insufficient when a parent grants UPDATE.
    await admin.unsafe(`revoke insert, update, delete on public.cans from ${role}`);
    await app`update cans set owner_phone = '083333333333' where id = ${can}`;
    await admin.unsafe(`revoke update on public.cans from ${group}`);
    const permissions = await admin`select has_table_privilege(${role}, 'public.cans', 'UPDATE') as table_update,
      has_column_privilege(${role}, 'public.cans', 'owner_phone', 'UPDATE') as phone_update,
      has_column_privilege(${role}, 'public.cans', 'owner_whatsapp', 'UPDATE') as whatsapp_update`;
    expect(permissions[0]).toMatchObject({ table_update: false, phone_update: false, whatsapp_update: false });
    await expect(app`update cans set owner_phone = '084444444444' where id = ${can}`).rejects.toMatchObject({ code: '42501' });
    await expect(app`update cans set condition = 'RUSAK' where id = ${can}`).rejects.toMatchObject({ code: '42501' });
    await expect(app`insert into cans (branch_id, qr_code, owner_name, owner_whatsapp) values (${branch}, ${`DENY-${code}`}, 'Blocked', '081111111111')`).rejects.toMatchObject({ code: '42501' });
    expect((await app`select count(*)::int as total from cans where id = ${can}`)[0].total).toBe(1);

    let ready!: (pid: number) => void, release!: () => void;
    const locked = new Promise<number>(resolve => { ready = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const task = locker.begin(async tx => {
      await tx`lock table cans in share mode`;
      ready((await tx`select pg_backend_pid() as pid`)[0].pid);
      await gate;
      await tx`select 1`;
    }).catch(() => undefined);
    const pid = await locked;
    try {
      expect((await admin`select pg_terminate_backend(${pid}) as terminated`)[0].terminated).toBe(true);
      await expect(app`update cans set owner_phone = '085555555555' where id = ${can}`).rejects.toMatchObject({ code: '42501' });
    } finally { release(); await task; }
  }, 30000);
});
