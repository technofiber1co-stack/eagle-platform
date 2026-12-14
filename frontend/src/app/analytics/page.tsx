'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BellRing, CheckCircle2, Flame, Gauge, Plus, RefreshCw, Trash2, Zap } from 'lucide-react';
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
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [ruleName, setRuleName] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState('device_down');
  const [ruleSeverity, setRuleSeverity] = useState<'warning' | 'critical'>('critical');
  const [ruleDelay, setRuleDelay] = useState('30');
  const [ruleEscalate, setRuleEscalate] = useState('300');
  const [ruleChannels, setRuleChannels] = useState<string[]>(['telegram', 'webpush']);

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

  const canManage = user?.primary_role === 'wisp-admin' || user?.primary_role === 'wisp-noc';

  const handleEvaluateNow = async () => {
    setErrorMsg(null);
    try {
      await wispApi.evaluateAlerts();
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Alert evaluation failed');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) return;
    setErrorMsg(null);
    try {
      await wispApi.createAlertRule({
        name: ruleName.trim(),
        severity: ruleSeverity,
        trigger_type: ruleTrigger,
        confirm_delay_sec: Number(ruleDelay) || 30,
        escalate_after_sec: Number(ruleEscalate) || 300,
        suppress_on_parent_down: true,
        channels: ruleChannels.length ? ruleChannels : ['webpush'],
        enabled: true,
      });
      setRuleName('');
      setShowRuleForm(false);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rule creation failed');
    }
  };

  const toggleRule = async (r: AlertRule) => {
    try {
      await wispApi.updateAlertRule(r.id, { enabled: !r.enabled });
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const deleteRule = async (r: AlertRule) => {
    try {
      await wispApi.deleteAlertRule(r.id);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const ackIncident = async (id: number, state: 'resolved' | 'suppressed') => {
    try {
      await wispApi.ackAlertIncident(id, state);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Incident update failed');
    }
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

          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => setShowRuleForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1.5 text-zinc-200 hover:border-brand-500"
                >
                  <Plus className="h-3.5 w-3.5 text-brand-500" />
                  {t.newAlertRuleBtn}
                </button>
                <button
                  type="button"
                  onClick={() => void handleEvaluateNow()}
                  className="inline-flex items-center gap-1 rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {t.evaluateAlertsBtn}
                </button>
              </>
            )}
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

        {errorMsg && (
          <div className="rounded border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-rose-200">
            {errorMsg}
          </div>
        )}

        {showRuleForm && canManage && (
          <form
            onSubmit={handleCreateRule}
            className="grid gap-2 rounded border border-brand-500/40 bg-[#131519] p-3 sm:grid-cols-6"
          >
            <input
              type="text"
              required
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule Name"
              className="sm:col-span-2 rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
            />
            <select
              value={ruleTrigger}
              onChange={(e) => setRuleTrigger(e.target.value)}
              className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
            >
              <option value="device_down">device_down</option>
              <option value="high_latency">high_latency</option>
              <option value="packet_loss">packet_loss</option>
              <option value="rf_degraded">rf_degraded</option>
              <option value="capacity_high">capacity_high</option>
              <option value="flap">flap</option>
            </select>
            <select
              value={ruleSeverity}
              onChange={(e) => setRuleSeverity(e.target.value as 'warning' | 'critical')}
              className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
            >
              <option value="critical">critical</option>
              <option value="warning">warning</option>
            </select>
            <div className="flex gap-1">
              <input
                type="number"
                value={ruleDelay}
                onChange={(e) => setRuleDelay(e.target.value)}
                title="Confirm delay (sec)"
                placeholder="Delay(s)"
                className="w-1/2 rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
              />
              <input
                type="number"
                value={ruleEscalate}
                onChange={(e) => setRuleEscalate(e.target.value)}
                title="Escalate after (sec)"
                placeholder="Esc(s)"
                className="w-1/2 rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
              />
            </div>
            <button
              type="submit"
              className="rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
            >
              {t.saveChanges}
            </button>
            <div className="sm:col-span-6 flex flex-wrap gap-3 text-zinc-300">
              {['telegram', 'whatsapp', 'email', 'webpush'].map((ch) => (
                <label key={ch} className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={ruleChannels.includes(ch)}
                    onChange={(e) =>
                      setRuleChannels((prev) =>
                        e.target.checked ? [...prev, ch] : prev.filter((x) => x !== ch),
                      )
                    }
                    className="accent-orange-500"
                  />
                  <span className="font-mono">{ch}</span>
                </label>
              ))}
            </div>
          </form>
        )}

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
                <span className="w-24 text-end font-mono tabular-nums text-zinc-400" dir="ltr">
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
                <div className="p-2 text-zinc-500">{t.noFlapsText}</div>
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
              <span>{t.capacityTitle}</span>
              <span className="font-mono text-zinc-400" dir="ltr">(&ge; 70%)</span>
            </div>
            <div className="divide-y divide-[#242832] p-2">
              {!overview?.capacity_warnings.length ? (
                <div className="p-2 text-zinc-500">{t.noCapacityWarningsText}</div>
              ) : (
                overview.capacity_warnings.map((cw) => (
                  <div
                    key={`${cw.device_id}-${cw.interface}`}
                    className="flex justify-between px-2 py-1.5 font-mono"
                  >
                    <span className="text-white">
                      {cw.device_name} · {cw.interface}
                    </span>
                    <span className="text-brand-500" dir="ltr">
                      {cw.utilization_pct}% ({cw.peak_mbps}/{cw.capacity_mbps}M)
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Alert Rules List */}
        {rules.length > 0 && (
          <section className="rounded border border-[#242832] bg-[#131519]">
            <div className="flex items-center justify-between border-b border-[#242832] bg-[#1b1e24]/50 px-3 py-2 font-bold text-white">
              <span>
                {t.alertsTitle} ({rules.length} {t.rulesWord} · {incidents.length} {t.incidentsWord})
              </span>
            </div>
            <div className="divide-y divide-[#242832]">
              {rules.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div>
                    <span className="font-semibold text-white">{r.name}</span>
                    <span className="ms-2 font-mono text-[11px] text-zinc-400" dir="ltr">
                      [{r.trigger_type} · {r.severity} · {r.confirm_delay_sec}s→{r.escalate_after_sec}s]
                    </span>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void toggleRule(r)}
                        className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                          r.enabled
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {r.enabled ? 'ENABLED' : 'PAUSED'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteRule(r)}
                        className="rounded border border-rose-500/40 bg-rose-950/30 p-1 text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Incidents Feed */}
        <section className="rounded border border-[#242832] bg-[#131519]">
          <div className="flex items-center gap-1.5 border-b border-[#242832] bg-[#1b1e24]/50 px-3 py-2 font-bold text-white">
            <BellRing className="h-3.5 w-3.5 text-brand-500" />
            {t.incidentsWord} ({incidents.length})
          </div>
          <div className="divide-y divide-[#242832]">
            {incidents.map((inc) => (
              <div key={inc.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-mono">
                <span className="text-white">{inc.summary || `Device #${inc.device_id}`}</span>
                <div className="flex items-center gap-2">
                  {canManage && inc.state !== 'resolved' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void ackIncident(inc.id, 'resolved')}
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/30 px-2 py-0.5 font-sans text-[11px] text-emerald-300 hover:bg-emerald-900/50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {t.resolveBtn}
                      </button>
                      {inc.state !== 'suppressed' && (
                        <button
                          type="button"
                          onClick={() => void ackIncident(inc.id, 'suppressed')}
                          className="rounded border border-[#2d323e] bg-[#1b1e24] px-2 py-0.5 font-sans text-[11px] text-zinc-300"
                        >
                          {t.suppressBtn}
                        </button>
                      )}
                    </>
                  )}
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
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
