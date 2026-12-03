'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type ApiError } from '@/lib/client';
import { useAdmin } from '@/components/admin';
import { Button, Card, Input, Select } from '@/components/ui';
import { STATUSES, canTransition, type LeadStatus } from '@/modules/enquiry/status';

interface Lead {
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
}

interface Stats {
  today: number;
  week: number;
  total: number;
  byClass: { class: string; count: number }[];
  byStatus: { status: string; count: number }[];
}

interface Filters {
  class: string;
  status: string;
  from: string;
  to: string;
  q: string;
}

const EMPTY: Filters = { class: '', status: '', from: '', to: '', q: '' };

function qs(f: Filters): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  return p.toString();
}

const STATUS_STYLE: Record<LeadStatus, string> = {
  NEW: 'bg-sky-50 text-sky-700 ring-sky-200',
  CONTACTED: 'bg-amber-50 text-amber-700 ring-amber-200',
  VISITED: 'bg-violet-50 text-violet-700 ring-violet-200',
  ADMITTED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  LOST: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export default function EnquiryAdmin() {
  const { s, locale } = useAdmin();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<Stats | null>(null);
  const [classes, setClasses] = useState<string[]>([]);
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [rowErr, setRowErr] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const dateFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [locale],
  );

  useEffect(() => {
    api<{ classes: string[] }>('/api/public/config')
      .then((c) => setClasses(c.classes))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async (f: Filters) => {
    setLoading(true);
    setErr('');
    try {
      const [list, st] = await Promise.all([
        api<{ leads: Lead[]; total: number }>(`/api/enquiry?${qs(f)}`),
        api<{ stats: Stats }>('/api/enquiry/stats'),
      ]);
      setLeads(list.leads);
      setTotal(list.total);
      setStats(st.stats);
    } catch (e) {
      const apiErr = e as ApiError;
      setErr(apiErr.status === 401 ? s('common.error') : s('common.error'));
    } finally {
      setLoading(false);
    }
  }, [s]);

  useEffect(() => {
    void load(applied);
  }, [applied, load]);

  async function patchLead(id: string, body: { status?: LeadStatus; note?: string | null }) {
    setRowErr((p) => {
      const n = { ...p };
      delete n[id];
      return n;
    });
    try {
      const res = await api<{ lead: Lead }>(`/api/enquiry/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setLeads((ls) => ls.map((l) => (l.id === id ? res.lead : l)));
      const st = await api<{ stats: Stats }>('/api/enquiry/stats');
      setStats(st.stats);
    } catch (e) {
      const apiErr = e as ApiError;
      const code = (apiErr.data as { error?: string } | undefined)?.error;
      setRowErr((p) => ({
        ...p,
        [id]: code === 'invalid_transition' ? s('admin.errTransition') : s('admin.errUpdate'),
      }));
    }
  }

  return (
    <div className="space-y-5">
      {/* Dashboard card: today / week / total / by class / by status */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase">{s('admin.today')}</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{stats?.today ?? 0}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase">{s('admin.week')}</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{stats?.week ?? 0}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase">{s('admin.total')}</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{stats?.total ?? 0}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase">{s('admin.byStatus')}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {(stats?.byStatus ?? []).map((x) => (
              <span
                key={x.status}
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${STATUS_STYLE[x.status as LeadStatus] ?? ''}`}
              >
                {s(`status.${x.status}`)} {x.count}
              </span>
            ))}
          </div>
        </Card>
      </section>

      {stats && stats.byClass.length > 0 && (
        <Card className="p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase">{s('admin.byClass')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {stats.byClass.map((x) => (
              <span
                key={x.class}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                {x.class} · {x.count}
              </span>
            ))}
          </div>
        </Card>
      )}

      {/* Filters */}
      <Card className="p-4">
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied({ ...draft });
          }}
        >
          <Input
            placeholder={s('admin.search')}
            value={draft.q}
            onChange={(e) => setDraft({ ...draft, q: e.target.value })}
            className="lg:col-span-2"
          />
          <Select value={draft.class} onChange={(e) => setDraft({ ...draft, class: e.target.value })}>
            <option value="">{`${s('admin.class')}: ${s('common.all')}`}</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
            <option value="">{`${s('admin.status')}: ${s('common.all')}`}</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {s(`status.${st}`)}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            aria-label={s('admin.from')}
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
          <Input
            type="date"
            aria-label={s('admin.to')}
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
          <div className="flex gap-2 lg:col-span-6">
            <Button type="submit">{s('admin.apply')}</Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft(EMPTY);
                setApplied(EMPTY);
              }}
            >
              {s('admin.reset')}
            </Button>
            <a
              href={`/api/enquiry/export.csv?${qs(applied)}`}
              className="ml-auto inline-flex items-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              {s('admin.export')}
            </a>
          </div>
        </form>
      </Card>

      {err && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}

      {/* Table */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">{s('admin.title')}</h2>
          <span className="text-xs text-slate-500">{total}</span>
        </div>

        {loading ? (
          <p className="p-6 text-center text-sm text-slate-500">{s('admin.loading')}</p>
        ) : leads.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">{s('admin.noLeads')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2 font-semibold">{s('admin.reference')}</th>
                  <th className="px-3 py-2 font-semibold">{s('admin.student')}</th>
                  <th className="px-3 py-2 font-semibold">{s('admin.phone')}</th>
                  <th className="px-3 py-2 font-semibold">{s('admin.class')}</th>
                  <th className="px-3 py-2 font-semibold">{s('admin.status')}</th>
                  <th className="px-3 py-2 font-semibold">{s('admin.note')}</th>
                  <th className="px-3 py-2 font-semibold">{s('admin.created')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leads.map((l) => (
                  <tr key={l.id} className="align-top hover:bg-slate-50/60">
                    <td className="px-3 py-3 font-mono text-xs text-slate-600">{l.reference}</td>
                    <td className="px-3 py-3">
                      <p className="font-medium text-slate-900">{l.student_name}</p>
                      <p className="text-xs text-slate-500">{l.parent_name}</p>
                      {l.message && (
                        <p className="mt-1 max-w-52 text-xs text-slate-500 italic">{l.message}</p>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-700">{l.phone}</td>
                    <td className="px-3 py-3 text-slate-700">{l.class}</td>
                    <td className="px-3 py-3">
                      <Select
                        value={l.status}
                        onChange={(e) => void patchLead(l.id, { status: e.target.value as LeadStatus })}
                        className={`!w-36 !py-1.5 text-xs font-semibold ring-1 ring-inset ${STATUS_STYLE[l.status]}`}
                      >
                        {STATUSES.map((st) => (
                          <option key={st} value={st} disabled={!canTransition(l.status, st)}>
                            {s(`status.${st}`)}
                          </option>
                        ))}
                      </Select>
                      {rowErr[l.id] && (
                        <p className="mt-1 text-[11px] font-medium text-red-600">{rowErr[l.id]}</p>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-start gap-1.5">
                        <Input
                          value={notes[l.id] ?? l.note ?? ''}
                          placeholder={s('admin.notePlaceholder')}
                          onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })}
                          className="!w-52 !py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void patchLead(l.id, { note: notes[l.id] ?? l.note ?? '' })}
                          className="rounded-lg border border-slate-300 px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          {s('common.save')}
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-500">
                      {dateFmt.format(new Date(l.created_at))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
