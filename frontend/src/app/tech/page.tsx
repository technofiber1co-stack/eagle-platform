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
      <div className="flex min-h-screen items-center justify-center bg-[#0b0c0e] text-xs text-zinc-400">
        {t.loading}
      </div>
    );
  }

  return (
    <AppShell user={user}>
      <div className="mx-auto max-w-4xl space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242832] bg-[#131519] px-3 py-2.5">
          <div>
            <h1 className="text-sm font-bold text-white">{t.techTitle}</h1>
            <p className="text-[11px] text-zinc-400">{t.techSubtitle}</p>
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1 text-zinc-300">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="h-3.5 w-3.5 accent-brand-500"
              />
              {t.autoRefresh15s}
            </label>

            <button
              type="button"
              onClick={() => void loadTree(search, statusFilter)}
              className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1 text-zinc-200 hover:border-brand-500"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              {t.refresh}
            </button>
          </div>
        </div>

        {/* Search & Online/Offline Filter */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                const next = e.target.value;
                setSearch(next);
                void loadTree(next, statusFilter);
              }}
              placeholder={t.searchDevices}
              className="w-full rounded border border-[#242832] bg-[#131519] py-2 pe-3 ps-8 text-white outline-none focus:border-brand-500"
            />
          </div>

          <div className="inline-flex rounded border border-[#242832] bg-[#131519] p-0.5">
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
                  className={`rounded px-3 py-1.5 font-semibold transition ${
                    statusFilter === opt ? 'bg-brand-500 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Site -> Device Tree (Status + Last Seen Before Offline ONLY) */}
        {!sites.length && !loading ? (
          <div className="rounded border border-[#242832] bg-[#131519] p-6 text-center text-zinc-400">
            {t.noDevicesFound}
          </div>
        ) : (
          <div className="space-y-2">
            {sites.map((site) => {
              const isOpen = !!expanded[site.site_name];
              return (
                <div
                  key={site.site_name}
                  className="overflow-hidden rounded border border-[#242832] bg-[#131519]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpanded((prev) => ({
                        ...prev,
                        [site.site_name]: !isOpen,
                      }))
                    }
                    className="flex w-full items-center justify-between bg-[#1b1e24]/50 px-3 py-2 text-start hover:bg-[#1b1e24]"
                  >
                    <span className="flex items-center gap-1.5 font-bold text-white">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                      )}
                      {site.site_name}
                    </span>

                    <span className="flex items-center gap-2 font-mono tabular-nums text-[11px]">
                      <span className="text-emerald-400">
                        {site.online_count} {t.filterOnline}
                      </span>
                      {site.offline_count > 0 && (
                        <span className="text-rose-400 font-bold">
                          {site.offline_count} {t.filterOffline}
                        </span>
                      )}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-[#242832]/80 border-t border-[#242832]">
                      {site.devices.map((dev) => {
                        const isOnline = dev.status === 'online';
                        return (
                          <div
                            key={dev.device_id}
                            style={{ paddingInlineStart: dev.parent_device_id ? '26px' : '12px' }}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5 pe-3"
                          >
                            <div className="flex items-center gap-2">
                              {isOnline ? (
                                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <WifiOff className="h-3.5 w-3.5 text-rose-400" />
                              )}
                              <span className="font-semibold text-white">{dev.name}</span>
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                              <span
                                className={`font-mono font-bold ${
                                  isOnline ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {isOnline ? t.onlineDevices : t.offlineDevices}
                              </span>

                              {!isOnline && (
                                <span className="text-zinc-400">
                                  {t.lastSeen}:{' '}
                                  <span className="font-mono tabular-nums text-rose-200">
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
      </div>
    </AppShell>
  );
}
