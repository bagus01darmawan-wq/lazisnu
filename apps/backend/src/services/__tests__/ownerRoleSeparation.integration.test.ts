/** Role separation experiment on a disposable, locally migrated database only. */
import postgres from 'postgres';
import { randomBytes, randomUUID } from 'node:crypto';

const integration = process.env.RUN_OWNER_ROLE_INTEGRATION === '1' ? describe : describe.skip;
integration('pemisahan role pemilik dan aplikasi untuk freeze', () => {
  let admin: postgres.Sql, app: postgres.Sql;
  const district = randomUUID(), branch = randomUUID(), can = randomUUID();
  const suffix = randomBytes(4).toString('hex');
  const ownerRole = `owner_table_${suffix}`, appRole = `owner_app_${suffix}`;
  const password = randomBytes(24).toString('hex');
  const code = suffix.toUpperCase();
  let oldOwner = '', ownerCreated = false, appCreated = false, ownerChanged = false;

  beforeAll(async () => {
    let url: URL;
    try { url = new URL(process.env.DATABASE_URL || ''); } catch { throw new Error('URL database uji tidak valid'); }
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/lazisnu_owner_integration' || url.search || url.hash) throw new Error('Ditolak: wajib PostgreSQL lokal khusus untuk uji');
    admin = postgres(process.env.DATABASE_URL!, { max: 1 });
    const owners = await admin`select pg_get_userbyid(relowner) as owner from pg_class where oid = 'public.cans'::regclass`;
    oldOwner = owners[0].owner;
    await admin`insert into districts (id, code, name, region_code) values (${district}, ${`RI${code}`}, 'Role test', '33')`;
    await admin`insert into branches (id, district_id, code, name) values (${branch}, ${district}, ${`RB${code}`}, 'Role test')`;
    await admin`insert into cans (id, branch_id, qr_code, owner_name, owner_phone, owner_whatsapp) values (${can}, ${branch}, ${`ROLE-${code}`}, 'Role test', '081111111111', '081111111111')`;
    // All interpolated role identifiers and password are generated ASCII hex.
    await admin.unsafe(`create role ${ownerRole} nologin`); ownerCreated = true;
    await admin.unsafe(`create role ${appRole} login password '${password}'`); appCreated = true;
    await admin.unsafe(`alter table public.cans owner to ${ownerRole}`); ownerChanged = true;
    await admin.unsafe(`grant select, insert, update, delete on public.cans to ${appRole}`);
    url.username = appRole; url.password = password;
    app = postgres(url.toString(), { max: 1 });
  });
  afterAll(async () => {
    if (app) await app.end({ timeout: 2 });
    if (!admin) return;
    try {
      if (ownerChanged) await admin`alter table public.cans owner to ${admin(oldOwner)}`;
      await admin`delete from cans where id = ${can}`;
      await admin`delete from branches where id = ${branch}`;
      await admin`delete from districts where id = ${district}`;
      if (appCreated) { await admin.unsafe(`drop owned by ${appRole}`); await admin.unsafe(`drop role ${appRole}`); }
      if (ownerCreated) { await admin.unsafe(`drop owned by ${ownerRole}`); await admin.unsafe(`drop role ${ownerRole}`); }
    } finally { await admin.end({ timeout: 2 }); }
  });

  it('role non-pemilik kehilangan hak tulis, tidak bisa mengembalikannya, lalu pulih sesuai grant fixture', async () => {
    const info = await app`select r.rolsuper, r.rolcreaterole, r.rolbypassrls, r.oid = c.relowner as owner,
      pg_has_role(r.oid,c.relowner,'MEMBER') as owner_member
      from pg_roles r cross join pg_class c where r.rolname = current_user and c.oid = 'public.cans'::regclass`;
    expect(info[0]).toMatchObject({ rolsuper: false, rolcreaterole: false, rolbypassrls: false, owner: false, owner_member: false });
    await app`update cans set owner_phone = '082222222222' where id = ${can}`;
    await admin.unsafe(`revoke insert, update, delete on public.cans from ${appRole}`);
    await expect(app`update cans set owner_phone = '083333333333' where id = ${can}`).rejects.toMatchObject({ code: '42501' });
    // PostgreSQL may return a warning rather than an error when no privilege
    // can be granted; check effective rights, not just command success.
    await app.unsafe(`grant update on public.cans to ${appRole}`);
    expect((await app`select has_table_privilege(current_user, 'public.cans', 'UPDATE') as allowed`)[0].allowed).toBe(false);
    await expect(app`update cans set owner_phone = '083333333333' where id = ${can}`).rejects.toMatchObject({ code: '42501' });
    await expect(app.unsafe(`alter table public.cans owner to ${appRole}`)).rejects.toMatchObject({ code: '42501' });
    expect((await app`select count(*)::int as total from cans where id = ${can}`)[0].total).toBe(1);
    // Only restore this known synthetic fixture's previous grants.
    await admin.unsafe(`grant insert, update, delete on public.cans to ${appRole}`);
    await app`update cans set owner_phone = '084444444444' where id = ${can}`;
  });
});
