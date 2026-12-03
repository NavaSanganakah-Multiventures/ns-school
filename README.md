# प्रज्ञा मित्र — multi-tenant school admission enquiry system

One Cloudflare Worker serves the Next.js 15 app **and** the Hono API on `/api/*`.
Every school is a row in `tenants`, reached by its subdomain, and isolated by
Postgres row-level security.

- Runtime: Cloudflare Workers (single Worker, single deploy)
- Framework: Next.js 15 App Router (TypeScript) via `@opennextjs/cloudflare`
- API: Hono, mounted at `/api/*` inside the same Worker
- DB: Neon Postgres, `@neondatabase/serverless` (WebSocket Pool + `ws` in Node)
- Styling: Tailwind CSS v4
- Auth: custom PBKDF2 via `crypto.subtle` (never bcrypt)
- Notifications: WhatsApp Cloud API

---

## 1. Architecture

```
app/                        Next.js pages (NEVER touch the database)
  admission/                public enquiry form + thank-you
  login/                    staff login
  (admin)/enquiry/          lead table, filters, status pipeline, CSV
  api/[[...route]]/route.ts Hono app -> the only thing that talks to Postgres
core/                       auth, tenants, users, module registry
  app.ts                    Hono wiring: tenant resolution, session, module gate
  auth/                     PBKDF2 hashing, signed session cookie
  modules/registry.ts       manifest registry -> sidebar + module enablement
lib/                        db.ts (withTenant), strings.ts (hi+en), whatsapp.ts
modules/enquiry/            the only module: manifest, status pipeline, service, routes
migrations/001_init.sql     schema + RLS + roles
scripts/seed.ts             demo tenant + 20 leads
tests/                      tenant isolation, tenant_id source, status pipeline
```

Hard rule: **Next.js components never query the database.** They call the Hono
routes on `/api/*`; only `lib/db.ts` opens a connection.

Request flow:

```
Host header -> slug -> tenants.slug -> tenant
  /admission        -> public form -> POST /api/enquiry
  /enquiry (admin)  -> session cookie -> /api/enquiry -> withTenant(tenantId) -> RLS
```

## 2. Multi-tenancy and RLS

- Every tenant table (`users`, `tenant_modules`, `enq_leads`) has
  `tenant_id uuid NOT NULL` and an index on `(tenant_id, created_at DESC)`.
- `ENABLE` **and** `FORCE` row level security, one policy per table:

```sql
CREATE POLICY tenant_isolation ON x FOR ALL TO app_user
  USING      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
```

The `nullif(..., '')` is deliberate. After a transaction that called
`set_config('app.tenant_id', ..., true)` commits, PostgreSQL leaves the GUC as an
empty string, and `''::uuid` raises instead of denying. Normalising to `NULL`
makes the comparison `NULL`, so an unset tenant yields **zero rows** — never all
rows. This was caught by the test suite.

- The app connects as `app_user` (`NOLOGIN NOBYPASSRLS`), never as the owner.
- `tenants` is the registry, not a tenant table: `app_user` gets column-level
  `SELECT` on it (needed for slug -> id) and no write access.

All queries go through one wrapper:

```ts
async function withTenant(tenantId, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenantId]);
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
```

## 3. Modules

`modules/<id>/manifest.ts` is the contract:

```ts
{ id, name: { hi, en }, version, depends[], tables[], nav[], permissions[] }
```

`tenant_modules(tenant_id, module_id, enabled, config)` turns a module on per
school. The sidebar is generated from the manifests of enabled modules — there
is no hardcoded menu, and the API returns 403 for a disabled module. Adding a
module means adding a folder with a manifest and a Hono router, nothing else.

Only `enquiry` exists, as specified.

## 4. Local setup

```bash
npm install
cp .env.example .dev.vars          # fill DATABASE_URL + SESSION_SECRET
npm run db:migrate                 # needs the OWNER connection string
npm run seed                       # demo tenant + 20 leads
npm run dev                        # http://localhost:3000
```

Local dev has no subdomain, so `DEV_TENANT_SLUG` (default `demo`) is used. That
fallback is disabled when `NODE_ENV=production`.

Demo login after seeding: `demo@demo.school` / `demo1234`.

Use Node 22+ for `npm run dev` (it needs a global `WebSocket` for the Neon
driver; on Node 20 `instrumentation.ts` loads `ws` instead). `npm run preview`
runs the real Worker in workerd, which is the closest thing to production.

### A Neon branch for dev

Keep production and dev data apart:

```bash
neonctl auth
neonctl branches create --project-id <project> --name dev
neonctl connection-string dev --pooled      # copy into .dev.vars
```

Run `migrations/001_init.sql` against the dev branch once, then `npm run seed`.
The `dev` branch is a copy-on-write clone, so schema changes can be tested
without touching production.

## 5. Tests

```bash
npm test
```

The suite runs on an embedded Postgres engine (PGlite — real Postgres compiled
to WASM), so RLS, roles and policies are exercised for real with no network and
no database to set up. It connects as `app_user`, exactly like production.

Covered, as required:

1. **Tenant isolation** — insert a lead as A, read as B, expect 0 rows. Also:
   no `app.tenant_id` means 0 rows (fail-closed), and writing a row for another
   tenant is rejected by `WITH CHECK`.
2. **Lead creation takes `tenant_id` from the resolved tenant, not the body** —
   a hostile `tenant_id` in the JSON body is ignored; the stored row belongs to
   the host-resolved tenant.
3. **Status pipeline rejects invalid jumps** — `NEW -> ADMITTED` returns 422;
   `NEW -> CONTACTED -> VISITED -> ADMITTED` walks through; going backwards is
   rejected.

Plus: unauthenticated `PATCH` returns 401, unknown subdomain returns 404.

> Note: this sandbox has a 1.5 GB virtual-memory cap, so tests were run with
> `ulimit -v unlimited` (V8 cannot reserve its code range otherwise). Normal
> machines do not need this.

## 6. Deploy

```bash
# 1. secrets (once)
npx wrangler secret put DATABASE_URL       # Neon POOLED string: host contains "-pooler"
npx wrangler secret put SESSION_SECRET     # 32+ random chars
npx wrangler secret put WHATSAPP_TOKEN
npx wrangler secret put WHATSAPP_PHONE_ID

# 2. schema (from your machine, with the owner connection string)
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/001_init.sql

# 3. ship
npm run deploy        # opennextjs-cloudflare build && deploy
```

`wrangler.toml` already carries the wildcard route:

```toml
routes = [{ pattern = "*.xn--81besvwje3ik8kcf.com/*", zone_name = "xn--81besvwje3ik8kcf.com" }]
```

`xn--81besvwje3ik8kcf.com` is the punycode form of `प्रज्ञामित्र.com`; DNS and
certificates are ASCII, so the route uses that form. The zone must be on
Cloudflare with a proxied wildcard DNS record (`*` -> Worker).

Per school: one row in `tenants` (slug + `config` jsonb) and one admin row in
`users`. **Configuration, never code.**

## 7. Tenant config

`tenants.config` (jsonb):

```json
{
  "school_display_name": "प्रज्ञा पब्लिक स्कूल",
  "classes": ["Nursery", "LKG", "UKG", "Class 1"],
  "whatsapp_number": "+919000000000",
  "enabled_form_fields": ["student_name", "parent_name", "phone", "class", "message"],
  "default_locale": "hi"
}
```

`enabled_form_fields` decides which optional fields the public form renders
(`student_name`, `phone`, `class` are always required).

## 8. API

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/public/config` | none | classes, display name, fields, locale |
| POST | `/api/enquiry` | none | create lead, WhatsApp notify, returns reference |
| POST | `/api/auth/login` | none | sets `pm_session` cookie (HMAC signed) |
| POST | `/api/auth/logout` | session | clears cookie |
| GET | `/api/me` | session | user + tenant |
| GET | `/api/nav` | session | sidebar from enabled manifests |
| GET | `/api/enquiry` | session | `class`, `status`, `from`, `to`, `q`, `limit`, `offset` |
| GET | `/api/enquiry/stats` | session | today / week / total / by class / by status |
| GET | `/api/enquiry/export.csv` | session | same filters, UTF-8 BOM for Excel |
| PATCH | `/api/enquiry/:id` | session | `status` and/or `note` |

Status pipeline: `NEW -> CONTACTED -> VISITED -> ADMITTED`, with `LOST`
reachable from `NEW`, `CONTACTED` and `VISITED`. `ADMITTED` and `LOST` are
terminal.

## 9. Deliberately not built

fees, attendance, exams, timetable, transport, library, teacher logins,
student/parent logins, mobile app, SMS, in-app payments, analytics dashboards,
per-tenant code, an i18n framework. Every UI string lives in `lib/strings.ts`
with `hi` and `en` keys.

## 10. Known limits

- WhatsApp sends free-form text unless `WHATSAPP_TEMPLATE_NAME` is set. Business
  initiated messages outside the 24-hour window need an approved template —
  set the env vars once Meta approves one.
- A failed WhatsApp call never fails the lead: the lead is saved first and the
  response reports `whatsapp_sent`.
- No rate limiting on the public form yet (spam protection is outside the spec).
