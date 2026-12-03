import { Hono } from 'hono';
import type { AppEnv } from '@/core/context';
import { withTenant } from '@/lib/db';
import { validateLead } from '@/lib/validate';
import { sendEnquiryNotification } from '@/lib/whatsapp';
import {
  STATUSES,
  createLead,
  exportLeads,
  isLeadStatus,
  leadStats,
  listLeads,
  toCsv,
  updateLead,
  type LeadFilters,
} from '@/modules/enquiry/service';

export const enquiryRouter = new Hono<AppEnv>();

function filtersFromQuery(q: Record<string, string | undefined>): LeadFilters {
  return {
    class: q.class?.trim() || null,
    status: q.status?.trim() || null,
    from: q.from?.trim() || null,
    to: q.to?.trim() || null,
    q: q.q?.trim() || null,
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ------------------------------------------------------------------ public */
/** POST /api/enquiry — no login. tenant_id comes from the Host header, never the body. */
enquiryRouter.post('/', async (c) => {
  const tenant = c.get('tenant');

  if (!tenant.config.classes.length) {
    return c.json({ error: 'no_classes_configured' }, 400);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const parsed = validateLead(body, {
    classes: tenant.config.classes,
    enabledFields: tenant.config.enabled_form_fields,
  });
  if (!parsed.ok) return c.json({ error: 'validation_failed', fields: parsed.errors }, 400);

  // NOTE: body.tenant_id (if sent) is ignored on purpose.
  const lead = await withTenant(tenant.id, (conn) => createLead(conn, tenant.id, parsed.value));

  const whatsapp = await sendEnquiryNotification({
    to: tenant.config.whatsapp_number,
    schoolName: tenant.config.school_display_name || tenant.name,
    studentName: parsed.value.student_name,
    className: parsed.value.class,
    phone: parsed.value.phone,
    reference: lead.reference,
  });

  return c.json({ id: lead.id, reference: lead.reference, whatsapp_sent: whatsapp.sent }, 201);
});

/* ------------------------------------------------------------------- admin */
enquiryRouter.get('/', async (c) => {
  const tenant = c.get('tenant');
  const f = filtersFromQuery(c.req.query());
  if (f.status && !isLeadStatus(f.status)) return c.json({ error: 'invalid_status' }, 400);
  if (f.from && !DATE_RE.test(f.from)) return c.json({ error: 'invalid_from' }, 400);
  if (f.to && !DATE_RE.test(f.to)) return c.json({ error: 'invalid_to' }, 400);

  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 100) || 100, 1), 500);
  const offset = Math.max(Number(c.req.query('offset') ?? 0) || 0, 0);

  const out = await withTenant(tenant.id, (conn) => listLeads(conn, f, limit, offset));
  return c.json({ leads: out.rows, total: out.total, limit, offset });
});

enquiryRouter.get('/stats', async (c) => {
  const tenant = c.get('tenant');
  const stats = await withTenant(tenant.id, (conn) => leadStats(conn));
  return c.json({ stats, statuses: STATUSES });
});

enquiryRouter.get('/export.csv', async (c) => {
  const tenant = c.get('tenant');
  const f = filtersFromQuery(c.req.query());
  const rows = await withTenant(tenant.id, (conn) => exportLeads(conn, f));
  const csv = toCsv(rows);
  const stamp = new Date().toISOString().slice(0, 10);
  return c.body('\uFEFF' + csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="enquiries-${tenant.slug}-${stamp}.csv"`,
    'Cache-Control': 'no-store',
  });
});

/** PATCH /api/enquiry/:id — status pipeline + free-text note. */
enquiryRouter.patch('/:id', async (c) => {
  const tenant = c.get('tenant');
  const id = c.req.param('id');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return c.json({ error: 'invalid_id' }, 400);
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const patch: { status?: (typeof STATUSES)[number]; note?: string | null } = {};

  if (body.status !== undefined) {
    if (!isLeadStatus(body.status)) return c.json({ error: 'invalid_status' }, 422);
    patch.status = body.status;
  }
  if (body.note !== undefined) {
    if (body.note !== null && typeof body.note !== 'string') return c.json({ error: 'invalid_note' }, 400);
    const note = typeof body.note === 'string' ? body.note.trim() : null;
    if (note && note.length > 1000) return c.json({ error: 'note_too_long' }, 400);
    patch.note = note;
  }
  if (patch.status === undefined && patch.note === undefined) {
    return c.json({ error: 'nothing_to_update' }, 400);
  }

  const out = await withTenant(tenant.id, (conn) => updateLead(conn, id, patch));

  if (!out.ok) {
    if (out.reason === 'not_found') return c.json({ error: 'not_found' }, 404);
    return c.json(
      { error: 'invalid_transition', from: out.from, to: out.to, allowed: [] },
      422,
    );
  }
  return c.json({ lead: out.lead });
});
