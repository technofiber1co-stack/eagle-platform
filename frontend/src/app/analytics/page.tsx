'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BellRing, Flame, Gauge, RefreshCw, Zap } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type {
  AlertIncident,
  AlertRule,
  AnalyticsOverviewResponse,
  AuthUser,
} from '@/lib/types';

export default function AnalyticsAndAlertsPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(null);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [incidents, setIncidents] = useState<AlertIncident[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const meRes = user ? { user } : await wispApi.me();
      if (!user) {
        if (meRes.user.primary_role === 'wisp-field-tech') {
          router.replace('/tech');
          return;
        }
        setUser(meRes.user);
      }

      const [ov, rl, inc] = await Promise.all([
        wispApi.analyticsOverview(),
        wispApi.alertRules(),
        wispApi.alertIncidents(),
      ]);
      setOverview(ov);
      setRules(rl.rules);
      setIncidents(inc.incidents);
    } catch {
      router.replace('/login');
    } finally {
      setLoading(false);
    }
  }, [router, user]);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace('/login');
      return;
    }
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleEvaluateNow = async () => {
    await wispApi.evaluateAlerts();
    await loadAll();
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0c0e] text-xs text-zinc-400">
        {t.loading}
      </div>
    );
  }

  return (
    <AppShell user={user}>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242832] bg-[#131519] px-3 py-2">
          <div>
            <span className="font-bold text-white">{t.analyticsTitle}</span>
            <span className="ms-2 hidden text-zinc-400 sm:inline">— {t.analyticsSubtitle}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleEvaluateNow()}
              className="inline-flex items-center gap-1 rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
            >
              <Zap className="h-3.5 w-3.5" />
              {t.evaluateAlertsBtn}
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1.5 text-zinc-200 hover:border-brand-500"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              {t.refresh}
            </button>
          </div>
        </div>

        {/* 24h Site Health Heatmap */}
        <section className="rounded border border-[#242832] bg-[#131519] p-3">
          <div className="mb-2.5 font-bold text-white">{t.heatmapTitle}</div>
          <div className="space-y-1.5">
            {overview?.heatmap_24h.map((row) => (
              <div key={row.site_name} className="flex items-center gap-3">
                <span className="w-36 truncate text-zinc-300">{row.site_name}</span>
                <div className="flex flex-1 gap-[2px]">
                  {row.hours.map((h, i) => (
                    <span
                      key={i}
                      className={`h-4 flex-1 rounded-[1px] ${
                        h === 'down'
                          ? 'bg-rose-500'
                          : h === 'warn'
                            ? 'bg-amber-400'
                            : 'bg-emerald-500/40'
                      }`}
                    />
                  ))}
                </div>
                <span className="w-24 text-end font-mono tabular-nums text-zinc-400">
                  {row.counts.up}↑ / {row.counts.down}↓
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Flapping & Capacity Planning Grid */}
        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded border border-[#242832] bg-[#131519]">
            <div className="flex items-center gap-1.5 border-b border-[#242832] bg-[#1b1e24]/50 px-3 py-2 font-bold text-white">
              <Flame className="h-3.5 w-3.5 text-amber-400" />
              {t.flapsTitle}
            </div>
            <div className="divide-y divide-[#242832] p-2">
              {!overview?.flaps.length ? (
                <div className="p-2 text-zinc-500">0 flapping nodes in last 24h.</div>
              ) : (
                overview.flaps.map((f) => (
                  <div key={f.device_id} className="flex justify-between px-2 py-1.5 font-mono">
                    <span className="text-white">{f.name}</span>
                    <span className="text-amber-400">{f.outage_count} drops</span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded border border-[#242832] bg-[#131519]">
            <div className="flex items-center gap-1.5 border-b border-[#242832] bg-[#1b1e24]/50 px-3 py-2 font-bold text-white">
              <Gauge className="h-3.5 w-3.5 text-brand-500" />
              {t.capacityTitle}
            </div>
            <div className="divide-y divide-[#242832] p-2">
              {!overview?.capacity_warnings.length ? (
                <div className="p-2 text-zinc-500">All links below 70% threshold.</div>
              ) : (
                overview.capacity_warnings.map((cw) => (
                  <div
                    key={`${cw.device_id}-${cw.interface}`}
                    className="flex justify-between px-2 py-1.5 font-mono"
                  >
                    <span className="text-white">
                      {cw.device_name} · {cw.interface}
                    </span>
                    <span className="text-brand-500">
                      {cw.utilization_pct}% ({cw.peak_mbps}/{cw.capacity_mbps}M)
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Graduated Alert Rules & Incidents */}
        <section className="rounded border border-[#242832] bg-[#131519]">
          <div className="flex items-center gap-1.5 border-b border-[#242832] bg-[#1b1e24]/50 px-3 py-2 font-bold text-white">
            <BellRing className="h-3.5 w-3.5 text-brand-500" />
            {t.alertsTitle} ({rules.length} rules · {incidents.length} incidents)
          </div>
          <div className="divide-y divide-[#242832]">
            {incidents.map((inc) => (
              <div key={inc.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono">
                <span className="text-white">{inc.summary || `Device #${inc.device_id}`}</span>
                <span
                  className={`rounded px-2 py-0.5 ${
                    inc.state === 'active' || inc.state === 'escalated'
                      ? 'bg-rose-500/20 text-rose-300'
                      : inc.state === 'suppressed'
                        ? 'bg-zinc-800 text-zinc-400'
                        : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {inc.state}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
