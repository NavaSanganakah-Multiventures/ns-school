-- प्रज्ञा मित्र — initial schema
-- Run as the Neon database OWNER (e.g. neondb_owner):
--   psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/001_init.sql
--
-- The app itself connects as `app_user` (NOBYPASSRLS) — never as the owner.

BEGIN;

-- ---------------------------------------------------------------- roles
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;

-- ---------------------------------------------------------------- tenants (registry, NOT tenant-scoped)
CREATE TABLE IF NOT EXISTS tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- core.users
CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email         text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'staff')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);
CREATE INDEX IF NOT EXISTS users_tenant_created_idx ON users (tenant_id, created_at DESC);

-- ---------------------------------------------------------------- core.tenant_modules
CREATE TABLE IF NOT EXISTS tenant_modules (
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  module_id   text NOT NULL,
  enabled     boolean NOT NULL DEFAULT true,
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, module_id)
);
CREATE INDEX IF NOT EXISTS tenant_modules_tenant_created_idx ON tenant_modules (tenant_id, created_at DESC);

-- ---------------------------------------------------------------- module: enquiry
CREATE TABLE IF NOT EXISTS enq_leads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  reference     text NOT NULL,
  student_name  text NOT NULL,
  parent_name   text NOT NULL,
  phone         text NOT NULL,
  class         text NOT NULL,
  message       text,
  status        text NOT NULL DEFAULT 'NEW'
                CHECK (status IN ('NEW', 'CONTACTED', 'VISITED', 'ADMITTED', 'LOST')),
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, reference)
);
CREATE INDEX IF NOT EXISTS enq_leads_tenant_created_idx ON enq_leads (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS enq_leads_tenant_status_idx  ON enq_leads (tenant_id, status);
CREATE INDEX IF NOT EXISTS enq_leads_tenant_class_idx   ON enq_leads (tenant_id, class);

CREATE SEQUENCE IF NOT EXISTS enq_reference_seq;

-- ---------------------------------------------------------------- RLS: enable + FORCE + one policy per tenant table
--
-- nullif(..., '') matters: once a transaction that called set_config(..., true)
-- commits, PostgreSQL leaves the GUC as an EMPTY STRING rather than unset.
-- ''::uuid would raise instead of denying, so we normalise it to NULL ->
-- the comparison is NULL -> no rows. Unset tenant means ZERO rows, never all.
ALTER TABLE users           ENABLE ROW LEVEL SECURITY;
ALTER TABLE users           FORCE  ROW LEVEL SECURITY;
ALTER TABLE tenant_modules  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_modules  FORCE  ROW LEVEL SECURITY;
ALTER TABLE enq_leads       ENABLE ROW LEVEL SECURITY;
ALTER TABLE enq_leads       FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON users;
CREATE POLICY tenant_isolation ON users FOR ALL TO app_user
  USING      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation ON tenant_modules;
CREATE POLICY tenant_isolation ON tenant_modules FOR ALL TO app_user
  USING      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation ON enq_leads;
CREATE POLICY tenant_isolation ON enq_leads FOR ALL TO app_user
  USING      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- ---------------------------------------------------------------- grants for app_user
GRANT USAGE ON SCHEMA public TO app_user;

-- tenants is the registry: app_user may read it (needed for slug -> id) but never write.
GRANT SELECT (id, slug, name, config, created_at) ON tenants TO app_user;

GRANT SELECT, INSERT, UPDATE, DELETE ON users, tenant_modules, enq_leads TO app_user;
GRANT USAGE, SELECT ON SEQUENCE enq_reference_seq TO app_user;

COMMIT;
