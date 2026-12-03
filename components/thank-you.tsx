'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/client';
import { normalizeLocale, t, type Locale } from '@/lib/strings';
import { Card } from '@/components/ui';

export default function ThankYou() {
  const params = useSearchParams();
  const reference = params.get('ref') ?? '';
  const [locale, setLocale] = useState<Locale>('hi');
  const [school, setSchool] = useState('');

  useEffect(() => {
    api<{ locale: string; school_display_name: string }>('/api/public/config')
      .then((c) => {
        setLocale(normalizeLocale(c.locale));
        setSchool(c.school_display_name);
      })
      .catch(() => undefined);
  }, []);

  const s = useMemo(() => t(locale), [locale]);

  return (
    <Card className="p-8 text-center">
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">
        ✓
      </div>
      <h1 className="text-2xl font-bold text-slate-900">{s('thanks.title')}</h1>
      {school && <p className="mt-1 text-sm font-medium text-slate-500">{school}</p>}
      <p className="mt-3 text-sm text-slate-600">{s('thanks.subtitle')}</p>

      {reference && (
        <div className="mt-6 rounded-2xl border border-dashed border-indigo-200 bg-indigo-50/60 p-5">
          <p className="text-xs font-semibold tracking-wide text-indigo-700 uppercase">
            {s('thanks.reference')}
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-wide text-indigo-900">
            {reference}
          </p>
          <p className="mt-1 text-xs text-indigo-700/70">{s('thanks.referenceHint')}</p>
        </div>
      )}

      <Link
        href="/admission"
        className="mt-6 inline-block rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
      >
        {s('thanks.another')}
      </Link>
    </Card>
  );
}
