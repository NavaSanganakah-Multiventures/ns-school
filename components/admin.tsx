'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api, type ApiError } from '@/lib/client';
import { normalizeLocale, t, type Locale } from '@/lib/strings';
import type { NavItem } from '@/core/modules/types';

interface Me {
  user: { id: string; email: string; role: string };
  tenant: { slug: string; name: string; display_name: string; locale: string };
}

interface NavResponse {
  nav: NavItem[];
}

interface AdminCtx {
  locale: Locale;
  s: (key: string) => string;
  me: Me | null;
  nav: NavItem[];
}

const Ctx = createContext<AdminCtx>({
  locale: 'hi',
  s: t('hi'),
  me: null,
  nav: [],
});

export function useAdmin(): AdminCtx {
  return useContext(Ctx);
}

export default function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [nav, setNav] = useState<NavItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [meRes, navRes] = await Promise.all([api<Me>('/api/me'), api<NavResponse>('/api/nav')]);
        if (!alive) return;
        setMe(meRes);
        setNav(navRes.nav);
        setReady(true);
      } catch (e) {
        const err = e as ApiError;
        if (!alive) return;
        if (err.status === 401) router.replace('/login');
        else setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  const locale: Locale = normalizeLocale(me?.tenant.locale);
  const s = useMemo(() => t(locale), [locale]);

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/login');
    }
  }

  if (!ready) {
    return <div className="p-10 text-center text-sm text-slate-500">{t(locale)('common.loading')}</div>;
  }

  return (
    <Ctx.Provider value={{ locale, s, me, nav }}>
      <div className="flex min-h-screen">
        {/* Sidebar: generated from enabled modules' manifests */}
        <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white p-4 sm:block">
          <div className="mb-6 px-2">
            <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
              {s('app.name')}
            </p>
            <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
              {me?.tenant.display_name ?? ''}
            </p>
          </div>
          <nav className="space-y-1">
            {nav.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <a
                  key={item.id}
                  href={item.href}
                  className={`block rounded-xl px-3 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {locale === 'en' ? item.label.en : item.label.hi}
                </a>
              );
            })}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {nav.find((n) => pathname.startsWith(n.href))?.label[locale] ?? s('admin.title')}
              </p>
              <p className="truncate text-xs text-slate-500">{me?.user.email}</p>
            </div>
            <button
              onClick={logout}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {s('common.logout')}
            </button>
          </header>
          <main className="flex-1 p-4 sm:p-6">{children}</main>
        </div>
      </div>
    </Ctx.Provider>
  );
}
