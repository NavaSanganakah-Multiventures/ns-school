import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { setPoolForTesting, type SqlConn } from '@/lib/db';
import { hashPassword } from '@/core/auth/password';

/**
 * Tests run on an embedded Postgres engine (PGlite, real Postgres compiled to
 * WASM) so RLS, roles and policies are exercised for real, with no network.
 */
export interface TestDb {
  pg: PGlite;
  asOwner<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function makeTestDb(): Promise<TestDb> {
  const pg = new PGlite();
  await pg.waitReady;

  const migration = readFileSync(join(process.cwd(), 'migrations', '001_init.sql'), 'utf8');
  await pg.exec(migration);

  // From here on we behave like the app: role app_user, NOBYPASSRLS.
  await pg.exec('SET ROLE app_user');

  const conn: SqlConn = {
    query: async <T,>(text: string, params?: unknown[]) => {
      const res = await pg.query<T>(text, params as never);
      return { rows: res.rows as T[] };
    },
  };
  setPoolForTesting({ connect: async () => conn });

  return {
    pg,
    async asOwner<T>(fn: () => Promise<T>) {
      await pg.exec('RESET ROLE');
      try {
        return await fn();
      } finally {
        await pg.exec('SET ROLE app_user');
      }
    },
    async close() {
      setPoolForTesting(null);
      await pg.close();
    },
  };
}

export interface SeededTenant {
  id: string;
  slug: string;
  email: string;
  password: string;
}

export async function seedTenant(db: TestDb, slug: string): Promise<SeededTenant> {
  const email = `admin@${slug}.test`;
  const password = 'secret-password-123';
  const hash = await hashPassword(password);

  return db.asOwner(async () => {
    const t = await db.pg.query<{ id: string }>(
      `INSERT INTO tenants (slug, name, config)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (slug) DO UPDATE SET config = EXCLUDED.config
       RETURNING id`,
      [
        slug,
        `School ${slug}`,
        JSON.stringify({
          classes: ['Class 1', 'Class 2', 'Class 6'],
          whatsapp_number: '+919000000000',
          enabled_form_fields: ['student_name', 'parent_name', 'phone', 'class', 'message'],
          school_display_name: `School ${slug}`,
          default_locale: 'en',
        }),
      ],
    );
    const id = t.rows[0].id;

    await db.pg.query(
      `INSERT INTO users (tenant_id, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (tenant_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [id, email, hash],
    );
    await db.pg.query(
      `INSERT INTO tenant_modules (tenant_id, module_id, enabled)
       VALUES ($1, 'enquiry', true)
       ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`,
      [id],
    );

    return { id, slug, email, password };
  });
}

export function hostFor(slug: string): string {
  return `${slug}.pragyamitra.com`;
}

/** Sign in through the real API and return the Cookie header value. */
export async function login(
  app: { fetch: (req: Request) => Response | Promise<Response> },
  slug: string,
  email: string,
  password: string,
): Promise<string> {
  const host = hostFor(slug);
  const res = await app.fetch(
    new Request(`https://${host}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host },
      body: JSON.stringify({ email, password }),
    }),
  );
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  if (!cookie.startsWith('pm_session=')) throw new Error(`no session cookie: ${setCookie}`);
  return cookie;
}
