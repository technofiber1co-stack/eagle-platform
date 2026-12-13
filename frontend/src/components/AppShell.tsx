'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Activity, GitFork, LogOut, Map, RadioTower, Wrench } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { wispApi } from '@/lib/api';
import type { AuthUser } from '@/lib/types';
import { LanguageSwitcher } from './LanguageSwitcher';

interface AppShellProps {
  user: AuthUser;
  children: React.ReactNode;
}

export function AppShell({ user, children }: AppShellProps) {
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const isFieldTech = user.primary_role === 'wisp-field-tech';

  const handleLogout = async () => {
    await wispApi.logout();
    router.replace('/login');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-900/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600/20 text-brand-500 ring-1 ring-brand-500/40">
              <RadioTower className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">{t.brandName}</div>
              <div className="text-[11px] text-slate-400">
                {user.realname} · <span className="text-brand-500">{user.primary_role}</span>
              </div>
            </div>
          </div>

          <nav className="flex items-center gap-2">
            {!isFieldTech && (
              <>
                <Link
                  href="/"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    pathname === '/'
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Activity className="h-4 w-4" />
                  {t.navDashboard}
                </Link>
                <Link
                  href="/tree"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    pathname === '/tree'
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <GitFork className="h-4 w-4" />
                  {t.navTree}
                </Link>
                <Link
                  href="/map"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    pathname === '/map'
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Map className="h-4 w-4" />
                  {t.navMap}
                </Link>
              </>
            )}
            <Link
              href="/tech"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                pathname === '/tech'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Wrench className="h-4 w-4" />
              {t.navTechView}
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <button
              type="button"
              onClick={handleLogout}
              title={t.logout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-rose-500/60 hover:bg-rose-950/50 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
