'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, type ApiError } from '@/lib/client';
import { normalizeLocale, t, type Locale } from '@/lib/strings';
import { Button, Card, Field, Input } from '@/components/ui';

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [locale, setLocale] = useState<Locale>('hi');
  const [school, setSchool] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ locale: string; school_display_name: string }>('/api/public/config')
      .then((c) => {
        setLocale(normalizeLocale(c.locale));
        setSchool(c.school_display_name);
      })
      .catch(() => undefined);
  }, []);

  const s = useMemo(() => t(locale), [locale]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErr(s('login.errEmpty'));
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      router.replace('/enquiry');
      router.refresh();
    } catch (e) {
      const err = e as ApiError;
      setErr(err.status === 401 ? s('login.errCredentials') : s('common.error'));
      setBusy(false);
    }
  }

  return (
    <Card className="p-6 sm:p-8">
      <div className="mb-6">
        <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
          {s('app.name')}
        </p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">{s('login.title')}</h1>
        {school && <p className="mt-1 text-sm text-slate-500">{school}</p>}
      </div>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label={s('login.email')} htmlFor="email">
          <Input
            id="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label={s('login.password')} htmlFor="password">
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {err && <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{err}</p>}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? s('login.submitting') : s('login.submit')}
        </Button>
      </form>
    </Card>
  );
}
