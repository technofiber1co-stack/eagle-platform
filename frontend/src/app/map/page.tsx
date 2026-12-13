'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Globe2, Link2, Network, Plus, RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { DeviceSensorDrawer } from '@/components/DeviceSensorDrawer';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type {
  AuthUser,
  MapLink,
  MapNode,
  MapTopologyResponse,
  TopologyNode,
  WispSite,
} from '@/lib/types';

const ROLE_ROW: Record<string, number> = {
  core_router: 0,
  backhaul: 1,
  switch: 2,
  sector: 3,
  cpe: 4,
  ups: 4,
  other: 3,
};

export default function NetworkMapPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mapData, setMapData] = useState<MapTopologyResponse | null>(null);
  const [sites, setSites] = useState<WispSite[]>([]);
  const [viewMode, setViewMode] = useState<'logical' | 'geo'>('logical');
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null);
  const [showAddLink, setShowAddLink] = useState(false);
  const [loading, setLoading] = useState(true);

  // Add Link form
  const [srcId, setSrcId] = useState<string>('');
  const [dstId, setDstId] = useState<string>('');
  const [linkType, setLinkType] = useState<'backhaul' | 'fiber' | 'sector_cpe' | 'switch_uplink'>(
    'backhaul',
  );
  const [capacityMbps, setCapacityMbps] = useState<string>('');
  const [distanceKm, setDistanceKm] = useState<string>('');

  const loadMap = useCallback(async () => {
    setLoading(true);
    try {
      const currentUser = user ?? (await wispApi.me()).user;
      if (!user) {
        if (currentUser.primary_role === 'wisp-field-tech') {
          router.replace('/tech');
          return;
        }
        setUser(currentUser);
      }

      const [mRes, sRes] = await Promise.all([
        wispApi.mapTopology(),
        wispApi.sites().catch(() => ({ sites: [] })),
      ]);
      setMapData(mRes);
      setSites(sRes.sites);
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
    void loadMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logicalPositions = useMemo(() => {
    if (!mapData) return new Map<number, { x: number; y: number }>();
    const buckets: Record<number, MapNode[]> = {};
    for (const node of mapData.nodes) {
      const row = ROLE_ROW[node.device_role] ?? 3;
      buckets[row] ??= [];
      buckets[row].push(node);
    }

    const pos = new Map<number, { x: number; y: number }>();
    const width = 960;
    Object.entries(buckets).forEach(([rowIdxStr, items]) => {
      const rowIdx = Number(rowIdxStr);
      const y = 75 + rowIdx * 105;
      const step = width / (items.length + 1);
      items.forEach((n, idx) => {
        pos.set(n.device_id, { x: step * (idx + 1), y });
      });
    });
    return pos;
  }, [mapData]);

  const geoProjection = useMemo(() => {
    if (!mapData) return null;
    const validSites = mapData.sites.filter((s) => s.lat !== null && s.lng !== null);
    if (!validSites.length) return null;

    const lats = validSites.map((s) => s.lat as number);
    const lngs = validSites.map((s) => s.lng as number);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const spanLat = Math.max(0.01, maxLat - minLat);
    const spanLng = Math.max(0.01, maxLng - minLng);

    const project = (lat: number, lng: number) => ({
      x: 90 + ((lng - minLng) / spanLng) * 780,
      y: 480 - ((lat - minLat) / spanLat) * 400,
    });

    const siteCoords = new Map<string, { x: number; y: number }>();
    for (const s of validSites) {
      siteCoords.set(s.name, project(s.lat as number, s.lng as number));
    }

    return { validSites, siteCoords };
  }, [mapData]);

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcId || !dstId) return;
    await wispApi.createMapLink({
      source_device_id: Number(srcId),
      target_device_id: Number(dstId),
      link_type: linkType,
      capacity_mbps: capacityMbps ? Number(capacityMbps) : null,
      distance_km: distanceKm ? Number(distanceKm) : null,
    });
    setShowAddLink(false);
    setCapacityMbps('');
    setDistanceKm('');
    await loadMap();
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        {t.loading}
      </div>
    );
  }

  const canManage =
    user.primary_role === 'wisp-admin' || user.primary_role === 'wisp-noc';

  const asTopologyNodes: TopologyNode[] = (mapData?.nodes || []).map((n) => ({
    ...n,
    os: null,
    hardware: null,
    site_type: 'tower',
    parent_device_id: null,
    vendor_api_type: 'none',
    disabled: n.effective_status === 'disabled',
    raw_up: n.effective_status === 'up' || n.effective_status === 'warning',
    root_cause_device_id: null,
    root_cause_device_name: null,
    blast_radius_count: 0,
    uptime_seconds: null,
    loss_pct: null,
    live_source: n.critical_tier ? 'fast_5s' : 'standard_60s',
    last_reachable_at: null,
    sensors_summary: { ports_up: 0, ports_down: 0, wireless_count: 0, alerts_warn: 0 },
    children: [],
  }));

  return (
    <AppShell user={user}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">{t.mapTitle}</h1>
          <p className="mt-0.5 text-xs text-slate-400">{t.mapSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('logical')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                viewMode === 'logical' ? 'bg-brand-600 text-white' : 'text-slate-300'
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              {t.logicalMapTab}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('geo')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                viewMode === 'geo' ? 'bg-brand-600 text-white' : 'text-slate-300'
              }`}
            >
              <Globe2 className="h-3.5 w-3.5" />
              {t.geoMapTab}
            </button>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddLink((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-500"
            >
              <Plus className="h-3.5 w-3.5" />
              {t.addLink}
            </button>
          )}

          <button
            type="button"
            onClick={() => void loadMap()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs text-slate-200 hover:border-brand-500"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.refresh}
          </button>
        </div>
      </div>

      {/* Add Link Form */}
      {showAddLink && canManage && mapData && (
        <form
          onSubmit={handleCreateLink}
          className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 text-xs sm:grid-cols-5"
        >
          <select
            required
            value={srcId}
            onChange={(e) => setSrcId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          >
            <option value="">{t.sourceDevice}</option>
            {mapData.nodes.map((n) => (
              <option key={n.device_id} value={n.device_id}>
                {n.name}
              </option>
            ))}
          </select>

          <select
            required
            value={dstId}
            onChange={(e) => setDstId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          >
            <option value="">{t.targetDevice}</option>
            {mapData.nodes
              .filter((n) => String(n.device_id) !== srcId)
              .map((n) => (
                <option key={n.device_id} value={n.device_id}>
                  {n.name}
                </option>
              ))}
          </select>

          <select
            value={linkType}
            onChange={(e) => setLinkType(e.target.value as MapLink['link_type'])}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          >
            <option value="backhaul">Backhaul</option>
            <option value="fiber">Fiber</option>
            <option value="switch_uplink">Switch Uplink</option>
            <option value="sector_cpe">Sector / CPE</option>
          </select>

          <input
            type="number"
            step="0.1"
            value={capacityMbps}
            onChange={(e) => setCapacityMbps(e.target.value)}
            placeholder={t.capacityMbps}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />

          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 font-semibold text-white hover:bg-brand-500"
          >
            <Link2 className="h-3.5 w-3.5" />
            {t.createLink}
          </button>
        </form>
      )}

      {/* Logical Topology Canvas */}
      {viewMode === 'logical' && (
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
          <svg viewBox="0 0 960 560" className="h-[520px] w-full">
            <defs>
              <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke="rgba(148,163,184,0.08)"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="960" height="560" fill="url(#grid)" />

            {/* Links */}
            {mapData?.links.map((link) => {
              const p1 = logicalPositions.get(link.source_device_id);
              const p2 = logicalPositions.get(link.target_device_id);
              if (!p1 || !p2) return null;

              const color =
                link.status === 'down'
                  ? '#f43f5e'
                  : link.status === 'degraded'
                    ? '#f59e0b'
                    : '#10b981';

              return (
                <g key={link.id}>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={color}
                    strokeWidth={link.link_type === 'backhaul' ? 2.8 : 1.8}
                    strokeDasharray={link.status === 'down' ? '6 4' : undefined}
                    opacity={0.8}
                  />
                  {link.capacity_mbps && (
                    <text
                      x={(p1.x + p2.x) / 2}
                      y={(p1.y + p2.y) / 2 - 6}
                      fill="#94a3b8"
                      fontSize="10"
                      textAnchor="middle"
                    >
                      {link.capacity_mbps}M
                    </text>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {mapData?.nodes.map((node) => {
              const pt = logicalPositions.get(node.device_id);
              if (!pt) return null;

              const fill =
                node.effective_status === 'up'
                  ? '#10b981'
                  : node.effective_status === 'warning'
                    ? '#f59e0b'
                    : node.effective_status === 'down_root_cause'
                      ? '#f43f5e'
                      : '#64748b';

              return (
                <g
                  key={node.device_id}
                  onClick={() => setSelectedDeviceId(node.device_id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={18}
                    fill="#0f172a"
                    stroke={fill}
                    strokeWidth={3}
                  />
                  <circle cx={pt.x} cy={pt.y} r={6} fill={fill} />
                  <text
                    x={pt.x}
                    y={pt.y + 32}
                    fill="#f1f5f9"
                    fontSize="11"
                    fontWeight="600"
                    textAnchor="middle"
                  >
                    {node.name}
                  </text>
                  <text
                    x={pt.x}
                    y={pt.y + 45}
                    fill="#94a3b8"
                    fontSize="9"
                    textAnchor="middle"
                  >
                    {node.device_role}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* Geographic Tower & Backhaul View */}
      {viewMode === 'geo' && (
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          {!geoProjection ? (
            <div className="p-8 text-center text-sm text-slate-400">{t.noGeoCoords}</div>
          ) : (
            <svg viewBox="0 0 960 540" className="h-[520px] w-full">
              <defs>
                <pattern id="geoGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path
                    d="M 40 0 L 0 0 0 40"
                    fill="none"
                    stroke="rgba(56,189,248,0.08)"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
              <rect width="960" height="540" fill="url(#geoGrid)" />

              {/* Inter-site Links */}
              {mapData?.links.map((link) => {
                const srcNode = mapData.nodes.find((n) => n.device_id === link.source_device_id);
                const dstNode = mapData.nodes.find((n) => n.device_id === link.target_device_id);
                if (!srcNode || !dstNode || srcNode.site_name === dstNode.site_name) return null;
                const p1 = geoProjection.siteCoords.get(srcNode.site_name);
                const p2 = geoProjection.siteCoords.get(dstNode.site_name);
                if (!p1 || !p2) return null;
                const stroke =
                  link.status === 'down'
                    ? '#f43f5e'
                    : link.status === 'degraded'
                      ? '#f59e0b'
                      : '#38bdf8';

                return (
                  <line
                    key={link.id}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={stroke}
                    strokeWidth={2.5}
                  />
                );
              })}

              {/* Site Pins */}
              {geoProjection.validSites.map((s) => {
                const pt = geoProjection.siteCoords.get(s.name);
                if (!pt) return null;
                const color = s.down > 0 ? '#f43f5e' : s.warning > 0 ? '#f59e0b' : '#10b981';

                return (
                  <g key={s.name}>
                    <circle cx={pt.x} cy={pt.y} r={14} fill="#0f172a" stroke={color} strokeWidth={3} />
                    <text
                      x={pt.x}
                      y={pt.y + 28}
                      fill="#f8fafc"
                      fontSize="12"
                      fontWeight="700"
                      textAnchor="middle"
                    >
                      {s.name}
                    </text>
                    <text
                      x={pt.x}
                      y={pt.y + 42}
                      fill="#94a3b8"
                      fontSize="10"
                      textAnchor="middle"
                    >
                      {s.up}↑ / {s.down}↓
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      )}

      <DeviceSensorDrawer
        deviceId={selectedDeviceId}
        allDevices={asTopologyNodes}
        sites={sites}
        canManage={canManage}
        onClose={() => setSelectedDeviceId(null)}
        onSaved={() => void loadMap()}
      />
    </AppShell>
  );
}
