'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  Building2,
  Edit3,
  ExternalLink,
  Plus,
  Power,
  Radar,
  RefreshCw,
  ScrollText,
  Server,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type {
  AuditLogEntry,
  AuthUser,
  ManagedDevice,
  ManagedUser,
  WispSite,
} from '@/lib/types';

type TabKey = 'devices' | 'sites' | 'users' | 'audit';

const OS_PRESETS = [
  { value: 'routeros', label: 'MikroTik RouterOS' },
  { value: 'airos', label: 'Ubiquiti airOS' },
  { value: 'airos-ltu', label: 'Ubiquiti LTU / UISP' },
  { value: 'mimosa', label: 'Mimosa Networks' },
  { value: 'cambium', label: 'Cambium ePMP / PTP' },
  { value: 'generic', label: 'Generic SNMP / Linux' },
];

const ROLES_LIST = ['core_router', 'backhaul', 'switch', 'sector', 'cpe', 'ups', 'other'];

export default function DevicesControlPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<TabKey>('devices');
  const [devices, setDevices] = useState<ManagedDevice[]>([]);
  const [sites, setSites] = useState<WispSite[]>([]);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [search, setSearch] = useState('');

  // Device Form Modal / Drawer
  const [showDevForm, setShowDevForm] = useState(false);
  const [editingDevId, setEditingDevId] = useState<number | null>(null);
  const [hostname, setHostname] = useState('');
  const [display, setDisplay] = useState('');
  const [os, setOs] = useState('routeros');
  const [hardware, setHardware] = useState('');
  const [snmpDisable, setSnmpDisable] = useState(true);
  const [snmpVer, setSnmpVer] = useState<'v1' | 'v2c' | 'v3'>('v2c');
  const [community, setCommunity] = useState('public');
  const [port, setPort] = useState('161');
  const [siteId, setSiteId] = useState('');
  const [parentId, setParentId] = useState('');
  const [deviceRole, setDeviceRole] = useState('sector');
  const [criticalTier, setCriticalTier] = useState(true);
  const [vendorType, setVendorType] = useState('routeros');
  const [apiUser, setApiUser] = useState('');
  const [apiPass, setApiPass] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [probeResult, setProbeResult] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [savingDev, setSavingDev] = useState(false);

  // Site Form
  const [showSiteForm, setShowSiteForm] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<number | null>(null);
  const [siteName, setSiteName] = useState('');
  const [siteCode, setSiteCode] = useState('');
  const [siteType, setSiteType] = useState<'core' | 'tower' | 'pop' | 'relay'>('tower');
  const [siteLat, setSiteLat] = useState('');
  const [siteLng, setSiteLng] = useState('');

  // User Form
  const [showUserForm, setShowUserForm] = useState(false);
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [uUsername, setUUsername] = useState('');
  const [uRealname, setURealname] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uRole, setURole] = useState('wisp-field-tech');
  const [uEnabled, setUEnabled] = useState(true);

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

      const [devRes, siteRes] = await Promise.all([
        wispApi.managedDevices(),
        wispApi.sites(),
      ]);
      setDevices(devRes.devices);
      setSites(siteRes.sites);

      if (meRes.user.primary_role === 'wisp-admin') {
        const uRes = await wispApi.users().catch(() => ({ users: [] }));
        setUsers(uRes.users);
      }
      if (meRes.user.primary_role === 'wisp-admin' || meRes.user.primary_role === 'wisp-noc') {
        const logRes = await wispApi.auditLogs().catch(() => ({ logs: [] }));
        setAuditLogs(logRes.logs);
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load control data' });
      if (!getStoredToken()) router.replace('/login');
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
  const isAdmin = user?.primary_role === 'wisp-admin';

  const openAddDevice = () => {
    setEditingDevId(null);
    setHostname('');
    setDisplay('');
    setOs('routeros');
    setHardware('');
    setSnmpDisable(true);
    setSnmpVer('v2c');
    setCommunity('public');
    setPort('161');
    setSiteId(sites[0] ? String(sites[0].id) : '');
    setParentId('');
    setDeviceRole('sector');
    setCriticalTier(true);
    setVendorType('routeros');
    setApiUser('');
    setApiPass('');
    setApiToken('');
    setApiUrl('');
    setProbeResult(null);
    setShowDevForm(true);
  };

  const openEditDevice = (d: ManagedDevice) => {
    setEditingDevId(d.device_id);
    setHostname(d.hostname);
    setDisplay(d.display);
    setOs(d.os || 'generic');
    setHardware(d.hardware || '');
    setSnmpDisable(d.snmp_disable);
    setSnmpVer(d.snmpver || 'v2c');
    setCommunity('');
    setPort(String(d.port || 161));
    setSiteId(d.site_id ? String(d.site_id) : '');
    setParentId(d.parent_device_id ? String(d.parent_device_id) : '');
    setDeviceRole(d.device_role || 'other');
    setCriticalTier(d.critical_tier);
    setVendorType(d.vendor_api_type || 'none');
    setApiUser('');
    setApiPass('');
    setApiToken('');
    setApiUrl('');
    setProbeResult(null);
    setShowDevForm(true);
  };

  const handleTestProbe = async () => {
    if (!hostname.trim()) return;
    setProbing(true);
    setProbeResult(null);
    try {
      const res = await wispApi.testDeviceProbe(hostname.trim());
      setProbeResult(
        `${res.reachable ? 'ONLINE' : 'UNREACHABLE'} · RTT: ${res.rtt_ms ?? '—'} ms · Loss: ${res.loss_pct}% · Open Ports: ${res.open_ports.join(', ') || 'none'}`,
      );
    } catch (err) {
      setProbeResult(err instanceof Error ? err.message : 'Probe error');
    } finally {
      setProbing(false);
    }
  };

  const handleSaveDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostname.trim()) return;
    setSavingDev(true);
    setBanner(null);

    try {
      const vendorCfg: Record<string, unknown> = {};
      if (apiUser) vendorCfg.username = apiUser;
      if (apiPass) vendorCfg.password = apiPass;
      if (apiToken) vendorCfg.api_token = apiToken;
      if (apiUrl) {
        if (vendorType === 'uisp') vendorCfg.uisp_url = apiUrl;
        if (vendorType === 'cambium') vendorCfg.cnmaestro_url = apiUrl;
      }

      const payload: Record<string, unknown> = {
        hostname: hostname.trim(),
        display: display.trim() || hostname.trim(),
        os,
        hardware: hardware.trim() || null,
        snmp_disable: snmpDisable,
        snmpver: snmpVer,
        port: Number(port) || 161,
        site_id: siteId ? Number(siteId) : null,
        parent_device_id: parentId ? Number(parentId) : null,
        device_role: deviceRole,
        critical_tier: criticalTier,
        vendor_api_type: vendorType,
      };
      if (!snmpDisable && community.trim()) {
        payload.community = community.trim();
      }
      if (Object.keys(vendorCfg).length > 0) {
        payload.vendor_api_config = vendorCfg;
      }

      if (editingDevId !== null) {
        await wispApi.updateDevice(editingDevId, payload);
        setBanner({ type: 'ok', text: `Updated ${payload.display}` });
      } else {
        payload.force_add = true;
        const created = await wispApi.createDevice(payload);
        setBanner({
          type: 'ok',
          text: `Added ${payload.display} (${created.probe.reachable ? `ONLINE ${created.probe.rtt_ms ?? ''}ms` : 'OFFLINE'})`,
        });
      }

      setShowDevForm(false);
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSavingDev(false);
    }
  };

  const handlePollNow = async (d: ManagedDevice) => {
    setBanner(null);
    try {
      const res = await wispApi.pollDeviceNow(d.device_id);
      setBanner({
        type: 'ok',
        text: `${d.display}: ${res.probe.reachable ? `ONLINE (${res.probe.rtt_ms ?? '—'} ms)` : `OFFLINE (${res.probe.loss_pct}% loss)`}`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Poll failed' });
    }
  };

  const handleToggleDisable = async (d: ManagedDevice) => {
    try {
      await wispApi.updateDevice(d.device_id, { disabled: !d.disabled });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Toggle failed' });
    }
  };

  const handleDeleteDevice = async (d: ManagedDevice) => {
    if (!window.confirm(`Delete ${d.display} (${d.hostname})?`)) return;
    try {
      await wispApi.deleteDevice(d.device_id);
      setBanner({ type: 'ok', text: `Deleted ${d.display}` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed' });
    }
  };

  const handleSaveSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteName.trim()) return;
    setBanner(null);
    try {
      const payload = {
        name: siteName.trim(),
        code: siteCode.trim() || null,
        site_type: siteType,
        lat: siteLat ? Number(siteLat) : null,
        lng: siteLng ? Number(siteLng) : null,
      };
      if (editingSiteId !== null) {
        await wispApi.updateSite(editingSiteId, payload);
      } else {
        await wispApi.createSite(payload);
      }
      setShowSiteForm(false);
      setEditingSiteId(null);
      setSiteName('');
      setSiteCode('');
      setSiteLat('');
      setSiteLng('');
      setBanner({ type: 'ok', text: `Saved ${payload.name}` });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Site save failed' });
    }
  };

  const handleDeleteSite = async (s: WispSite) => {
    if (!window.confirm(`Delete site ${s.name}?`)) return;
    try {
      await wispApi.deleteSite(s.id);
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Site delete failed' });
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      if (editingUserId !== null) {
        await wispApi.updateUser(editingUserId, {
          realname: uRealname.trim(),
          email: uEmail.trim() || null,
          role: uRole,
          enabled: uEnabled,
          ...(uPassword ? { password: uPassword } : {}),
        });
      } else {
        await wispApi.createUser({
          username: uUsername.trim(),
          realname: uRealname.trim(),
          email: uEmail.trim() || null,
          password: uPassword,
          role: uRole,
          enabled: uEnabled,
        });
      }
      setShowUserForm(false);
      setEditingUserId(null);
      setUUsername('');
      setURealname('');
      setUEmail('');
      setUPassword('');
      setBanner({ type: 'ok', text: 'User saved cleanly' });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'User save failed' });
    }
  };

  const handleDeleteUser = async (u: ManagedUser) => {
    if (!window.confirm(`Delete user ${u.username}?`)) return;
    try {
      await wispApi.deleteUser(u.user_id);
      await loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'User delete failed' });
    }
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0c0e] text-xs text-zinc-400">
        {t.loading}
      </div>
    );
  }

  const filteredDevices = devices.filter((d) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      d.display.toLowerCase().includes(q) ||
      d.hostname.toLowerCase().includes(q) ||
      d.site_name.toLowerCase().includes(q) ||
      (d.os || '').toLowerCase().includes(q)
    );
  });

  return (
    <AppShell user={user}>
      <div className="space-y-3 text-xs">
        {/* Control Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242832] bg-[#131519] px-3 py-2">
          <div>
            <span className="font-bold text-white">{t.devicesControlTitle}</span>
            <span className="ms-2 hidden text-zinc-400 lg:inline">— {t.devicesControlSubtitle}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManage && tab === 'devices' && (
              <button
                type="button"
                onClick={openAddDevice}
                className="inline-flex items-center gap-1 rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.addDeviceBtn}
              </button>
            )}
            {canManage && tab === 'sites' && (
              <button
                type="button"
                onClick={() => {
                  setEditingSiteId(null);
                  setSiteName('');
                  setSiteCode('');
                  setSiteType('tower');
                  setSiteLat('');
                  setSiteLng('');
                  setShowSiteForm((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.addSiteBtn}
              </button>
            )}
            {isAdmin && tab === 'users' && (
              <button
                type="button"
                onClick={() => {
                  setEditingUserId(null);
                  setUUsername('');
                  setURealname('');
                  setUEmail('');
                  setUPassword('');
                  setURole('wisp-field-tech');
                  setUEnabled(true);
                  setShowUserForm((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.addUserBtn}
              </button>
            )}
            <a
              href="/legacy-nms/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1.5 text-zinc-300 hover:border-brand-500 hover:text-white"
            >
              <ExternalLink className="h-3 w-3" />
              {t.legacyNmsBtn}
            </a>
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

        {/* Sub-Tabs */}
        <div className="flex flex-wrap gap-1 rounded border border-[#242832] bg-[#131519] p-1">
          <button
            type="button"
            onClick={() => setTab('devices')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold ${
              tab === 'devices' ? 'bg-brand-500 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            {t.devicesTab} ({devices.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('sites')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold ${
              tab === 'sites' ? 'bg-brand-500 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            {t.sitesTab} ({sites.length})
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold ${
                tab === 'users' ? 'bg-brand-500 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {t.usersTab} ({users.length})
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold ${
                tab === 'audit' ? 'bg-brand-500 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ScrollText className="h-3.5 w-3.5" />
              {t.auditTab} ({auditLogs.length})
            </button>
          )}
        </div>

        {/* Status Feedback Banner */}
        {banner && (
          <div
            className={`flex items-center justify-between rounded border px-3 py-2 ${
              banner.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
            }`}
          >
            <span className="font-mono">{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="text-zinc-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* TAB 1: DEVICES CRUD */}
        {tab === 'devices' && (
          <>
            {showDevForm && (
              <form
                onSubmit={handleSaveDevice}
                className="space-y-3 rounded border border-brand-500/40 bg-[#131519] p-4"
              >
                <div className="flex items-center justify-between border-b border-[#242832] pb-2">
                  <span className="font-bold text-white">
                    {editingDevId !== null ? t.editDeviceBtn : t.addDeviceBtn}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowDevForm(false)}
                    className="text-zinc-400 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-zinc-400">{t.hostnameIpLabel} *</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        dir="ltr"
                        value={hostname}
                        onChange={(e) => setHostname(e.target.value)}
                        placeholder="10.12.4.10 or core.isp.net"
                        className="flex-1 rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white outline-none focus:border-brand-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleTestProbe()}
                        disabled={probing || !hostname.trim()}
                        className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1.5 text-zinc-200 hover:border-brand-500 disabled:opacity-50"
                      >
                        <Radar className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`} />
                        {t.testConnectionBtn}
                      </button>
                    </div>
                    {probeResult && (
                      <div className="mt-1 font-mono text-[11px] text-sky-400" dir="ltr">
                        {probeResult}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-zinc-400">{t.displayNameLabel}</label>
                    <input
                      type="text"
                      value={display}
                      onChange={(e) => setDisplay(e.target.value)}
                      placeholder="CCR-Tower-01"
                      className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white outline-none focus:border-brand-500"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-zinc-400">{t.osVendorLabel}</label>
                    <select
                      value={os}
                      onChange={(e) => setOs(e.target.value)}
                      className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
                    >
                      {OS_PRESETS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-zinc-400">{t.siteLabel}</label>
                    <select
                      value={siteId}
                      onChange={(e) => setSiteId(e.target.value)}
                      className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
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
                      className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
                    >
                      <option value="">{t.noParent}</option>
                      {devices
                        .filter((d) => d.device_id !== editingDevId)
                        .map((d) => (
                          <option key={d.device_id} value={d.device_id}>
                            {d.display} ({d.hostname})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-zinc-400">{t.deviceRoleLabel}</label>
                    <select
                      value={deviceRole}
                      onChange={(e) => setDeviceRole(e.target.value)}
                      className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
                    >
                      {ROLES_LIST.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-zinc-400">Hardware / Model</label>
                    <input
                      type="text"
                      value={hardware}
                      onChange={(e) => setHardware(e.target.value)}
                      placeholder="CCR2004 / B11 / AF60"
                      className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                </div>

                {/* SNMP & Vendor API Row */}
                <div className="grid gap-3 rounded border border-[#242832] bg-[#0b0c0e] p-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="flex cursor-pointer items-center gap-2 text-zinc-200 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={snmpDisable}
                      onChange={(e) => setSnmpDisable(e.target.checked)}
                      className="h-3.5 w-3.5 accent-orange-500"
                    />
                    <span>{t.snmpModeLabel}</span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 text-zinc-200 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={criticalTier}
                      onChange={(e) => setCriticalTier(e.target.checked)}
                      className="h-3.5 w-3.5 accent-orange-500"
                    />
                    <span>{t.criticalTierLabel}</span>
                  </label>

                  {!snmpDisable && (
                    <>
                      <div>
                        <label className="mb-1 block text-zinc-400">{t.snmpVerLabel}</label>
                        <select
                          value={snmpVer}
                          onChange={(e) => setSnmpVer(e.target.value as 'v1' | 'v2c' | 'v3')}
                          className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
                        >
                          <option value="v2c">v2c</option>
                          <option value="v1">v1</option>
                          <option value="v3">v3</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-zinc-400">{t.communityLabel}</label>
                        <input
                          type="text"
                          value={community}
                          onChange={(e) => setCommunity(e.target.value)}
                          placeholder={editingDevId ? '(leave empty to keep)' : 'public'}
                          className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-zinc-400">{t.portLabel}</label>
                        <input
                          type="number"
                          value={port}
                          onChange={(e) => setPort(e.target.value)}
                          className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label className="mb-1 block text-zinc-400">{t.vendorApiTypeLabel}</label>
                    <select
                      value={vendorType}
                      onChange={(e) => setVendorType(e.target.value)}
                      className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
                    >
                      {['none', 'routeros', 'uisp', 'mimosa', 'cambium'].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  {vendorType !== 'none' && (
                    <>
                      <div>
                        <label className="mb-1 block text-zinc-400">{t.apiUsernameLabel}</label>
                        <input
                          type="text"
                          value={apiUser}
                          onChange={(e) => setApiUser(e.target.value)}
                          className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-zinc-400">{t.apiPasswordLabel}</label>
                        <input
                          type="password"
                          value={apiPass}
                          onChange={(e) => setApiPass(e.target.value)}
                          className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                        />
                      </div>
                      {(vendorType === 'uisp' || vendorType === 'cambium') && (
                        <>
                          <div>
                            <label className="mb-1 block text-zinc-400">{t.apiTokenLabel}</label>
                            <input
                              type="password"
                              value={apiToken}
                              onChange={(e) => setApiToken(e.target.value)}
                              className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-zinc-400">{t.apiUrlLabel}</label>
                            <input
                              type="text"
                              value={apiUrl}
                              onChange={(e) => setApiUrl(e.target.value)}
                              className="w-full rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                            />
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDevForm(false)}
                    className="rounded border border-[#2d323e] px-3 py-1.5 text-zinc-300"
                  >
                    {t.close}
                  </button>
                  <button
                    type="submit"
                    disabled={savingDev}
                    className="rounded bg-brand-500 px-4 py-1.5 font-bold text-white hover:bg-brand-600 disabled:opacity-50"
                  >
                    {savingDev ? t.saving : t.saveChanges}
                  </button>
                </div>
              </form>
            )}

            <div className="flex items-center justify-between gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.searchDevices}
                className="w-72 rounded border border-[#242832] bg-[#131519] px-3 py-1.5 text-white outline-none focus:border-brand-500"
              />
            </div>

            <div className="overflow-x-auto rounded border border-[#242832] bg-[#131519]">
              <table className="w-full border-collapse text-start">
                <thead className="border-b border-[#242832] bg-[#0e1014] text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 text-start">ID</th>
                    <th className="px-3 py-2 text-start">{t.deviceColLabel}</th>
                    <th className="px-3 py-2 text-start">{t.siteColLabel}</th>
                    <th className="px-3 py-2 text-start">{t.deviceRoleLabel}</th>
                    <th className="px-3 py-2 text-start">SNMP / Mode</th>
                    <th className="px-3 py-2 text-end">RTT</th>
                    <th className="px-3 py-2 text-center">State</th>
                    {canManage && <th className="px-3 py-2 text-end">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242832]">
                  {filteredDevices.map((d) => (
                    <tr key={d.device_id} className="hover:bg-[#1b1e24]/60">
                      <td className="px-3 py-2 font-mono text-zinc-400">#{d.device_id}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-white">{d.display}</div>
                        <div className="font-mono text-[11px] text-zinc-400" dir="ltr">
                          {d.hostname} · {d.os || 'generic'}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-zinc-300">{d.site_name}</td>
                      <td className="px-3 py-2 font-mono text-zinc-300">{d.device_role}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-zinc-400">
                        {d.snmp_disable ? 'ICMP' : `SNMP ${d.snmpver}:${d.port}`}
                        {d.critical_tier && (
                          <span className="ms-1.5 rounded border border-brand-500/40 bg-brand-500/15 px-1 text-[10px] text-brand-500">
                            5s
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums text-sky-400" dir="ltr">
                        {d.rtt_ms !== null ? `${d.rtt_ms}ms` : '—'}
                      </td>
                      <td className="px-3 py-2 text-center font-mono">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] ${
                            d.effective_status === 'up'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : d.effective_status === 'warning'
                                ? 'bg-amber-500/15 text-amber-400'
                                : d.effective_status === 'disabled'
                                  ? 'bg-zinc-700/30 text-zinc-500'
                                  : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {d.effective_status}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-3 py-2 text-end">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handlePollNow(d)}
                              title={t.pollNowBtn}
                              className="rounded border border-[#2d323e] bg-[#1b1e24] p-1 text-sky-300 hover:border-sky-400"
                            >
                              <Activity className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditDevice(d)}
                              title={t.editDeviceBtn}
                              className="rounded border border-[#2d323e] bg-[#1b1e24] p-1 text-zinc-200 hover:border-brand-500"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleDisable(d)}
                              title={d.disabled ? 'Enable' : 'Disable'}
                              className={`rounded border border-[#2d323e] bg-[#1b1e24] p-1 ${
                                d.disabled ? 'text-amber-400' : 'text-zinc-300'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteDevice(d)}
                              title={t.deleteDeviceBtn}
                              className="rounded border border-rose-500/40 bg-rose-950/30 p-1 text-rose-300 hover:bg-rose-900/50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* TAB 2: TOWERS & SITES */}
        {tab === 'sites' && (
          <>
            {showSiteForm && canManage && (
              <form
                onSubmit={handleSaveSite}
                className="grid gap-2 rounded border border-brand-500/40 bg-[#131519] p-3 sm:grid-cols-6"
              >
                <input
                  type="text"
                  required
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder={t.siteNameLabel}
                  className="sm:col-span-2 rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
                />
                <input
                  type="text"
                  value={siteCode}
                  onChange={(e) => setSiteCode(e.target.value)}
                  placeholder={t.siteCodeLabel}
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                />
                <select
                  value={siteType}
                  onChange={(e) => setSiteType(e.target.value as 'core' | 'tower' | 'pop' | 'relay')}
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
                >
                  <option value="core">core</option>
                  <option value="tower">tower</option>
                  <option value="pop">pop</option>
                  <option value="relay">relay</option>
                </select>
                <div className="flex gap-1">
                  <input
                    type="number"
                    step="any"
                    value={siteLat}
                    onChange={(e) => setSiteLat(e.target.value)}
                    placeholder={t.latLabel}
                    className="w-1/2 rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
                  />
                  <input
                    type="number"
                    step="any"
                    value={siteLng}
                    onChange={(e) => setSiteLng(e.target.value)}
                    placeholder={t.lngLabel}
                    className="w-1/2 rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
                >
                  {t.saveChanges}
                </button>
              </form>
            )}

            <div className="overflow-x-auto rounded border border-[#242832] bg-[#131519]">
              <table className="w-full border-collapse text-start">
                <thead className="border-b border-[#242832] bg-[#0e1014] text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 text-start">ID</th>
                    <th className="px-3 py-2 text-start">{t.siteNameLabel}</th>
                    <th className="px-3 py-2 text-start">{t.siteCodeLabel}</th>
                    <th className="px-3 py-2 text-start">{t.siteTypeLabel}</th>
                    <th className="px-3 py-2 text-start">Lat / Lng</th>
                    <th className="px-3 py-2 text-end">{t.devicesTab}</th>
                    {canManage && <th className="px-3 py-2 text-end">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242832]">
                  {sites.map((s) => (
                    <tr key={s.id} className="hover:bg-[#1b1e24]/60">
                      <td className="px-3 py-2 font-mono text-zinc-400">#{s.id}</td>
                      <td className="px-3 py-2 font-semibold text-white">{s.name}</td>
                      <td className="px-3 py-2 font-mono text-zinc-300">{s.code || '—'}</td>
                      <td className="px-3 py-2 font-mono text-brand-500">{s.site_type}</td>
                      <td className="px-3 py-2 font-mono text-zinc-400" dir="ltr">
                        {s.lat ?? '—'}, {s.lng ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-end font-mono text-zinc-200">
                        {s.device_meta_count ?? 0}
                      </td>
                      {canManage && (
                        <td className="px-3 py-2 text-end">
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSiteId(s.id);
                                setSiteName(s.name);
                                setSiteCode(s.code || '');
                                setSiteType(s.site_type);
                                setSiteLat(s.lat !== null && s.lat !== undefined ? String(s.lat) : '');
                                setSiteLng(s.lng !== null && s.lng !== undefined ? String(s.lng) : '');
                                setShowSiteForm(true);
                              }}
                              className="rounded border border-[#2d323e] bg-[#1b1e24] p-1 text-zinc-200"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSite(s)}
                              className="rounded border border-rose-500/40 bg-rose-950/30 p-1 text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* TAB 3: USERS & ROLES */}
        {tab === 'users' && isAdmin && (
          <>
            {showUserForm && (
              <form
                onSubmit={handleSaveUser}
                className="grid gap-2 rounded border border-brand-500/40 bg-[#131519] p-3 sm:grid-cols-6"
              >
                <input
                  type="text"
                  required
                  disabled={editingUserId !== null}
                  value={uUsername}
                  onChange={(e) => setUUsername(e.target.value)}
                  placeholder={t.username}
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
                />
                <input
                  type="text"
                  required
                  value={uRealname}
                  onChange={(e) => setURealname(e.target.value)}
                  placeholder={t.realnameLabel}
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
                />
                <input
                  type="email"
                  value={uEmail}
                  onChange={(e) => setUEmail(e.target.value)}
                  placeholder={t.emailLabel}
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                />
                <select
                  value={uRole}
                  onChange={(e) => setURole(e.target.value)}
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 font-mono text-white"
                >
                  <option value="wisp-admin">wisp-admin</option>
                  <option value="wisp-noc">wisp-noc</option>
                  <option value="wisp-support">wisp-support</option>
                  <option value="wisp-field-tech">wisp-field-tech</option>
                </select>
                <input
                  type="password"
                  required={editingUserId === null}
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  placeholder={editingUserId ? '(keep current)' : t.password}
                  className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
                />
                <button
                  type="submit"
                  className="rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
                >
                  {t.saveChanges}
                </button>
              </form>
            )}

            <div className="overflow-x-auto rounded border border-[#242832] bg-[#131519]">
              <table className="w-full border-collapse text-start">
                <thead className="border-b border-[#242832] bg-[#0e1014] text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 text-start">ID</th>
                    <th className="px-3 py-2 text-start">{t.username}</th>
                    <th className="px-3 py-2 text-start">{t.realnameLabel}</th>
                    <th className="px-3 py-2 text-start">{t.roleLabel}</th>
                    <th className="px-3 py-2 text-center">{t.enabledLabel}</th>
                    <th className="px-3 py-2 text-end">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242832]">
                  {users.map((u) => (
                    <tr key={u.user_id} className="hover:bg-[#1b1e24]/60">
                      <td className="px-3 py-2 font-mono text-zinc-400">#{u.user_id}</td>
                      <td className="px-3 py-2 font-mono font-bold text-white">{u.username}</td>
                      <td className="px-3 py-2 text-zinc-200">{u.realname}</td>
                      <td className="px-3 py-2 font-mono text-brand-500">{u.primary_role}</td>
                      <td className="px-3 py-2 text-center font-mono">
                        <span className={u.enabled ? 'text-emerald-400' : 'text-rose-400'}>
                          {u.enabled ? 'ACTIVE' : 'DISABLED'}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-end">
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUserId(u.user_id);
                              setUUsername(u.username);
                              setURealname(u.realname);
                              setUEmail(u.email);
                              setUPassword('');
                              setURole(u.primary_role);
                              setUEnabled(u.enabled);
                              setShowUserForm(true);
                            }}
                            className="rounded border border-[#2d323e] bg-[#1b1e24] p-1 text-zinc-200"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          {u.user_id !== user.id && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteUser(u)}
                              className="rounded border border-rose-500/40 bg-rose-950/30 p-1 text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* TAB 4: AUDIT LOGS */}
        {tab === 'audit' && canManage && (
          <div className="overflow-x-auto rounded border border-[#242832] bg-[#131519]">
            <table className="w-full border-collapse text-start">
              <thead className="border-b border-[#242832] bg-[#0e1014] text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-start">Action</th>
                  <th className="px-3 py-2 text-start">Result</th>
                  <th className="px-3 py-2 text-start">Device</th>
                  <th className="px-3 py-2 text-end">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242832] font-mono">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#1b1e24]/60">
                    <td className="px-3 py-2 text-zinc-200">{log.action}</td>
                    <td className="px-3 py-2">
                      <span className={log.result === 'success' ? 'text-emerald-400' : 'text-rose-400'}>
                        {log.result}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-zinc-400">{log.device_id ? `#${log.device_id}` : '—'}</td>
                    <td className="px-3 py-2 text-end text-zinc-500">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
