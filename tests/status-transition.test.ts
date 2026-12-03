import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '@/core/app';
import { canTransition, STATUSES } from '@/modules/enquiry/status';
import { hostFor, login, makeTestDb, seedTenant, type SeededTenant, type TestDb } from './helpers/testdb';

process.env.SESSION_SECRET = 'test-secret-that-is-long-enough-1234';

describe('status pipeline', () => {
  it('allows only the documented jumps', () => {
    expect(canTransition('NEW', 'CONTACTED')).toBe(true);
    expect(canTransition('CONTACTED', 'VISITED')).toBe(true);
    expect(canTransition('VISITED', 'ADMITTED')).toBe(true);
    expect(canTransition('NEW', 'LOST')).toBe(true);
    expect(canTransition('CONTACTED', 'LOST')).toBe(true);
    expect(canTransition('VISITED', 'LOST')).toBe(true);

    expect(canTransition('NEW', 'VISITED')).toBe(false);
    expect(canTransition('NEW', 'ADMITTED')).toBe(false);
    expect(canTransition('CONTACTED', 'ADMITTED')).toBe(false);
    expect(canTransition('ADMITTED', 'LOST')).toBe(false);
    expect(canTransition('LOST', 'NEW')).toBe(false);
    expect(canTransition('ADMITTED', 'NEW')).toBe(false);
    expect(STATUSES).toEqual(['NEW', 'CONTACTED', 'VISITED', 'ADMITTED', 'LOST']);
  });
});

describe('PATCH /api/enquiry/:id', () => {
  let db: TestDb;
  let tenant: SeededTenant;
  let cookie: string;
  let leadId: string;
  const app = buildApp();
  const host = () => hostFor('school-a');

  beforeAll(async () => {
    db = await makeTestDb();
    tenant = await seedTenant(db, 'school-a');
    cookie = await login(app, tenant.slug, tenant.email, tenant.password);

    const res = await app.fetch(
      new Request(`https://${host()}/api/enquiry`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', host: host() },
        body: JSON.stringify({
          student_name: 'Kabir Rao',
          parent_name: 'Meera Rao',
          phone: '9876501234',
          class: 'Class 6',
        }),
      }),
    );
    expect(res.status).toBe(201);
    leadId = ((await res.json()) as { id: string }).id;
  });

  afterAll(async () => {
    await db.close();
  });

  const patch = (body: unknown) =>
    app.fetch(
      new Request(`https://${host()}/api/enquiry/${leadId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', host: host(), cookie },
        body: JSON.stringify(body),
      }),
    );

  it('requires a session', async () => {
    const res = await app.fetch(
      new Request(`https://${host()}/api/enquiry/${leadId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', host: host() },
        body: JSON.stringify({ status: 'CONTACTED' }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it('rejects an invalid jump NEW -> ADMITTED', async () => {
    const res = await patch({ status: 'ADMITTED' });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: string; from: string; to: string };
    expect(body.error).toBe('invalid_transition');
    expect(body.from).toBe('NEW');
    expect(body.to).toBe('ADMITTED');
  });

  it('walks the pipeline NEW -> CONTACTED -> VISITED -> ADMITTED', async () => {
    for (const status of ['CONTACTED', 'VISITED', 'ADMITTED']) {
      const res = await patch({ status });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { lead: { status: string } };
      expect(body.lead.status).toBe(status);
    }
  });

  it('rejects going backwards ADMITTED -> NEW', async () => {
    const res = await patch({ status: 'NEW' });
    expect(res.status).toBe(422);
  });

  it('saves a free-text note and rejects an unknown status', async () => {
    const ok = await patch({ note: 'Parent will visit on Saturday' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { lead: { note: string } }).lead.note).toBe(
      'Parent will visit on Saturday',
    );

    const bad = await patch({ status: 'PENDING' });
    expect(bad.status).toBe(422);
  });
});
