'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, type ApiError } from '@/lib/client';
import { normalizeLocale, t, type Locale } from '@/lib/strings';
import { Button, Card, Field, Input, Select, Textarea } from '@/components/ui';

interface PublicConfig {
  slug: string;
  school_display_name: string;
  classes: string[];
  enabled_form_fields: string[];
  locale: string;
}

interface FieldErr {
  field: string;
  code: string;
}

export default function AdmissionForm() {
  const router = useRouter();
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [form, setForm] = useState({
    student_name: '',
    parent_name: '',
    phone: '',
    class: '',
    message: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api<PublicConfig>('/api/public/config')
      .then((c) => alive && setCfg(c))
      .catch(() => alive && setLoadErr(true));
    return () => {
      alive = false;
    };
  }, []);

  const locale: Locale = normalizeLocale(cfg?.locale);
  const s = useMemo(() => t(locale), [locale]);
  const show = (f: string) => !cfg || cfg.enabled_form_fields.includes(f);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((p) => ({ ...p, [key]: value }));
    setErrors((p) => {
      const next = { ...p };
      delete next[key as string];
      return next;
    });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormErr('');
    setBusy(true);
    try {
      const res = await api<{ reference: string }>('/api/enquiry', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      router.push(`/admission/thank-you?ref=${encodeURIComponent(res.reference)}`);
    } catch (e) {
      const err = e as ApiError;
      const data = err.data as { error?: string; fields?: FieldErr[] } | undefined;
      if (data?.fields?.length) {
        const map: Record<string, string> = {
          invalid_name: s('admission.errName'),
          invalid_phone: s('admission.errPhone'),
          invalid_class: s('admission.errClass'),
          too_long: s('admission.errMessage'),
        };
        const next: Record<string, string> = {};
        for (const f of data.fields) next[f.field] = map[f.code] ?? s('common.required');
        setErrors(next);
      } else {
        setFormErr(s('common.error'));
      }
    } finally {
      setBusy(false);
    }
  }

  if (loadErr) {
    return (
      <Card className="p-8 text-center text-sm text-slate-600">
        <p>{s('common.error')}</p>
        <Button className="mt-4" onClick={() => window.location.reload()}>
          {s('common.retry')}
        </Button>
      </Card>
    );
  }

  if (!cfg) {
    return <Card className="p-8 text-center text-sm text-slate-500">{s('common.loading')}</Card>;
  }

  return (
    <Card className="p-6 sm:p-8">
      <header className="mb-6 border-b border-slate-100 pb-5">
        <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
          {s('app.name')}
        </p>
        <h1 className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl">
          {cfg.school_display_name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{s('admission.subtitle')}</p>
      </header>

      {cfg.classes.length === 0 ? (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">{s('admission.noClasses')}</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label={s('admission.studentName')} htmlFor="student_name" error={errors.student_name}>
            <Input
              id="student_name"
              name="student_name"
              autoComplete="name"
              value={form.student_name}
              onChange={(e) => set('student_name', e.target.value)}
              required
            />
          </Field>

          {show('parent_name') && (
            <Field label={s('admission.parentName')} htmlFor="parent_name" error={errors.parent_name}>
              <Input
                id="parent_name"
                name="parent_name"
                value={form.parent_name}
                onChange={(e) => set('parent_name', e.target.value)}
              />
            </Field>
          )}

          <Field
            label={s('admission.phone')}
            hint={s('admission.phoneHint')}
            htmlFor="phone"
            error={errors.phone}
          >
            <Input
              id="phone"
              name="phone"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={13}
              value={form.phone}
              onChange={(e) => set('phone', e.target.value)}
              required
            />
          </Field>

          <Field label={s('admission.class')} htmlFor="class" error={errors.class}>
            <Select
              id="class"
              name="class"
              value={form.class}
              onChange={(e) => set('class', e.target.value)}
              required
            >
              <option value="">{s('admission.classPlaceholder')}</option>
              {cfg.classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>

          {show('message') && (
            <Field
              label={`${s('admission.message')} (${s('common.optional')})`}
              htmlFor="message"
              error={errors.message}
            >
              <Textarea
                id="message"
                name="message"
                maxLength={500}
                placeholder={s('admission.messagePlaceholder')}
                value={form.message}
                onChange={(e) => set('message', e.target.value)}
              />
            </Field>
          )}

          {formErr && (
            <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{formErr}</p>
          )}

          <Button type="submit" disabled={busy} className="w-full">
            {busy ? s('admission.submitting') : s('admission.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}
