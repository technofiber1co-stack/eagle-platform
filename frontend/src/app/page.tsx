'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, RefreshCw, Server, WifiOff } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type { AuthUser, DashboardSummary } from '@/lib/types';

export default function NocDashboardPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const meRes = await wispApi.me();
      if (meRes.user.primary_role === 'wisp-field-tech') {
        router.replace('/tech');
        return;
      }
      setUser(meRes.user);
      const dash = await wispApi.dashboardSummary();
      setSummary(dash);
    } catch {
      router.replace('/login');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace('/login');
      return;
    }
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        {t.loading}
      </div>
    );
  }

  const stats = summary?.stats;

  return (
    <AppShell user={user}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">{t.navDashboard}</h1>
          <p className="mt-1 text-xs text-slate-400">{t.phaseNotice}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-brand-500 hover:text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t.refresh}
        </button>
      </div>

      {/* PRTG-inspired KPI Cards */}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <KpiCard
          label={t.totalDevices}
          value={stats?.total_devices ?? 0}
          icon={<Server className="h-5 w-5 text-slate-300" />}
          tone="neutral"
        />
        <KpiCard
          label={t.onlineDevices}
          value={stats?.up_devices ?? 0}
          icon={<CheckCircle2 className="h-5 w-5 text-emerald-400" />}
          tone="green"
        />
        <KpiCard
          label={t.offlineDevices}
          value={stats?.down_devices ?? 0}
          icon={<WifiOff className="h-5 w-5 text-rose-400" />}
          tone="red"
        />
        <KpiCard
          label={t.criticalDown}
          value={stats?.critical_down ?? 0}
          icon={<AlertTriangle className="h-5 w-5 text-amber-400" />}
          tone="amber"
        />
        <KpiCard
          label={t.networkHealth}
          value={`${stats?.health_percent ?? 100}%`}
          icon={<CheckCircle2 className="h-5 w-5 text-brand-500" />}
          tone="brand"
        />
      </div>

      {/* Active Outages Panel */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <h2 className="mb-3 text-sm font-semibold text-white">{t.activeOutages}</h2>
        {!summary?.active_outages.length ? (
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-4 text-xs text-emerald-300">
            {t.noActiveOutages}
          </div>
        ) : (
          <div className="space-y-2">
            {summary.active_outages.map((item) => (
              <div
                key={item.device_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-950/20 px-4 py-3"
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                    {item.name}
                    {item.critical_tier && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        CRITICAL
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    {item.site_name} · {item.hostname}
                  </div>
                </div>
                <div className="text-xs text-slate-300">
                  {t.lastSeen}:{' '}
                  <span className="font-mono text-rose-200">
                    {item.last_seen_at
                      ? new Date(item.last_seen_at).toLocaleString(locale)
                      : t.unknown}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}

function KpiCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  tone: 'neutral' | 'green' | 'red' | 'amber' | 'brand';
}) {
  const borderClass = {
    neutral: 'border-slate-800',
    green: 'border-emerald-500/30',
    red: 'border-rose-500/30',
    amber: 'border-amber-500/30',
    brand: 'border-brand-500/30',
  }[tone];

  return (
    <div className={`rounded-2xl border ${borderClass} bg-slate-900/80 p-4`}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-slate-400">{label}</span>
        {icon}
      </div>
      <div className="mt-2 text-2xl font-bold text-white">{value}</div>
    </div>
  );
}
