'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Power,
  Radio,
  RefreshCw,
  Save,
  Server,
  Terminal,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { wispApi } from '@/lib/api';
import type {
  DeviceSensorsResponse,
  TopologyNode,
  VendorTelemetryResponse,
  WispSite,
} from '@/lib/types';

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

const VENDOR_TYPES = ['none', 'routeros', 'uisp', 'mimosa', 'cambium'] as const;

type TabKey = 'sensors' | 'vendor' | 'diagnostics' | 'config';

export function DeviceSensorDrawer({
  deviceId,
  allDevices,
  sites,
  canManage,
  onClose,
  onSaved,
}: DeviceSensorDrawerProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<TabKey>('sensors');
  const [data, setData] = useState<DeviceSensorsResponse | null>(null);
  const [vendorData, setVendorData] = useState<VendorTelemetryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [vendorLoading, setVendorLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Topology + Vendor API config state
  const [siteId, setSiteId] = useState<string>('');
  const [parentId, setParentId] = useState<string>('');
  const [role, setRole] = useState<string>('other');
  const [criticalTier, setCriticalTier] = useState<boolean>(false);
  const [vendorType, setVendorType] = useState<string>('none');
  const [apiMode, setApiMode] = useState<string>('rest');
  const [apiUsername, setApiUsername] = useState<string>('');
  const [apiPassword, setApiPassword] = useState<string>('');
  const [apiToken, setApiToken] = useState<string>('');
  const [apiUrl, setApiUrl] = useState<string>('');
  const [apiExtId, setApiExtId] = useState<string>('');

  // Diagnostics & Guarded Actions state
  const [diagTool, setDiagTool] = useState<'ping' | 'traceroute' | 'pppoe_lookup'>('ping');
  const [diagTarget, setDiagTarget] = useState<string>('8.8.8.8');
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagOutput, setDiagOutput] = useState<string | null>(null);
  const [poeInterface, setPoeInterface] = useState<string>('');
  const [confirmAction, setConfirmAction] = useState(false);
  const [actionRunning, setActionRunning] = useState(false);

  useEffect(() => {
    if (deviceId === null) {
      setData(null);
      setVendorData(null);
      setDiagOutput(null);
      return;
    }

    let cancelled = false;
    setTab('sensors');
    setLoading(true);
    setError(null);
    setDiagOutput(null);
    setConfirmAction(false);

    wispApi
      .deviceSensors(deviceId)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setSiteId(res.device.site_id ? String(res.device.site_id) : '');
        setParentId(res.device.parent_device_id ? String(res.device.parent_device_id) : '');
        setRole(res.device.device_role || 'other');
        setCriticalTier(res.device.critical_tier);
        setVendorType(res.device.vendor_api_type || 'none');
        setApiPassword('');
        setApiToken('');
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

  const loadVendor = async (refresh = false) => {
    if (deviceId === null) return;
    setVendorLoading(true);
    setError(null);
    try {
      const res = await wispApi.vendorTelemetry(deviceId, refresh);
      setVendorData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vendor telemetry failed');
    } finally {
      setVendorLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'vendor' && deviceId !== null && !vendorData && !vendorLoading) {
      void loadVendor(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, deviceId]);

  if (deviceId === null) return null;

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const vendorCfg: Record<string, unknown> = { mode: apiMode };
      if (apiUsername) vendorCfg.username = apiUsername;
      if (apiPassword) vendorCfg.password = apiPassword;
      if (apiToken) vendorCfg.api_token = apiToken;
      if (apiUrl) {
        if (vendorType === 'uisp') vendorCfg.uisp_url = apiUrl;
        if (vendorType === 'cambium') vendorCfg.cnmaestro_url = apiUrl;
      }
      if (apiExtId) {
        if (vendorType === 'uisp') vendorCfg.uisp_device_id = apiExtId;
        if (vendorType === 'cambium') vendorCfg.device_mac = apiExtId;
      }

      await wispApi.updateDeviceMeta(deviceId, {
        site_id: siteId ? Number(siteId) : null,
        parent_device_id: parentId ? Number(parentId) : null,
        device_role: role,
        critical_tier: criticalTier,
        vendor_api_type: vendorType,
        ...(vendorType !== 'none' ? { vendor_api_config: vendorCfg } : {}),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleRunDiagnostic = async (e: React.FormEvent) => {
    e.preventDefault();
    setDiagRunning(true);
    setError(null);
    setDiagOutput(null);
    try {
      const payload =
        diagTool === 'pppoe_lookup'
          ? { tool: diagTool, username: diagTarget }
          : { tool: diagTool, target: diagTarget, count: 4 };
      const res = await wispApi.runDiagnostic(deviceId, payload);
      setDiagOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostic failed');
    } finally {
      setDiagRunning(false);
    }
  };

  const handleAction = async (action: 'reboot' | 'bounce_poe') => {
    if (!confirmAction) return;
    setActionRunning(true);
    setError(null);
    try {
      const res = await wispApi.executeAction(deviceId, {
        action,
        confirm: true,
        ...(action === 'bounce_poe' ? { interface: poeInterface } : {}),
      });
      setDiagOutput(JSON.stringify(res, null, 2));
      setConfirmAction(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-2xl flex-col border-s border-slate-800 bg-slate-950 shadow-2xl">
        {/* Header */}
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

        {/* Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-slate-800 bg-slate-900/60 px-4 py-2">
          {(
            [
              ['sensors', t.tabSensors],
              ['vendor', t.tabVendor],
              ['diagnostics', t.tabDiagnostics],
              ...(canManage ? [['config', t.tabConfig] as const] : []),
            ] as Array<readonly [TabKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === key
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {loading && <div className="text-sm text-slate-400">{t.loading}</div>}
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {data && tab === 'sensors' && (
            <>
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
                    {data.sensors.map((s) => (
                      <div
                        key={s.sensor_id}
                        className={`rounded-xl border p-3 ${
                          s.status === 'critical'
                            ? 'border-rose-500/40 bg-rose-950/30'
                            : s.status === 'warning'
                              ? 'border-amber-500/40 bg-amber-950/30'
                              : 'border-slate-800 bg-slate-900/80'
                        }`}
                      >
                        <div className="truncate text-[11px] text-slate-400">{s.label}</div>
                        <div className="mt-1 text-lg font-bold text-white">
                          {s.value ?? '—'}
                        </div>
                        <div className="text-[10px] uppercase text-slate-400">{s.class}</div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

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
            </>
          )}

          {data && tab === 'vendor' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs text-slate-400">
                  {vendorData
                    ? `${vendorData.vendor_type} · ${vendorData.source}`
                    : t.loading}
                </div>
                <button
                  type="button"
                  onClick={() => void loadVendor(true)}
                  disabled={vendorLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-brand-500"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${vendorLoading ? 'animate-spin' : ''}`} />
                  {t.refreshLiveVendor}
                </button>
              </div>

              {vendorData && (
                <>
                  {vendorData.pppoe_active_count !== null && (
                    <div className="rounded-xl border border-brand-500/30 bg-brand-900/20 p-3 text-xs text-white">
                      {t.pppoeActive}:{' '}
                      <span className="font-mono text-base font-bold text-brand-500">
                        {vendorData.pppoe_active_count}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {Object.entries(vendorData.radio).map(([k, v]) => (
                      <div
                        key={k}
                        className="rounded-xl border border-slate-800 bg-slate-900/80 p-3"
                      >
                        <div className="text-[11px] text-slate-400">{k}</div>
                        <div className="mt-1 text-sm font-bold text-white">
                          {v === null || v === undefined ? '—' : String(v)}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-semibold text-slate-300">
                      {t.connectedStations} ({vendorData.stations.length})
                    </h4>
                    {!vendorData.stations.length ? (
                      <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-3 text-xs text-slate-500">
                        {t.noStations}
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-800">
                        <table className="w-full text-start text-xs">
                          <thead className="bg-slate-900 text-slate-400">
                            <tr>
                              <th className="px-3 py-2 text-start">Name / MAC</th>
                              <th className="px-3 py-2 text-start">IP</th>
                              <th className="px-3 py-2 text-end">Signal</th>
                              <th className="px-3 py-2 text-end">CCQ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800 bg-slate-950">
                            {vendorData.stations.map((st, idx) => (
                              <tr key={`${st.mac || idx}`}>
                                <td className="px-3 py-2 text-slate-200">
                                  <div>{st.name}</div>
                                  <div className="font-mono text-[10px] text-slate-500">
                                    {st.mac}
                                  </div>
                                </td>
                                <td className="px-3 py-2 font-mono text-slate-300">
                                  {st.ip || '—'}
                                </td>
                                <td className="px-3 py-2 text-end font-mono text-emerald-300">
                                  {st.signal_dbm ?? '—'} dBm
                                </td>
                                <td className="px-3 py-2 text-end font-mono text-sky-300">
                                  {st.ccq_pct !== null ? `${st.ccq_pct}%` : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {data && tab === 'diagnostics' && (
            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-white">
                  <Terminal className="h-4 w-4 text-brand-500" />
                  {t.liveDiagnosticsTitle}
                </h3>
                <form onSubmit={handleRunDiagnostic} className="space-y-3 text-xs">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <select
                      value={diagTool}
                      onChange={(e) =>
                        setDiagTool(e.target.value as 'ping' | 'traceroute' | 'pppoe_lookup')
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                    >
                      <option value="ping">Ping</option>
                      <option value="traceroute">Traceroute</option>
                      <option value="pppoe_lookup">PPPoE Lookup</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={diagTarget}
                      onChange={(e) => setDiagTarget(e.target.value)}
                      placeholder={
                        diagTool === 'pppoe_lookup' ? t.pppoeUsernameLabel : t.targetHost
                      }
                      className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={diagRunning}
                    className="rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-500 disabled:opacity-50"
                  >
                    {diagRunning ? t.running : t.runDiagnostic}
                  </button>
                </form>
              </section>

              {canManage && (
                <section className="rounded-2xl border border-rose-500/30 bg-rose-950/15 p-4">
                  <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold text-rose-200">
                    <Power className="h-4 w-4" />
                    {t.guardedActionsTitle}
                  </h3>
                  <div className="space-y-3 text-xs">
                    <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                      <input
                        type="checkbox"
                        checked={confirmAction}
                        onChange={(e) => setConfirmAction(e.target.checked)}
                        className="h-4 w-4 accent-rose-600"
                      />
                      <span>{t.confirmActionLabel}</span>
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={poeInterface}
                        onChange={(e) => setPoeInterface(e.target.value)}
                        placeholder={t.interfaceName}
                        className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                      />
                      <button
                        type="button"
                        disabled={!confirmAction || !poeInterface || actionRunning}
                        onClick={() => void handleAction('bounce_poe')}
                        className="rounded-xl border border-amber-500/40 bg-amber-950/50 px-3 py-2 font-semibold text-amber-200 disabled:opacity-40"
                      >
                        {t.bouncePoe}
                      </button>
                      <button
                        type="button"
                        disabled={!confirmAction || actionRunning}
                        onClick={() => void handleAction('reboot')}
                        className="rounded-xl bg-rose-600 px-3 py-2 font-semibold text-white disabled:opacity-40"
                      >
                        {t.rebootDevice}
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {diagOutput && (
                <pre
                  dir="ltr"
                  className="max-h-72 overflow-auto rounded-xl border border-slate-800 bg-slate-900 p-3 font-mono text-[11px] text-emerald-300"
                >
                  {diagOutput}
                </pre>
              )}
            </div>
          )}

          {data && tab === 'config' && canManage && (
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

                  <div>
                    <label className="mb-1 block text-slate-400">{t.vendorApiTypeLabel}</label>
                    <select
                      value={vendorType}
                      onChange={(e) => setVendorType(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                    >
                      {VENDOR_TYPES.map((vt) => (
                        <option key={vt} value={vt}>
                          {vt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {vendorType !== 'none' && (
                  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    {vendorType === 'routeros' && (
                      <div>
                        <label className="mb-1 block text-slate-400">RouterOS Mode</label>
                        <select
                          value={apiMode}
                          onChange={(e) => setApiMode(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                        >
                          <option value="rest">REST API v7+ (HTTPS)</option>
                          <option value="api">Binary API (8728/8729)</option>
                        </select>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-slate-400">{t.apiUsernameLabel}</label>
                        <input
                          type="text"
                          value={apiUsername}
                          onChange={(e) => setApiUsername(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-slate-400">{t.apiPasswordLabel}</label>
                        <input
                          type="password"
                          value={apiPassword}
                          onChange={(e) => setApiPassword(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                        />
                      </div>
                    </div>

                    {(vendorType === 'uisp' || vendorType === 'cambium' || vendorType === 'mimosa') && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-slate-400">{t.apiTokenLabel}</label>
                          <input
                            type="password"
                            value={apiToken}
                            onChange={(e) => setApiToken(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-slate-400">{t.apiUrlLabel}</label>
                          <input
                            type="url"
                            value={apiUrl}
                            onChange={(e) => setApiUrl(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-slate-400">{t.apiExtIdLabel}</label>
                          <input
                            type="text"
                            value={apiExtId}
                            onChange={(e) => setApiExtId(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={criticalTier}
                    onChange={(e) => setCriticalTier(e.target.checked)}
                    className="h-4 w-4 accent-brand-600"
                  />
                  <span>{t.criticalTierLabel}</span>
                </label>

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
        </div>
      </div>
    </div>
  );
}
