'use client';

import { useEffect, useState } from 'react';
import { Activity, Cpu, Radio, Save, Server, X } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { wispApi } from '@/lib/api';
import type { DeviceSensorsResponse, TopologyNode, WispSite } from '@/lib/types';

interface DeviceSensorDrawerProps {
  deviceId: number | null;
  allDevices: TopologyNode[];
  sites: WispSite[];
  canManage: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const DEVICE_ROLES = [
  'core_router',
  'backhaul',
  'switch',
  'sector',
  'cpe',
  'ups',
  'other',
] as const;

export function DeviceSensorDrawer({
  deviceId,
  allDevices,
  sites,
  canManage,
  onClose,
  onSaved,
}: DeviceSensorDrawerProps) {
  const { t } = useI18n();
  const [data, setData] = useState<DeviceSensorsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [siteId, setSiteId] = useState<string>('');
  const [parentId, setParentId] = useState<string>('');
  const [role, setRole] = useState<string>('other');
  const [criticalTier, setCriticalTier] = useState<boolean>(false);

  useEffect(() => {
    if (deviceId === null) {
      setData(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    wispApi
      .deviceSensors(deviceId)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setSiteId(res.device.site_id ? String(res.device.site_id) : '');
        setParentId(res.device.parent_device_id ? String(res.device.parent_device_id) : '');
        setRole(res.device.device_role || 'other');
        setCriticalTier(res.device.critical_tier);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [deviceId]);

  if (deviceId === null) return null;

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await wispApi.updateDeviceMeta(deviceId, {
        site_id: siteId ? Number(siteId) : null,
        parent_device_id: parentId ? Number(parentId) : null,
        device_role: role,
        critical_tier: criticalTier,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-2xl flex-col border-s border-slate-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Server className="h-5 w-5 text-brand-500" />
            <div>
              <h2 className="text-base font-bold text-white">
                {data?.device.name ?? t.sensorsDrawerTitle}
              </h2>
              {data?.device && (
                <p className="text-xs text-slate-400">
                  {data.device.hostname} · {data.device.os || 'unknown'}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={t.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {loading && <div className="text-sm text-slate-400">{t.loading}</div>}
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {data && (
            <>
              {/* Wireless Sensors */}
              <section>
                <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
                  <Radio className="h-4 w-4 text-brand-500" />
                  {t.wirelessSensorsTitle}
                </h3>
                {!data.wireless_sensors.length ? (
                  <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-500">
                    {t.noSensors}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {data.wireless_sensors.map((ws) => (
                      <div
                        key={ws.sensor_id}
                        className="rounded-xl border border-slate-800 bg-slate-900/80 p-3"
                      >
                        <div className="truncate text-[11px] text-slate-400">{ws.label}</div>
                        <div className="mt-1 text-lg font-bold text-white">
                          {ws.value ?? '—'}
                        </div>
                        <div className="text-[10px] uppercase text-brand-500">{ws.class}</div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* System Sensors */}
              <section>
                <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
                  <Cpu className="h-4 w-4 text-emerald-400" />
                  {t.systemSensorsTitle}
                </h3>
                {!data.sensors.length ? (
                  <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-500">
                    {t.noSensors}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {data.sensors.map((s) => {
                      const badge =
                        s.status === 'critical'
                          ? 'border-rose-500/40 bg-rose-950/30'
                          : s.status === 'warning'
                            ? 'border-amber-500/40 bg-amber-950/30'
                            : 'border-slate-800 bg-slate-900/80';
                      return (
                        <div key={s.sensor_id} className={`rounded-xl border p-3 ${badge}`}>
                          <div className="truncate text-[11px] text-slate-400">{s.label}</div>
                          <div className="mt-1 text-lg font-bold text-white">
                            {s.value ?? '—'}
                          </div>
                          <div className="text-[10px] uppercase text-slate-400">{s.class}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Ports / Interfaces */}
              <section>
                <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
                  <Activity className="h-4 w-4 text-sky-400" />
                  {t.portsTableTitle}
                </h3>
                {!data.ports.length ? (
                  <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-500">
                    {t.noPorts}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-800">
                    <table className="w-full text-start text-xs">
                      <thead className="bg-slate-900 text-slate-400">
                        <tr>
                          <th className="px-3 py-2 text-start">Interface</th>
                          <th className="px-3 py-2 text-start">Status</th>
                          <th className="px-3 py-2 text-end">RX (Mbps)</th>
                          <th className="px-3 py-2 text-end">TX (Mbps)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 bg-slate-950">
                        {data.ports.map((p) => (
                          <tr key={p.port_id}>
                            <td className="px-3 py-2 font-medium text-slate-200">
                              {p.name}
                              {p.alias && (
                                <span className="ms-1.5 text-[11px] text-slate-400">
                                  ({p.alias})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  p.oper_status === 'up'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-rose-500/20 text-rose-300'
                                }`}
                              >
                                {p.oper_status}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-end font-mono text-sky-300">
                              {p.rx_mbps}
                            </td>
                            <td className="px-3 py-2 text-end font-mono text-amber-300">
                              {p.tx_mbps}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Dependency & Fast Polling Metadata Editor */}
              {canManage && (
                <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-white">
                    {t.topologyConfigTitle}
                  </h3>
                  <form onSubmit={handleSaveMeta} className="space-y-3 text-xs">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-slate-400">{t.siteLabel}</label>
                        <select
                          value={siteId}
                          onChange={(e) => setSiteId(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                        >
                          <option value="">—</option>
                          {sites.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-slate-400">{t.parentDeviceLabel}</label>
                        <select
                          value={parentId}
                          onChange={(e) => setParentId(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                        >
                          <option value="">{t.noParent}</option>
                          {allDevices
                            .filter((d) => d.device_id !== deviceId)
                            .map((d) => (
                              <option key={d.device_id} value={d.device_id}>
                                {d.name} ({d.hostname})
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-slate-400">{t.deviceRoleLabel}</label>
                        <select
                          value={role}
                          onChange={(e) => setRole(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                        >
                          {DEVICE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>

                      <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-200">
                        <input
                          type="checkbox"
                          checked={criticalTier}
                          onChange={(e) => setCriticalTier(e.target.checked)}
                          className="h-4 w-4 accent-brand-600"
                        />
                        <span>{t.criticalTierLabel}</span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white transition hover:bg-brand-500 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {saving ? t.saving : t.saveChanges}
                    </button>
                  </form>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
