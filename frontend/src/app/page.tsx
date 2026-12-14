'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity, GitFork, Plus, RefreshCw, Server, Terminal } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type {
  AnalyticsOverviewResponse,
  AuthUser,
  AutoDiagnoseResponse,
  DashboardSummary,
  ManagedDevice,
} from '@/lib/types';

export default function NocDashboardPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsOverviewResponse | null>(null);
  const [devicesList, setDevicesList] = useState<ManagedDevice[]>([]);
  const [loading, setLoading] = useState(true);

  // One-Click Auto-Diagnose Quick Bar
  const [diagDeviceId, setDiagDeviceId] = useState('');
  const [diagSubscriber, setDiagSubscriber] = useState('');
  const [diagResult, setDiagResult] = useState<AutoDiagnoseResponse | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);

  const loadData = useCallback(async () => {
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

      const [dash, ana, devs] = await Promise.all([
        wispApi.dashboardSummary(),
        wispApi.analyticsOverview().catch(() => null),
        wispApi.managedDevices().catch(() => ({ devices: [] })),
      ]);
      setSummary(dash);
      setAnalytics(ana);
      setDevicesList(devs.devices);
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
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAutoDiagnose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diagDeviceId && !diagSubscriber) return;
    setDiagBusy(true);
    setDiagError(null);
    try {
      const res = await wispApi.autoDiagnose({
        ...(diagDeviceId ? { device_id: Number(diagDeviceId) } : {}),
        ...(diagSubscriber ? { subscriber_username: diagSubscriber.trim() } : {}),
      });
      setDiagResult(res);
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Diagnose failed');
    } finally {
      setDiagBusy(false);
    }
  };

  if (!user || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0c0e] text-xs text-zinc-400">
        {t.loading}
      </div>
    );
  }

  const stats = summary?.stats;

  return (
    <AppShell user={user}>
      <div className="space-y-3 text-xs">
        {/* Swiss Hardware 3-Channel Oscilloscope Strip */}
        <section className="grid grid-cols-1 divide-y divide-[#242832] rounded border border-[#242832] bg-[#131519] sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:divide-x-reverse">
          <div className="p-3">
            <div className="flex items-center justify-between font-mono text-zinc-400">
              <span>CH1 // NETWORK_HEALTH</span>
              <span className="font-bold text-emerald-400 tabular-nums">
                {stats?.health_percent ?? 100}%
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-4 font-mono tabular-nums">
              <span className="text-lg font-bold text-white">{stats?.up_devices ?? 0}</span>
              <span className="text-zinc-500">/ {stats?.total_devices ?? 0} {t.onlineDevices}</span>
            </div>
          </div>

          <div className="p-3">
            <div className="flex items-center justify-between font-mono text-zinc-400">
              <span>CH2 // OUTAGE_PROBE</span>
              <span className="font-bold text-rose-400 tabular-nums">
                {stats?.down_devices ?? 0} DOWN · {stats?.critical_down ?? 0} CRIT
              </span>
            </div>
            <svg viewBox="0 0 180 34" className="mt-1.5 h-8 w-full">
              <line x1="0" y1="17" x2="180" y2="17" stroke="#242832" strokeDasharray="2 2" />
              <polyline
                fill="none"
                stroke={(stats?.down_devices ?? 0) > 0 ? '#f43f5e' : '#10b981'}
                strokeWidth="1.5"
                points="0,22 25,20 50,21 75,18 100,22 125,19 150,21 180,20"
              />
            </svg>
          </div>

          <div className="flex flex-col justify-between p-3">
            <div className="flex items-center justify-between font-mono text-zinc-400">
              <span>CH3 // FLAPS &amp; CONTROL</span>
              <div className="flex items-center gap-1.5">
                <Link
                  href="/devices"
                  className="inline-flex items-center gap-1 rounded bg-brand-500 px-2 py-0.5 font-sans font-bold text-white hover:bg-brand-600"
                >
                  <Plus className="h-3 w-3" />
                  {t.addDeviceBtn}
                </Link>
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2 py-0.5 font-sans text-zinc-300 hover:border-brand-500"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t.refresh}
                </button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
              <div className="flex items-center gap-3">
                <span className="text-amber-400">
                  {analytics?.flaps.length ?? 0} {t.flapsWord}
                </span>
                <span className="text-brand-500" dir="ltr">
                  {analytics?.capacity_warnings.length ?? 0} &ge;70%
                </span>
              </div>
              <div className="flex items-center gap-2 font-sans">
                <Link href="/devices" className="inline-flex items-center gap-1 text-zinc-300 hover:text-brand-500">
                  <Server className="h-3 w-3" />
                  {t.navDevicesControl}
                </Link>
                <Link href="/tree" className="inline-flex items-center gap-1 text-zinc-300 hover:text-brand-500">
                  <GitFork className="h-3 w-3" />
                  {t.navTree}
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* One-Click Auto-Diagnose Bar */}
        <section className="rounded border border-[#242832] bg-[#131519] p-3">
          <form onSubmit={handleAutoDiagnose} className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono font-bold text-brand-500">
              <Terminal className="h-4 w-4" />
              {t.autoDiagnoseBtn}
            </span>
            <select
              value={diagDeviceId}
              onChange={(e) => setDiagDeviceId(e.target.value)}
              className="min-w-[200px] rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white outline-none focus:border-brand-500"
            >
              <option value="">{t.selectDeviceOption}</option>
              {devicesList.map((dev) => (
                <option key={dev.device_id} value={dev.device_id}>
                  {dev.display} ({dev.hostname})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={diagSubscriber}
              onChange={(e) => setDiagSubscriber(e.target.value)}
              placeholder={t.pppoeUsernameLabel}
              className="min-w-[180px] flex-1 rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white outline-none focus:border-brand-500"
            />
            <button
              type="submit"
              disabled={diagBusy}
              className="rounded bg-brand-500 px-3.5 py-1.5 font-bold text-white hover:bg-brand-600 disabled:opacity-50"
            >
              {diagBusy ? t.running : t.runDiagnostic}
            </button>
          </form>

          {diagError && (
            <div className="mt-2 rounded border border-rose-500/40 bg-rose-950/30 p-2 text-rose-200">
              {diagError}
            </div>
          )}

          {diagResult && (
            <div className="mt-3 rounded border border-[#242832] bg-[#07080a] p-3 font-mono">
              <div className="font-sans font-bold text-white">
                [{diagResult.verdict_code}] {diagResult.verdict_summary}
              </div>
              {diagResult.path.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                  {diagResult.path.map((hop, i) => (
                    <span key={hop.device_id} className="flex items-center gap-1">
                      {i > 0 && <span className="text-zinc-600">→</span>}
                      <span
                        className={`rounded border px-2 py-0.5 ${
                          hop.effective_status === 'up'
                            ? 'border-emerald-500/30 text-emerald-300'
                            : 'border-rose-500/40 text-rose-300'
                        }`}
                      >
                        {hop.name} ({hop.rtt_ms ?? '—'}ms)
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Split Grid: Active Outages Table + 24h Heatmap */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <section className="overflow-hidden rounded border border-[#242832] bg-[#131519]">
            <div className="flex items-center justify-between border-b border-[#242832] bg-[#1b1e24]/50 px-3 py-2 font-bold text-white">
              <span className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5 text-rose-400" />
                {t.activeOutages}
              </span>
              <span className="font-mono text-zinc-400">{summary?.active_outages.length ?? 0}</span>
            </div>

            {!summary?.active_outages.length ? (
              <div className="p-4 text-emerald-400">{t.noActiveOutages}</div>
            ) : (
              <table className="w-full border-collapse text-start">
                <thead className="border-b border-[#242832] bg-[#0e1014] text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 text-start">{t.deviceColLabel}</th>
                    <th className="px-3 py-2 text-start">{t.siteColLabel}</th>
                    <th className="px-3 py-2 text-end">{t.lastSeen}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242832]">
                  {summary.active_outages.map((item) => (
                    <tr
                      key={item.device_id}
                      onClick={() => router.push('/tree')}
                      className="cursor-pointer hover:bg-[#1b1e24]/60"
                    >
                      <td className="px-3 py-2 font-mono font-semibold text-rose-300">
                        {item.name}
                        {item.effective_status === 'unreachable_via_parent' && item.root_cause_device_name && (
                          <span className="ms-2 font-sans text-[10px] text-zinc-400">
                            ({t.viaParent} {item.root_cause_device_name})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-zinc-300">{item.site_name}</td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums text-zinc-400" dir="ltr">
                        {item.last_seen_at
                          ? new Date(item.last_seen_at).toLocaleString(locale)
                          : t.unknown}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="overflow-hidden rounded border border-[#242832] bg-[#131519]">
            <div className="border-b border-[#242832] bg-[#1b1e24]/50 px-3 py-2 font-bold text-white">
              {t.heatmapTitle}
            </div>
            <div className="space-y-2 p-3">
              {!analytics?.heatmap_24h.length ? (
                <div className="text-zinc-500">{t.noDevicesFound}</div>
              ) : (
                analytics.heatmap_24h.slice(0, 10).map((row) => (
                  <div key={row.site_name} className="flex items-center gap-2">
                    <span className="w-28 truncate text-zinc-300">{row.site_name}</span>
                    <div className="flex flex-1 gap-[2px]">
                      {row.hours.map((st, idx) => (
                        <span
                          key={idx}
                          className={`h-4 flex-1 rounded-[1px] ${
                            st === 'down'
                              ? 'bg-rose-500'
                              : st === 'warn'
                                ? 'bg-amber-400'
                                : 'bg-emerald-500/40'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
