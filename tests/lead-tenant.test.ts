import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '@/core/app';
import { makeTestDb, hostFor, seedTenant, type SeededTenant, type TestDb } from './helpers/testdb';

process.env.SESSION_SECRET = 'test-secret-that-is-long-enough-1234';

describe('lead creation takes tenant_id from the resolved tenant, not the request body', () => {
  let db: TestDb;
  let tenantA: SeededTenant;
  let tenantB: SeededTenant;
  const app = buildApp();

  beforeAll(async () => {
    db = await makeTestDb();
    tenantA = await seedTenant(db, 'school-a');
    tenantB = await seedTenant(db, 'school-b');
  });

  afterAll(async () => {
    await db.close();
  });

  it('ignores tenant_id in the POST /api/enquiry body', async () => {
    const host = hostFor(tenantA.slug);
    const res = await app.fetch(
      new Request(`https://${host}/api/enquiry`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', host },
        body: JSON.stringify({
          student_name: 'Isha Verma',
          parent_name: 'Neha Verma',
          phone: '9812345678',
          class: 'Class 2',
          message: 'Please call after 6pm',
          // hostile input: a different tenant id
          tenant_id: tenantB.id,
        }),
      }),
    );

    expect(res.status).toBe(201);
    const body = (await res.json()) as { reference: string };
    expect(body.reference).toMatch(/^ENQ-\d{4}-\d{5}$/);

    // Stored row belongs to the host-resolved tenant A.
    const stored = await db.asOwner(async () =>
      db.pg.query<{ tenant_id: string; phone: string }>(
        'SELECT tenant_id, phone FROM enq_leads WHERE reference = $1',
        [body.reference],
      ),
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].tenant_id).toBe(tenantA.id);
    expect(stored.rows[0].tenant_id).not.toBe(tenantB.id);
    expect(stored.rows[0].phone).toBe('+919812345678');

    // Tenant B's admin sees nothing.
    const asB = await db.asOwner(async () =>
      db.pg.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM enq_leads WHERE tenant_id = $1`,
        [tenantB.id],
      ),
    );
    expect(asB.rows[0].n).toBe(0);
  });

  it('rejects a body that fails validation', async () => {
    const host = hostFor(tenantA.slug);
    const res = await app.fetch(
      new Request(`https://${host}/api/enquiry`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', host },
        body: JSON.stringify({ student_name: 'X', phone: '123', class: 'Class 99' }),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; fields: { field: string }[] };
    expect(body.error).toBe('validation_failed');
    expect(body.fields.map((f) => f.field).sort()).toEqual([
      'class',
      'parent_name',
      'phone',
      'student_name',
    ]);
  });

  it('returns 404 for an unknown subdomain', async () => {
    const host = hostFor('does-not-exist');
    const res = await app.fetch(
      new Request(`https://${host}/api/public/config`, { headers: { host } }),
    );
    expect(res.status).toBe(404);
  });
});
