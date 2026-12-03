import type { SqlConn } from '@/lib/db';
import type { LeadInput } from '@/lib/validate';

import { STATUSES, canTransition, type LeadStatus } from '@/modules/enquiry/status';

export { STATUSES, STATUS_FLOW, isLeadStatus, canTransition } from '@/modules/enquiry/status';
export type { LeadStatus } from '@/modules/enquiry/status';

const TZ = 'Asia/Kolkata';

export interface LeadRow {
  id: string;
  reference: string;
  student_name: string;
  parent_name: string;
  phone: string;
  class: string;
  message: string | null;
  status: LeadStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
}

const LEAD_COLS =
  'id, reference, student_name, parent_name, phone, class, message, status, note, created_at, updated_at';

/**
 * tenant_id ALWAYS comes from the resolved tenant / session — never from the
 * request body. The body's tenant_id (if any) is simply ignored.
 */
export async function createLead(
  c: SqlConn,
  tenantId: string,
  input: LeadInput,
): Promise<{ id: string; reference: string }> {
  const { rows } = await c.query<{ id: string; reference: string }>(
    `INSERT INTO enq_leads (tenant_id, reference, student_name, parent_name, phone, class, message)
     VALUES ($1,
             'ENQ-' || to_char(now() AT TIME ZONE '${TZ}', 'YYYY') || '-' ||
             lpad(nextval('enq_reference_seq')::text, 5, '0'),
             $2, $3, $4, $5, $6)
     RETURNING id, reference`,
    [tenantId, input.student_name, input.parent_name, input.phone, input.class, input.message],
  );
  return rows[0];
}

export interface LeadFilters {
  class?: string | null;
  status?: string | null;
  from?: string | null;
  to?: string | null;
  q?: string | null;
}

interface WhereSql {
  sql: string;
  params: unknown[];
}

function buildWhere(f: LeadFilters): WhereSql {
  const params: unknown[] = [];
  const parts: string[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (f.class) parts.push(`class = ${add(f.class)}`);
  if (f.status) parts.push(`status = ${add(f.status)}`);
  if (f.from) parts.push(`created_at >= ${add(f.from)}::timestamptz`);
  if (f.to) parts.push(`created_at < (${add(f.to)}::timestamptz + interval '1 day')`);
  if (f.q) {
    const p = add(`%${f.q.replace(/[%_]/g, '\\$&')}%`);
    parts.push(
      `(student_name ILIKE ${p} OR parent_name ILIKE ${p} OR phone ILIKE ${p} OR reference ILIKE ${p})`,
    );
  }
  return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', params };
}

export async function listLeads(
  c: SqlConn,
  f: LeadFilters,
  limit = 100,
  offset = 0,
): Promise<{ rows: LeadRow[]; total: number }> {
  const w = buildWhere(f);
  const rowsRes = await c.query<LeadRow>(
    `SELECT ${LEAD_COLS} FROM enq_leads ${w.sql} ORDER BY created_at DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
    w.params,
  );
  const countRes = await c.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM enq_leads ${w.sql}`,
    w.params,
  );
  return { rows: rowsRes.rows, total: Number(countRes.rows[0]?.count ?? 0) };
}

export async function exportLeads(c: SqlConn, f: LeadFilters): Promise<LeadRow[]> {
  const w = buildWhere(f);
  const { rows } = await c.query<LeadRow>(
    `SELECT ${LEAD_COLS} FROM enq_leads ${w.sql} ORDER BY created_at DESC LIMIT 5000`,
    w.params,
  );
  return rows;
}

export type UpdateResult =
  | { ok: true; lead: LeadRow }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'invalid_transition'; from: LeadStatus; to: LeadStatus };

export async function updateLead(
  c: SqlConn,
  id: string,
  patch: { status?: LeadStatus; note?: string | null },
): Promise<UpdateResult> {
  const current = await c.query<{ status: LeadStatus }>(
    'SELECT status FROM enq_leads WHERE id = $1',
    [id],
  );
  if (!current.rows.length) return { ok: false, reason: 'not_found' };

  const from = current.rows[0].status;
  if (patch.status && !canTransition(from, patch.status)) {
    return { ok: false, reason: 'invalid_transition', from, to: patch.status };
  }

  const { rows } = await c.query<LeadRow>(
    `UPDATE enq_leads
        SET status = COALESCE($2, status),
            note   = COALESCE($3, note),
            updated_at = now()
      WHERE id = $1
      RETURNING ${LEAD_COLS}`,
    [id, patch.status ?? null, patch.note === undefined ? null : patch.note],
  );
  if (!rows.length) return { ok: false, reason: 'not_found' };
  return { ok: true, lead: rows[0] };
}

export interface Stats {
  today: number;
  week: number;
  total: number;
  byClass: { class: string; count: number }[];
  byStatus: { status: string; count: number }[];
}

export async function leadStats(c: SqlConn): Promise<Stats> {
  const totals = await c.query<{ today: string; week: string; total: string }>(
    `SELECT
       count(*) FILTER (WHERE created_at >= (date_trunc('day',  now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}'))::text AS today,
       count(*) FILTER (WHERE created_at >= (date_trunc('week', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}'))::text AS week,
       count(*)::text AS total
     FROM enq_leads`,
  );
  const byClass = await c.query<{ class: string; count: string }>(
    'SELECT class, count(*)::text AS count FROM enq_leads GROUP BY class ORDER BY class',
  );
  const byStatus = await c.query<{ status: string; count: string }>(
    'SELECT status, count(*)::text AS count FROM enq_leads GROUP BY status',
  );

  const statusOrder = new Map(STATUSES.map((s, i) => [s, i]));
  return {
    today: Number(totals.rows[0]?.today ?? 0),
    week: Number(totals.rows[0]?.week ?? 0),
    total: Number(totals.rows[0]?.total ?? 0),
    byClass: byClass.rows.map((r) => ({ class: r.class, count: Number(r.count) })),
    byStatus: byStatus.rows
      .map((r) => ({ status: r.status, count: Number(r.count) }))
      .sort((a, b) => (statusOrder.get(a.status as LeadStatus) ?? 9) - (statusOrder.get(b.status as LeadStatus) ?? 9)),
  };
}

export function toCsv(rows: LeadRow[]): string {
  const header = [
    'reference',
    'student_name',
    'parent_name',
    'phone',
    'class',
    'status',
    'note',
    'message',
    'created_at',
  ];
  const esc = (v: unknown): string => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.reference,
        r.student_name,
        r.parent_name,
        r.phone,
        r.class,
        r.status,
        r.note,
        r.message,
        r.created_at,
      ]
        .map(esc)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
