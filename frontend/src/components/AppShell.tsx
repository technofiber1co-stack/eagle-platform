'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Command,
  GitFork,
  Headset,
  LogOut,
  Radar,
  Search,
  Server,
  Wrench,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { wispApi } from '@/lib/api';
import type { AuthUser, DashboardSummary } from '@/lib/types';
import { LanguageSwitcher } from './LanguageSwitcher';

interface AppShellProps {
  user: AuthUser;
  children: React.ReactNode;
}

export function VortexLogo() {
  return (
    <svg viewBox="0 0 32 32" className="h-5 w-5 text-brand-500" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <circle cx="16" cy="16" r="10" />
      <circle cx="16" cy="16" r="3.5" />
      <path d="M16 3v4M16 25v4M3 16h4M25 16h4" />
    </svg>
  );
}

export function AppShell({ user, children }: AppShellProps) {
  const { t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const isFieldTech = user.primary_role === 'wisp-field-tech';

  const [ticker, setTicker] = useState<DashboardSummary['stats'] | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');

  useEffect(() => {
    if (isFieldTech) return;
    wispApi
      .dashboardSummary()
      .then((res) => setTicker(res.stats))
      .catch(() => {});
  }, [isFieldTech]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navItems = isFieldTech
    ? [{ href: '/tech', label: t.navTechView, icon: Wrench }]
    : [
        { href: '/', label: t.navDashboard, icon: Activity },
        { href: '/devices', label: t.navDevicesControl, icon: Server },
        { href: '/tree', label: t.navTree, icon: GitFork },
        { href: '/map', label: t.navMap, icon: Radar },
        { href: '/support', label: t.navSupport, icon: Headset },
        { href: '/analytics', label: t.navAnalytics, icon: BarChart3 },
        { href: '/tech', label: t.navTechView, icon: Wrench },
      ];

  const handleLogout = async () => {
    await wispApi.logout();
    router.replace('/login');
  };

  const filteredNav = navItems.filter((item) =>
    item.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()),
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0b0c0e] text-zinc-100">
      {/* 44px Swiss Command Header */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[#242832] bg-[#131519] px-3 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded border border-brand-500/40 bg-brand-500/15">
            <VortexLogo />
          </div>
          <span className="font-mono text-sm font-bold tracking-tight text-white">
            {t.brandName}
          </span>
          <span className="hidden text-zinc-600 sm:inline">/</span>
          <span className="hidden text-zinc-400 sm:inline">
            {navItems.find((n) => n.href === pathname)?.label ?? t.brandSubtitle}
          </span>
        </div>

        {/* Live Macro Status Ticker */}
        {!isFieldTech && ticker && (
          <div className="hidden items-center gap-4 font-mono tabular-nums lg:flex">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {ticker.up_devices} UP
            </span>
            <span className="flex items-center gap-1.5 text-rose-400">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
              {ticker.down_devices} DOWN
            </span>
            <span className="text-amber-400">{ticker.critical_down} CRIT</span>
            <span className="text-zinc-400">{ticker.health_percent}%</span>
          </div>
        )}

        <div className="flex items-center gap-2">
          {!isFieldTech && (
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden items-center gap-2 rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1 text-zinc-400 transition hover:border-brand-500/60 hover:text-zinc-200 md:inline-flex"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{t.cmdSearchPlaceholder}</span>
              <kbd className="rounded border border-[#2d323e] bg-[#131519] px-1 font-mono text-[10px] text-zinc-300">
                Ctrl K
              </kbd>
            </button>
          )}
          <LanguageSwitcher />
          <button
            type="button"
            onClick={handleLogout}
            title={t.logout}
            className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1 text-zinc-300 transition hover:border-rose-500/50 hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.logout}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex flex-1 overflow-hidden">
        {/* Persistent Slim Sidebar (Hidden for Field Techs) */}
        {!isFieldTech && (
          <aside className="hidden w-48 shrink-0 flex-col justify-between border-e border-[#242832] bg-[#131519] p-2 md:flex">
            <nav className="space-y-0.5 text-xs">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2.5 rounded px-2.5 py-2 font-medium transition ${
                      active
                        ? 'border-s-2 border-brand-500 bg-[#1b1e24] text-white'
                        : 'text-zinc-400 hover:bg-[#1b1e24]/60 hover:text-zinc-100'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-brand-500' : ''}`} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-[#242832] px-2 pt-2.5 text-[11px] text-zinc-400">
              <div className="truncate font-semibold text-zinc-200">{user.realname}</div>
              <div className="font-mono text-brand-500">{user.primary_role}</div>
            </div>
          </aside>
        )}

        {/* Scrollable Content Canvas */}
        <main className="dot-grid flex-1 overflow-y-auto p-3 sm:p-4 pb-16 md:pb-4">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav (for < md screens) */}
      {!isFieldTech && (
        <nav className="fixed bottom-0 start-0 end-0 z-30 flex items-center gap-1 overflow-x-auto border-t border-[#242832] bg-[#131519]/95 px-2 py-1.5 backdrop-blur md:hidden">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] ${
                  active ? 'text-brand-500 font-semibold' : 'text-zinc-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="max-w-[56px] truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      )}

      {/* Ctrl+K Command Palette Modal */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-20 backdrop-blur-sm"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded border border-[#333946] bg-[#131519] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-[#242832] px-3 py-2.5">
              <Command className="h-4 w-4 text-brand-500" />
              <input
                autoFocus
                type="text"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder={t.cmdSearchPlaceholder}
                className="flex-1 bg-transparent text-xs text-white outline-none"
              />
              <button type="button" onClick={() => setCmdOpen(false)} className="text-zinc-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-[#242832] p-1">
              {filteredNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      router.push(item.href);
                    }}
                    className="flex w-full items-center justify-between rounded px-3 py-2 text-start text-xs text-zinc-200 hover:bg-[#1b1e24]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-brand-500" />
                      {item.label}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500">{item.href}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
