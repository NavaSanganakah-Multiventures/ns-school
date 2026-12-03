import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '@/core/context';
import {
  SESSION_COOKIE,
  clearedCookie,
  createSessionToken,
  newSessionExpiry,
  readSessionToken,
  sessionCookie,
} from '@/core/auth/session';
import { hashPassword, verifyPassword } from '@/core/auth/password';
import { resolveTenantFromHost } from '@/core/tenants';
import { ALL_MODULES, buildNav, isModuleId, resolveEnabled } from '@/core/modules/registry';
import { withTenant } from '@/lib/db';
import { enquiryRouter } from '@/modules/enquiry/routes';
import type { TenantModuleRow } from '@/core/modules/types';

function isSecure(c: { req: { url: string } }): boolean {
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return true;
  }
}

/** The only unauthenticated endpoints. */
function isPublic(method: string, path: string): boolean {
  if (path === '/api/public/config') return true;
  if (path === '/api/auth/login' && method === 'POST') return true;
  if (path === '/api/enquiry' && method === 'POST') return true;
  return false;
}

async function loadTenantModules(tenantId: string): Promise<TenantModuleRow[]> {
  return withTenant(tenantId, async (conn) => {
    const { rows } = await conn.query<TenantModuleRow>(
      'SELECT module_id, enabled, config FROM tenant_modules',
    );
    return rows;
  });
}

export function buildApp() {
  const app = new Hono<AppEnv>().basePath('/api');

  // 1. tenant resolution: Host header -> first label -> tenants.slug
  app.use('*', async (c, next) => {
    const tenant = await resolveTenantFromHost(c.req.header('host') ?? c.req.header('x-forwarded-host'));
    if (!tenant) return c.json({ error: 'tenant_not_found' }, 404);
    c.set('tenant', tenant);
    await next();
  });

  // 2. session + module gate
  app.use('*', async (c, next) => {
    const method = c.req.method;
    const path = c.req.path;
    if (isPublic(method, path)) return next();

    const tenant = c.get('tenant');
    const session = await readSessionToken(getCookie(c, SESSION_COOKIE));
    if (!session || session.tid !== tenant.id) {
      return c.json({ error: 'unauthorized' }, 401);
    }
    c.set('session', session);

    const seg = path.split('/')[2] ?? '';
    if (isModuleId(seg)) {
      const rows = await loadTenantModules(tenant.id);
      if (!resolveEnabled(rows).includes(seg)) return c.json({ error: 'module_disabled' }, 403);
    }
    await next();
  });

  /* --------------------------------------------------------------- public */
  app.get('/public/config', (c) => {
    const t = c.get('tenant');
    return c.json({
      slug: t.slug,
      school_display_name: t.config.school_display_name || t.name,
      classes: t.config.classes,
      enabled_form_fields: t.config.enabled_form_fields,
      locale: t.config.default_locale ?? 'hi',
      app_name: 'प्रज्ञा मित्र',
    });
  });

  /* ----------------------------------------------------------------- auth */
  app.post('/auth/login', async (c) => {
    const tenant = c.get('tenant');
    let body: { email?: unknown; password?: unknown };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) return c.json({ error: 'missing_credentials' }, 400);

    const user = await withTenant(tenant.id, async (conn) => {
      const { rows } = await conn.query<{ id: string; email: string; password_hash: string; role: string }>(
        'SELECT id, email, password_hash, role FROM users WHERE lower(email) = $1 LIMIT 1',
        [email],
      );
      return rows[0] ?? null;
    });

    if (!user) {
      // keep timing similar to a real check
      await hashPassword(password);
      return c.json({ error: 'invalid_credentials' }, 401);
    }
    if (!(await verifyPassword(password, user.password_hash))) {
      return c.json({ error: 'invalid_credentials' }, 401);
    }

    const token = await createSessionToken({
      uid: user.id,
      tid: tenant.id,
      role: user.role,
      email: user.email,
      exp: newSessionExpiry(),
    });
    c.header('Set-Cookie', sessionCookie(token, isSecure(c)));
    return c.json({ user: { id: user.id, email: user.email, role: user.role } });
  });

  app.post('/auth/logout', (c) => {
    c.header('Set-Cookie', clearedCookie(isSecure(c)));
    return c.json({ ok: true });
  });

  app.get('/me', (c) => {
    const s = c.get('session');
    const t = c.get('tenant');
    return c.json({
      user: { id: s.uid, email: s.email, role: s.role },
      tenant: {
        slug: t.slug,
        name: t.name,
        display_name: t.config.school_display_name || t.name,
        locale: t.config.default_locale ?? 'hi',
      },
    });
  });

  /** Sidebar comes from the enabled modules' manifests — no hardcoded menu. */
  app.get('/nav', async (c) => {
    const t = c.get('tenant');
    const s = c.get('session');
    const rows = await loadTenantModules(t.id);
    return c.json({
      nav: buildNav(rows, s.role),
      modules: resolveEnabled(rows).map((id) => ({
        id,
        manifest: ALL_MODULES.find((m) => m.id === id) ?? null,
      })),
    });
  });

  /* --------------------------------------------------------------- modules */
  app.route('/enquiry', enquiryRouter);

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  app.onError((err, c) => {
    console.error('[api] unhandled', err);
    return c.json({ error: 'internal_error' }, 500);
  });

  return app;
}
