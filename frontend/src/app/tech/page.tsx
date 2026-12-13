'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, RefreshCw, Search, Wifi, WifiOff } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type { AuthUser, TechSite } from '@/lib/types';

/**
 * Dedicated Field Technician Interface:
 * Strictly displays ONLY: Device Tree + Online/Offline Status + Last Seen Before Offline.
 */
export default function FieldTechPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sites, setSites] = useState<TechSite[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'online' | 'offline'>('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(true);

  const loadTree = useCallback(
    async (currentSearch = search, currentStatus = statusFilter) => {
      setLoading(true);
      try {
        const meRes = user ? { user } : await wispApi.me();
        if (!user) setUser(meRes.user);

        const res = await wispApi.techTree({
          search: currentSearch,
          status: currentStatus,
        });
        setSites(res.sites);

        setExpanded((prev) => {
          const next = { ...prev };
          for (const s of res.sites) {
            if (next[s.site_name] === undefined) {
              next[s.site_name] = s.offline_count > 0 || res.sites.length <= 3;
            }
          }
          return next;
        });
      } catch {
        router.replace('/login');
      } finally {
        setLoading(false);
      }
    },
    [router, search, statusFilter, user],
  );

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace('/login');
      return;
    }
    void loadTree();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!autoRefresh || !user) return;
    const timer = setInterval(() => void loadTree(search, statusFilter), 15000);
    return () => clearInterval(timer);
  }, [autoRefresh, loadTree, search, statusFilter, user]);

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        {t.loading}
      </div>
    );
  }

  return (
    <AppShell user={user}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white sm:text-xl">{t.techTitle}</h1>
          <p className="mt-0.5 text-xs text-slate-400">{t.techSubtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="h-3.5 w-3.5 accent-brand-600"
            />
            {t.autoRefresh15s}
          </label>

          <button
            type="button"
            onClick={() => void loadTree(search, statusFilter)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-brand-500"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.refresh}
          </button>
        </div>
      </div>

      {/* Search & Online/Offline Filter Bar */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              const next = e.target.value;
              setSearch(next);
              void loadTree(next, statusFilter);
            }}
            placeholder={t.searchDevices}
            className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2.5 pe-3 ps-9 text-sm text-white outline-none transition focus:border-brand-500"
          />
        </div>

        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1">
          {(['', 'offline', 'online'] as const).map((opt) => {
            const label =
              opt === '' ? t.filterAll : opt === 'online' ? t.filterOnline : t.filterOffline;
            return (
              <button
                key={opt || 'all'}
                type="button"
                onClick={() => {
                  setStatusFilter(opt);
                  void loadTree(search, opt);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  statusFilter === opt
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Simplified Site -> Device Tree */}
      {!sites.length && !loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center text-sm text-slate-400">
          {t.noDevicesFound}
        </div>
      ) : (
        <div className="space-y-3">
          {sites.map((site) => {
            const isOpen = !!expanded[site.site_name];
            return (
              <div
                key={site.site_name}
                className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/75"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) => ({
                      ...prev,
                      [site.site_name]: !isOpen,
                    }))
                  }
                  className="flex w-full items-center justify-between px-4 py-3 text-start transition hover:bg-slate-800/60"
                >
                  <div className="flex items-center gap-2 font-semibold text-white">
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    )}
                    <span className="text-sm">{site.site_name}</span>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-medium">
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-emerald-300">
                      {site.online_count} {t.filterOnline}
                    </span>
                    {site.offline_count > 0 && (
                      <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-rose-300">
                        {site.offline_count} {t.filterOffline}
                      </span>
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="divide-y divide-slate-800/80 border-t border-slate-800">
                    {site.devices.map((dev) => {
                      const isOnline = dev.status === 'online';
                      return (
                        <div
                          key={dev.device_id}
                          style={{ paddingInlineStart: dev.parent_device_id ? '28px' : '16px' }}
                          className="flex flex-wrap items-center justify-between gap-2 py-3 pe-4"
                        >
                          <div className="flex items-center gap-2.5">
                            {isOnline ? (
                              <Wifi className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <WifiOff className="h-4 w-4 text-rose-400" />
                            )}
                            <span className="text-sm font-medium text-slate-100">{dev.name}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
                                isOnline
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isOnline ? 'bg-emerald-400' : 'bg-rose-400'
                                }`}
                              />
                              {isOnline ? t.onlineDevices : t.offlineDevices}
                            </span>

                            {!isOnline && (
                              <span className="text-slate-400">
                                {t.lastSeen}:{' '}
                                <span className="font-mono text-rose-200">
                                  {dev.last_seen_before_offline
                                    ? new Date(dev.last_seen_before_offline).toLocaleString(locale)
                                    : t.unknown}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
