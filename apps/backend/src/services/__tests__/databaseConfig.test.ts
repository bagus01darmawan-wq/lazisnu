// Drizzle only needs the schema when querying. Postgres.js builds its real
// connection options here, but opens no socket until a query is executed.
jest.mock('../../database/schema', () => ({}));

describe('runtime Postgres configuration', () => {
  const poolerHost = 'aws-0-ap-southeast-1.pooler.supabase.com';
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalPgPrepare = process.env.PGPREPARE;

  beforeEach(() => {
    delete process.env.PGPREPARE;
  });

  afterEach(() => {
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
    if (originalPgPrepare === undefined) delete process.env.PGPREPARE;
    else process.env.PGPREPARE = originalPgPrepare;
  });

  it.each([
    ['Supavisor transaction pooler', `postgresql://postgres.example@${poolerHost}:6543/postgres`, false],
    ['Supavisor transaction pooler with prepare=true in the URL', `postgresql://postgres.example@${poolerHost}:6543/postgres?prepare=true`, false],
    ['Supavisor session pooler', `postgresql://postgres.example@${poolerHost}:5432/postgres`, true],
    ['non-pooler Supabase host on 6543', 'postgresql://postgres@db.example.supabase.co:6543/postgres', true],
    ['lookalike hostname on 6543', `postgresql://postgres@${poolerHost}.example.invalid:6543/postgres`, true],
    ['direct connection with an explicit prepare=false', 'postgresql://postgres@db.example.invalid:5432/postgres?prepare=false', false],
  ])('sets the effective prepare option for %s', async (_name, url, expected) => {
    process.env.DATABASE_URL = url;
    await jest.isolateModulesAsync(async () => {
      const { db, closeDbConnection } = require('../../config/database') as typeof import('../../config/database');
      try {
        expect(db.$client.options.prepare).toBe(expected);
      } finally {
        await closeDbConnection();
      }
    });
  });
});
