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
  AutoDiagnoseResponse,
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
  variant?: 'drawer' | 'split';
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
  variant = 'drawer',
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

  const [diagTool, setDiagTool] = useState<'ping' | 'traceroute' | 'pppoe_lookup'>('ping');
  const [diagTarget, setDiagTarget] = useState<string>('8.8.8.8');
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagOutput, setDiagOutput] = useState<string | null>(null);
  const [autoDiag, setAutoDiag] = useState<AutoDiagnoseResponse | null>(null);
  const [poeInterface, setPoeInterface] = useState<string>('');
  const [confirmAction, setConfirmAction] = useState(false);
  const [actionRunning, setActionRunning] = useState(false);

  useEffect(() => {
    if (deviceId === null) {
      setData(null);
      setVendorData(null);
      setDiagOutput(null);
      setAutoDiag(null);
      return;
    }

    let cancelled = false;
    setTab('sensors');
    setLoading(true);
    setError(null);
    setDiagOutput(null);
    setAutoDiag(null);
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

  const handleAutoDiagnose = async () => {
    setDiagRunning(true);
    setError(null);
    try {
      const res = await wispApi.autoDiagnose({ device_id: deviceId });
      setAutoDiag(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-Diagnose failed');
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

  const panelBody = (
    <div className="flex h-full flex-col bg-[#131519] text-xs">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#242832] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Server className="h-4 w-4 shrink-0 text-brand-500" />
          <div className="min-w-0">
            <h2 className="truncate font-mono text-sm font-bold text-white">
              {data?.device.name ?? t.sensorsDrawerTitle}
            </h2>
            {data?.device && (
              <p className="truncate font-mono text-[11px] text-zinc-400">
                {data.device.hostname} · {data.device.os || 'unknown'}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {canManage && deviceId !== null && (
            <button
              type="button"
              onClick={async () => {
                setLoading(true);
                setError(null);
                try {
                  await wispApi.pollDeviceNow(deviceId);
                  const fresh = await wispApi.deviceSensors(deviceId);
                  setData(fresh);
                  onSaved();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Poll failed');
                } finally {
                  setLoading(false);
                }
              }}
              title={t.pollNowBtn}
              className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2 py-1 text-[11px] text-sky-300 hover:border-sky-400"
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.pollNowBtn}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#2d323e] p-1 text-zinc-400 hover:text-white"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="flex overflow-x-auto border-b border-[#242832] bg-[#0b0c0e] px-2">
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
            className={`whitespace-nowrap border-b-2 px-3 py-2 font-medium transition ${
              tab === key
                ? 'border-brand-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {loading && <div className="text-zinc-400">{t.loading}</div>}
        {error && (
          <div className="rounded border border-rose-500/40 bg-rose-950/40 p-2.5 text-rose-200">
            {error}
          </div>
        )}

        {data && tab === 'sensors' && (
          <>
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[11px] uppercase text-zinc-400">
                <Radio className="h-3.5 w-3.5 text-brand-500" />
                {t.wirelessSensorsTitle}
              </h3>
              {!data.wireless_sensors.length ? (
                <p className="rounded border border-[#242832] bg-[#0b0c0e] p-2.5 text-zinc-500">
                  {t.noSensors}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {data.wireless_sensors.map((ws) => (
                    <div
                      key={ws.sensor_id}
                      className="rounded border border-[#242832] bg-[#0b0c0e] p-2.5"
                    >
                      <div className="truncate text-[11px] text-zinc-400">{ws.label}</div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-white">
                        {ws.value ?? '—'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[11px] uppercase text-zinc-400">
                <Cpu className="h-3.5 w-3.5 text-emerald-400" />
                {t.systemSensorsTitle}
              </h3>
              {!data.sensors.length ? (
                <p className="rounded border border-[#242832] bg-[#0b0c0e] p-2.5 text-zinc-500">
                  {t.noSensors}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {data.sensors.map((s) => (
                    <div
                      key={s.sensor_id}
                      className={`rounded border p-2.5 ${
                        s.status === 'critical'
                          ? 'border-rose-500/40 bg-rose-950/20'
                          : s.status === 'warning'
                            ? 'border-amber-500/40 bg-amber-950/20'
                            : 'border-[#242832] bg-[#0b0c0e]'
                      }`}
                    >
                      <div className="truncate text-[11px] text-zinc-400">{s.label}</div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums text-white">
                        {s.value ?? '—'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[11px] uppercase text-zinc-400">
                <Activity className="h-3.5 w-3.5 text-sky-400" />
                {t.portsTableTitle}
              </h3>
              {!data.ports.length ? (
                <p className="rounded border border-[#242832] bg-[#0b0c0e] p-2.5 text-zinc-500">
                  {t.noPorts}
                </p>
              ) : (
                <div className="overflow-x-auto rounded border border-[#242832]">
                  <table className="w-full text-start">
                    <thead className="border-b border-[#242832] bg-[#0b0c0e] text-zinc-400">
                      <tr>
                        <th className="px-2.5 py-1.5 text-start">IF</th>
                        <th className="px-2.5 py-1.5">State</th>
                        <th className="px-2.5 py-1.5 text-end">RX / TX (M)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#242832] bg-[#07080a] font-mono tabular-nums">
                      {data.ports.map((p) => (
                        <tr key={p.port_id}>
                          <td className="px-2.5 py-1.5 text-zinc-200">{p.name}</td>
                          <td className="px-2.5 py-1.5 text-center">
                            <span
                              className={
                                p.oper_status === 'up' ? 'text-emerald-400' : 'text-rose-400'
                              }
                            >
                              {p.oper_status}
                            </span>
                          </td>
                          <td className="px-2.5 py-1.5 text-end text-zinc-300">
                            {p.rx_mbps} / {p.tx_mbps}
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
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-zinc-400">
                {vendorData ? `${vendorData.vendor_type} · ${vendorData.source}` : t.loading}
              </span>
              <button
                type="button"
                onClick={() => void loadVendor(true)}
                disabled={vendorLoading}
                className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1 text-zinc-200 hover:border-brand-500"
              >
                <RefreshCw className={`h-3 w-3 ${vendorLoading ? 'animate-spin' : ''}`} />
                {t.refreshLiveVendor}
              </button>
            </div>

            {vendorData && (
              <>
                {vendorData.pppoe_active_count !== null && (
                  <div className="flex items-center justify-between rounded border border-brand-500/30 bg-brand-500/10 px-3 py-2">
                    <span>{t.pppoeActive}</span>
                    <span className="font-mono text-base font-bold text-brand-500">
                      {vendorData.pppoe_active_count}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(vendorData.radio).map(([k, v]) => (
                    <div key={k} className="rounded border border-[#242832] bg-[#0b0c0e] p-2">
                      <div className="text-[11px] text-zinc-400">{k}</div>
                      <div className="font-mono font-bold text-white">
                        {v === null || v === undefined ? '—' : String(v)}
                      </div>
                    </div>
                  ))}
                </div>

                {vendorData.stations.length > 0 && (
                  <div className="overflow-x-auto rounded border border-[#242832]">
                    <table className="w-full text-start">
                      <thead className="border-b border-[#242832] bg-[#0b0c0e] text-zinc-400">
                        <tr>
                          <th className="px-2.5 py-1.5 text-start">Station</th>
                          <th className="px-2.5 py-1.5 text-end">Signal</th>
                          <th className="px-2.5 py-1.5 text-end">CCQ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#242832] bg-[#07080a] font-mono tabular-nums">
                        {vendorData.stations.map((st, idx) => (
                          <tr key={`${st.mac || idx}`}>
                            <td className="px-2.5 py-1.5 text-zinc-200">{st.name}</td>
                            <td className="px-2.5 py-1.5 text-end text-emerald-400">
                              {st.signal_dbm ?? '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-end text-sky-400">
                              {st.ccq_pct !== null ? `${st.ccq_pct}%` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {data && tab === 'diagnostics' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => void handleAutoDiagnose()}
              disabled={diagRunning}
              className="w-full rounded border border-brand-500/40 bg-brand-500/15 py-2 font-bold text-brand-500 hover:bg-brand-500/25"
            >
              {t.autoDiagnoseBtn}
            </button>

            {autoDiag && (
              <div className="rounded border border-[#242832] bg-[#07080a] p-2.5">
                <div className="font-bold text-white">
                  [{autoDiag.verdict_code}] {autoDiag.verdict_summary}
                </div>
              </div>
            )}

            <form
              onSubmit={handleRunDiagnostic}
              className="space-y-2 rounded border border-[#242832] bg-[#0b0c0e] p-3"
            >
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Terminal className="h-3.5 w-3.5 text-brand-500" />
                {t.liveDiagnosticsTitle}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <select
                  value={diagTool}
                  onChange={(e) =>
                    setDiagTool(e.target.value as 'ping' | 'traceroute' | 'pppoe_lookup')
                  }
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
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
                  placeholder={diagTool === 'pppoe_lookup' ? t.pppoeUsernameLabel : t.targetHost}
                  className="sm:col-span-2 rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
                />
              </div>
              <button
                type="submit"
                disabled={diagRunning}
                className="rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600 disabled:opacity-50"
              >
                {diagRunning ? t.running : t.runDiagnostic}
              </button>
            </form>

            {canManage && (
              <div className="space-y-2 rounded border border-rose-500/30 bg-rose-950/15 p-3">
                <div className="flex items-center gap-1.5 font-semibold text-rose-200">
                  <Power className="h-3.5 w-3.5" />
                  {t.guardedActionsTitle}
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={confirmAction}
                    onChange={(e) => setConfirmAction(e.target.checked)}
                    className="h-3.5 w-3.5 accent-rose-600"
                  />
                  <span>{t.confirmActionLabel}</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={poeInterface}
                    onChange={(e) => setPoeInterface(e.target.value)}
                    placeholder={t.interfaceName}
                    className="flex-1 rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
                  />
                  <button
                    type="button"
                    disabled={!confirmAction || !poeInterface || actionRunning}
                    onClick={() => void handleAction('bounce_poe')}
                    className="rounded border border-amber-500/40 bg-amber-950/40 px-2.5 py-1.5 font-semibold text-amber-200 disabled:opacity-40"
                  >
                    {t.bouncePoe}
                  </button>
                  <button
                    type="button"
                    disabled={!confirmAction || actionRunning}
                    onClick={() => void handleAction('reboot')}
                    className="rounded bg-rose-600 px-2.5 py-1.5 font-semibold text-white disabled:opacity-40"
                  >
                    {t.rebootDevice}
                  </button>
                </div>
              </div>
            )}

            {diagOutput && (
              <pre
                dir="ltr"
                className="max-h-60 overflow-auto rounded border border-[#242832] bg-[#07080a] p-2.5 font-mono text-[11px] text-emerald-300"
              >
                {diagOutput}
              </pre>
            )}
          </div>
        )}

        {data && tab === 'config' && canManage && (
          <form onSubmit={handleSaveMeta} className="space-y-3 rounded border border-[#242832] bg-[#0b0c0e] p-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-zinc-400">{t.siteLabel}</label>
                <select
                  value={siteId}
                  onChange={(e) => setSiteId(e.target.value)}
                  className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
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
                <label className="mb-1 block text-zinc-400">{t.parentDeviceLabel}</label>
                <select
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                  className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
                >
                  <option value="">{t.noParent}</option>
                  {allDevices
                    .filter((d) => d.device_id !== deviceId)
                    .map((d) => (
                      <option key={d.device_id} value={d.device_id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">{t.deviceRoleLabel}</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
                >
                  {DEVICE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-zinc-400">{t.vendorApiTypeLabel}</label>
                <select
                  value={vendorType}
                  onChange={(e) => setVendorType(e.target.value)}
                  className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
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
              <div className="space-y-2 rounded border border-[#242832] bg-[#07080a] p-2.5">
                {vendorType === 'routeros' && (
                  <select
                    value={apiMode}
                    onChange={(e) => setApiMode(e.target.value)}
                    className="w-full rounded border border-[#2d323e] bg-[#131519] px-2 py-1.5 text-white"
                  >
                    <option value="rest">REST API v7+ (HTTPS)</option>
                    <option value="api">Binary API (8728/8729)</option>
                  </select>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={apiUsername}
                    onChange={(e) => setApiUsername(e.target.value)}
                    placeholder={t.apiUsernameLabel}
                    className="rounded border border-[#2d323e] bg-[#131519] px-2 py-1.5 text-white"
                  />
                  <input
                    type="password"
                    value={apiPassword}
                    onChange={(e) => setApiPassword(e.target.value)}
                    placeholder={t.apiPasswordLabel}
                    className="rounded border border-[#2d323e] bg-[#131519] px-2 py-1.5 text-white"
                  />
                </div>
                {(vendorType === 'uisp' || vendorType === 'cambium' || vendorType === 'mimosa') && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input
                      type="password"
                      value={apiToken}
                      onChange={(e) => setApiToken(e.target.value)}
                      placeholder={t.apiTokenLabel}
                      className="rounded border border-[#2d323e] bg-[#131519] px-2 py-1.5 text-white"
                    />
                    <input
                      type="url"
                      value={apiUrl}
                      onChange={(e) => setApiUrl(e.target.value)}
                      placeholder={t.apiUrlLabel}
                      className="rounded border border-[#2d323e] bg-[#131519] px-2 py-1.5 text-white"
                    />
                    <input
                      type="text"
                      value={apiExtId}
                      onChange={(e) => setApiExtId(e.target.value)}
                      placeholder={t.apiExtIdLabel}
                      className="sm:col-span-2 rounded border border-[#2d323e] bg-[#131519] px-2 py-1.5 text-white"
                    />
                  </div>
                )}
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
              <input
                type="checkbox"
                checked={criticalTier}
                onChange={(e) => setCriticalTier(e.target.checked)}
                className="h-3.5 w-3.5 accent-brand-500"
              />
              <span>{t.criticalTierLabel}</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded bg-brand-500 px-3.5 py-1.5 font-bold text-white hover:bg-brand-600 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? t.saving : t.saveChanges}
            </button>
          </form>
        )}
      </div>
    </div>
  );

  if (variant === 'split') {
    return (
      <aside className="h-full overflow-hidden rounded border border-[#242832] bg-[#131519]">
        {panelBody}
      </aside>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="h-full w-full max-w-xl border-s border-[#242832] shadow-2xl">
        {panelBody}
      </div>
    </div>
  );
}
