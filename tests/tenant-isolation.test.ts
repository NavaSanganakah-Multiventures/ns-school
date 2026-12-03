import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTenant } from '@/lib/db';
import { createLead } from '@/modules/enquiry/service';
import { makeTestDb, seedTenant, type SeededTenant, type TestDb } from './helpers/testdb';

const lead = {
  student_name: 'Aarav Sharma',
  parent_name: 'Rohit Sharma',
  phone: '+919812345678',
  class: 'Class 1',
  message: null,
};

describe('tenant isolation (Postgres RLS)', () => {
  let db: TestDb;
  let tenantA: SeededTenant;
  let tenantB: SeededTenant;

  beforeAll(async () => {
    db = await makeTestDb();
    tenantA = await seedTenant(db, 'school-a');
    tenantB = await seedTenant(db, 'school-b');
  });

  afterAll(async () => {
    await db.close();
  });

  it('insert as A, read as B, expect 0 rows', async () => {
    const created = await withTenant(tenantA.id, (c) => createLead(c, tenantA.id, lead));
    expect(created.reference).toMatch(/^ENQ-\d{4}-\d{5}$/);

    const asB = await withTenant(tenantB.id, async (c) => {
      const { rows } = await c.query<{ id: string }>('SELECT id FROM enq_leads');
      return rows;
    });
    expect(asB).toHaveLength(0);

    const asA = await withTenant(tenantA.id, async (c) => {
      const { rows } = await c.query<{ id: string }>('SELECT id FROM enq_leads');
      return rows;
    });
    expect(asA).toHaveLength(1);
  });

  it('fails closed: no app.tenant_id means zero rows, never all rows', async () => {
    const res = await db.pg.query<{ n: number }>('SELECT count(*)::int AS n FROM enq_leads');
    expect(res.rows[0].n).toBe(0);
  });

  it('rejects a row written for a different tenant (WITH CHECK)', async () => {
    await expect(
      withTenant(tenantA.id, (c) => createLead(c, tenantB.id, lead)),
    ).rejects.toThrow();
  });
});
