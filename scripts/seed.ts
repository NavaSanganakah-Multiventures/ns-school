/**
 * Seed: one demo tenant "demo" + 20 sample leads + one admin login.
 *
 *   npm run seed
 *
 * Needs a connection string that can write to `tenants` — i.e. the OWNER role
 * (e.g. neondb_owner). The app itself never uses this role.
 * Set SEED_DATABASE_URL, or DATABASE_URL.
 */
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import WebSocket from 'ws';

(globalThis as unknown as { WebSocket: unknown }).WebSocket = WebSocket;

function loadEnvFiles() {
  for (const file of ['.dev.vars', '.env.local', '.env']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      if (!process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

loadEnvFiles();
if (process.env.SEED_DATABASE_URL) process.env.DATABASE_URL = process.env.SEED_DATABASE_URL;

const { queryGlobal, withTenant } = await import('../lib/db.js');
const { hashPassword } = await import('../core/auth/password.js');

const DEMO_SLUG = 'demo';
const DEMO_EMAIL = 'demo@demo.school';
const DEMO_PASSWORD = 'demo1234';

const config = {
  classes: ['Nursery', 'LKG', 'UKG', 'Class 1', 'Class 2', 'Class 3', 'Class 6', 'Class 9'],
  whatsapp_number: '+919000000000',
  enabled_form_fields: ['student_name', 'parent_name', 'phone', 'class', 'message'],
  school_display_name: 'प्रज्ञा पब्लिक स्कूल (डेमो)',
  default_locale: 'hi',
};

const NAMES: [string, string][] = [
  ['Aarav Sharma', 'Rohit Sharma'],
  ['Isha Verma', 'Neha Verma'],
  ['Kabir Rao', 'Meera Rao'],
  ['Ananya Iyer', 'Suresh Iyer'],
  ['Vivaan Gupta', 'Pooja Gupta'],
  ['Diya Nair', 'Anil Nair'],
  ['Arjun Patel', 'Kiran Patel'],
  ['Saanvi Joshi', 'Vivek Joshi'],
  ['Reyansh Yadav', 'Sunita Yadav'],
  ['Myra Singh', 'Harpreet Singh'],
  ['Aditya Kulkarni', 'Shweta Kulkarni'],
  ['Kiara Bose', 'Amit Bose'],
  ['Ishaan Reddy', 'Lakshmi Reddy'],
  ['Aadhya Menon', 'Rajesh Menon'],
  ['Dhruv Chauhan', 'Kavita Chauhan'],
  ['Navya Pillai', 'Deepak Pillai'],
  ['Vihaan Deshmukh', 'Sneha Deshmukh'],
  ['Sara Khan', 'Imran Khan'],
  ['Aryan Mishra', 'Rekha Mishra'],
  ['Riya Das', 'Subrata Das'],
];

const STATUSES = ['NEW', 'NEW', 'NEW', 'CONTACTED', 'CONTACTED', 'VISITED', 'ADMITTED', 'LOST'] as const;
const CLASSES = config.classes;

function phone(i: number): string {
  return `+9198${String(10000000 + i * 137).slice(0, 8)}`;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL (or SEED_DATABASE_URL) is required');
    process.exit(1);
  }

  const tenantRows = await queryGlobal<{ id: string }>(
    `INSERT INTO tenants (slug, name, config)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, config = EXCLUDED.config
     RETURNING id`,
    [DEMO_SLUG, 'प्रज्ञा पब्लिक स्कूल', JSON.stringify(config)],
  );
  const tenantId = tenantRows[0].id;
  console.log(`tenant ${DEMO_SLUG} -> ${tenantId}`);

  await withTenant(tenantId, async (c) => {
    await c.query(
      `INSERT INTO tenant_modules (tenant_id, module_id, enabled, config)
       VALUES ($1, 'enquiry', true, '{}'::jsonb)
       ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true`,
      [tenantId],
    );
  });

  const hash = await hashPassword(DEMO_PASSWORD);
  await withTenant(tenantId, async (c) => {
    await c.query(
      `INSERT INTO users (tenant_id, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (tenant_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [tenantId, DEMO_EMAIL, hash],
    );
  });
  console.log(`admin login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);

  await withTenant(tenantId, async (c) => {
    await c.query('DELETE FROM enq_leads');
    for (let i = 0; i < NAMES.length; i++) {
      const [student, parent] = NAMES[i];
      await c.query(
        `INSERT INTO enq_leads
           (tenant_id, reference, student_name, parent_name, phone, class, message, status, note, created_at, updated_at)
         VALUES ($1,
                 'ENQ-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' ||
                 lpad(nextval('enq_reference_seq')::text, 5, '0'),
                 $2, $3, $4, $5, $6, $7, $8,
                 now() - ($9 || ' days')::interval,
                 now() - ($9 || ' days')::interval)`,
        [
          tenantId,
          student,
          parent,
          phone(i),
          CLASSES[i % CLASSES.length],
          i % 3 === 0 ? 'Fees aur transport ki jankari chahiye.' : null,
          STATUSES[i % STATUSES.length],
          i % 4 === 0 ? 'Called on ' + (i + 1) + 'th, will visit soon.' : null,
          String(i % 12),
        ],
      );
    }
  });

  const count = await withTenant(tenantId, async (c) => {
    const { rows } = await c.query<{ n: string }>('SELECT count(*)::text AS n FROM enq_leads');
    return rows[0].n;
  });

  console.log(`seeded ${count} leads for "${DEMO_SLUG}"`);
  console.log(`local: http://localhost:3000/admission  (DEV_TENANT_SLUG=demo)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
