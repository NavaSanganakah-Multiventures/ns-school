import { queryGlobal } from '@/lib/db';

export type Locale = 'hi' | 'en';

export interface TenantConfig {
  classes: string[];
  whatsapp_number: string;
  enabled_form_fields: string[];
  school_display_name: string;
  default_locale?: Locale;
}

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  config: TenantConfig;
}

export const DEFAULT_CONFIG: TenantConfig = {
  classes: [],
  whatsapp_number: '',
  enabled_form_fields: ['student_name', 'parent_name', 'phone', 'class', 'message'],
  school_display_name: '',
  default_locale: 'hi',
};

/** `demo.example.com` -> `demo`. Apex, localhost and IPs return null. */
export function slugFromHost(host: string | null | undefined): string | null {
  if (!host) return null;
  const h = host.split(':')[0].trim().toLowerCase();
  if (!h) return null;
  if (h === 'localhost' || h.endsWith('.localhost')) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.startsWith('[')) return null;
  const labels = h.split('.');
  if (labels.length < 3) return null;
  const slug = labels[0];
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ? slug : null;
}

/** Local dev has no subdomain: fall back to DEV_TENANT_SLUG (never in production). */
export function devFallbackSlug(): string | null {
  if (process.env.NODE_ENV === 'production') return null;
  return process.env.DEV_TENANT_SLUG || 'demo';
}

export function mergeConfig(raw: unknown): TenantConfig {
  const cfg = (raw && typeof raw === 'object' ? raw : {}) as Partial<TenantConfig>;
  return {
    ...DEFAULT_CONFIG,
    ...cfg,
    classes: Array.isArray(cfg.classes) ? cfg.classes : DEFAULT_CONFIG.classes,
    enabled_form_fields: Array.isArray(cfg.enabled_form_fields)
      ? cfg.enabled_form_fields
      : DEFAULT_CONFIG.enabled_form_fields,
  };
}

export async function getTenantBySlug(slug: string): Promise<Tenant | null> {
  const rows = await queryGlobal<{
    id: string;
    slug: string;
    name: string;
    config: unknown;
  }>('SELECT id, slug, name, config FROM tenants WHERE slug = $1 LIMIT 1', [slug]);
  if (!rows.length) return null;
  const r = rows[0];
  return { id: r.id, slug: r.slug, name: r.name, config: mergeConfig(r.config) };
}

/** Host header -> tenant. This is the only place a tenant id is trusted from outside. */
export async function resolveTenantFromHost(host: string | null | undefined): Promise<Tenant | null> {
  const slug = slugFromHost(host) ?? devFallbackSlug();
  if (!slug) return null;
  return getTenantBySlug(slug);
}
