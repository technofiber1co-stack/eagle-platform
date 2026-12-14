'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Globe2, Link2, Plus, Radar, RefreshCw, Trash2 } from 'lucide-react';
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

export default function SpatialRadarMapPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mapData, setMapData] = useState<MapTopologyResponse | null>(null);
  const [sites, setSites] = useState<WispSite[]>([]);
  const [viewMode, setViewMode] = useState<'radar' | 'geo'>('radar');
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null);
  const [showAddLink, setShowAddLink] = useState(false);
  const [loading, setLoading] = useState(true);

  const [srcId, setSrcId] = useState<string>('');
  const [dstId, setDstId] = useState<string>('');
  const [linkType, setLinkType] = useState<'backhaul' | 'fiber' | 'sector_cpe' | 'switch_uplink'>(
    'backhaul',
  );
  const [capacityMbps, setCapacityMbps] = useState<string>('');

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

  // Spatial Radar concentric coordinates by device_role (Core center, Backhaul ring 1, Switch/Sector ring 2, CPE outer ring)
  const radarPositions = useMemo(() => {
    if (!mapData) return new Map<number, { x: number; y: number }>();
    const cx = 480;
    const cy = 260;
    const ringRadius: Record<string, number> = {
      core_router: 0,
      backhaul: 110,
      switch: 185,
      sector: 195,
      cpe: 255,
      ups: 255,
      other: 190,
    };

    const groups: Record<number, MapNode[]> = {};
    for (const n of mapData.nodes) {
      const r = ringRadius[n.device_role] ?? 190;
      groups[r] ??= [];
      groups[r].push(n);
    }

    const pos = new Map<number, { x: number; y: number }>();
    Object.entries(groups).forEach(([radStr, items]) => {
      const rad = Number(radStr);
      if (rad === 0 && items.length === 1) {
        pos.set(items[0].device_id, { x: cx, y: cy });
        return;
      }
      const effRad = rad === 0 ? 55 : rad;
      items.forEach((n, idx) => {
        const angle = (idx / items.length) * Math.PI * 2 - Math.PI / 2;
        pos.set(n.device_id, {
          x: cx + Math.cos(angle) * effRad * 1.35,
          y: cy + Math.sin(angle) * effRad * 0.85,
        });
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
      y: 470 - ((lat - minLat) / spanLat) * 390,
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
    });
    setShowAddLink(false);
    setCapacityMbps('');
    await loadMap();
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0c0e] text-xs text-zinc-400">
        {t.loading}
      </div>
    );
  }

  const canManage =
    user.primary_role === 'wisp-admin' || user.primary_role === 'wisp-noc';

  const selectedNode = mapData?.nodes.find((n) => n.device_id === selectedDeviceId) || null;
  const downLinksCount = mapData?.links.filter((l) => l.status === 'down').length ?? 0;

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
      <div className="space-y-3 text-xs">
        {/* Compact Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242832] bg-[#131519] px-3 py-2">
          <div>
            <span className="font-bold text-white">{t.mapTitle}</span>
            <span className="ms-2 hidden text-zinc-400 sm:inline">— {t.mapSubtitle}</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded border border-[#2d323e] bg-[#07080a] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('radar')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
                  viewMode === 'radar' ? 'bg-brand-500 text-white' : 'text-zinc-400'
                }`}
              >
                <Radar className="h-3.5 w-3.5" />
                {t.logicalMapTab}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('geo')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${
                  viewMode === 'geo' ? 'bg-brand-500 text-white' : 'text-zinc-400'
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
                className="inline-flex items-center gap-1 rounded bg-brand-500 px-2.5 py-1 font-bold text-white hover:bg-brand-600"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.addLink}
              </button>
            )}

            <button
              type="button"
              onClick={() => void loadMap()}
              className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1 text-zinc-200 hover:border-brand-500"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              {t.refresh}
            </button>
          </div>
        </div>

        {showAddLink && canManage && mapData && (
          <form
            onSubmit={handleCreateLink}
            className="grid gap-2 rounded border border-[#242832] bg-[#131519] p-3 sm:grid-cols-5"
          >
            <select
              required
              value={srcId}
              onChange={(e) => setSrcId(e.target.value)}
              className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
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
              className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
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
              className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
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
              className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1.5 text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded bg-brand-500 px-3 py-1.5 font-bold text-white"
            >
              <Link2 className="h-3.5 w-3.5" />
              {t.createLink}
            </button>
          </form>
        )}

        {/* Spatial Radar Canvas with Floating HUD Strips */}
        {viewMode === 'radar' && (
          <div className="relative overflow-hidden rounded border border-[#242832] bg-[#07080a]">
            <svg viewBox="0 0 960 520" className="h-[520px] w-full">
              {/* Concentric Radar Rings */}
              {[105, 190, 275].map((r) => (
                <ellipse
                  key={r}
                  cx={480}
                  cy={260}
                  rx={r * 1.35}
                  ry={r * 0.85}
                  fill="none"
                  stroke="rgba(249,115,22,0.12)"
                  strokeDasharray="3 5"
                />
              ))}
              <line x1="480" y1="20" x2="480" y2="500" stroke="rgba(148,163,184,0.08)" />
              <line x1="60" y1="260" x2="900" y2="260" stroke="rgba(148,163,184,0.08)" />

              {/* Animated Packet Flow Links */}
              {mapData?.links.map((link) => {
                const p1 = radarPositions.get(link.source_device_id);
                const p2 = radarPositions.get(link.target_device_id);
                if (!p1 || !p2) return null;

                const stroke =
                  link.status === 'down'
                    ? '#ef4444'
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
                      stroke={stroke}
                      strokeWidth={link.link_type === 'backhaul' ? 2.4 : 1.6}
                      className={link.status !== 'down' ? 'radar-flow-line' : undefined}
                      strokeDasharray={link.status === 'down' ? '4 4' : undefined}
                      opacity={0.85}
                    />
                    {link.capacity_mbps && (
                      <text
                        x={(p1.x + p2.x) / 2}
                        y={(p1.y + p2.y) / 2 - 5}
                        fill="#a1a1aa"
                        fontSize="10"
                        textAnchor="middle"
                      >
                        {link.capacity_mbps}M
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Radar Nodes */}
              {mapData?.nodes.map((node) => {
                const pt = radarPositions.get(node.device_id);
                if (!pt) return null;

                const stroke =
                  node.effective_status === 'up'
                    ? '#10b981'
                    : node.effective_status === 'warning'
                      ? '#f59e0b'
                      : node.effective_status === 'down_root_cause'
                        ? '#ef4444'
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
                      r={node.device_role === 'core_router' ? 20 : 14}
                      fill="#131519"
                      stroke={stroke}
                      strokeWidth={2.5}
                    />
                    <circle cx={pt.x} cy={pt.y} r={4.5} fill={stroke} />
                    <text
                      x={pt.x}
                      y={pt.y + 28}
                      fill="#f4f4f5"
                      fontSize="11"
                      fontWeight="600"
                      textAnchor="middle"
                    >
                      {node.name}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Floating Razor-Thin HUD Strip */}
            <div className="pointer-events-none absolute start-3 top-3 w-64 rounded border border-[#2d323e] bg-[#0b0c0e]/85 p-3 font-mono backdrop-blur">
              <div className="mb-1.5 font-bold text-brand-500">SPATIAL RADAR HUD</div>
              <div className="space-y-1 text-[11px] text-zinc-300">
                <div className="flex justify-between">
                  <span>NODES:</span>
                  <span>{mapData?.nodes.length ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span>LINKS:</span>
                  <span>{mapData?.links.length ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span>DOWN LINKS:</span>
                  <span className={downLinksCount > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                    {downLinksCount}
                  </span>
                </div>
                {selectedNode && (
                  <div className="mt-1.5 border-t border-[#242832] pt-1.5 text-white">
                    {selectedNode.name} · {selectedNode.rtt_ms ?? '—'}ms
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Geographic GIS View */}
        {viewMode === 'geo' && (
          <div className="space-y-3">
            <div className="relative overflow-hidden rounded border border-[#242832] bg-[#07080a] p-3">
              {!geoProjection ? (
                <div className="p-8 text-center text-zinc-400">
                  {t.noGeoCoords}{' '}
                  <Link href="/devices" className="text-brand-500 underline">
                    {t.sitesTab}
                  </Link>
                </div>
              ) : (
                <svg viewBox="0 0 960 520" className="h-[520px] w-full">
                  <defs>
                    <pattern id="geoGrid" width="60" height="60" patternUnits="userSpaceOnUse">
                      <path d="M 60 0 L 0 0 0 60" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
                    </pattern>
                  </defs>
                  <rect width="960" height="520" fill="url(#geoGrid)" />
                  <circle cx="480" cy="260" r="220" fill="none" stroke="rgba(249,115,22,0.08)" strokeDasharray="4 6" />
                  <circle cx="480" cy="260" r="120" fill="none" stroke="rgba(249,115,22,0.08)" strokeDasharray="4 6" />

                  {mapData?.links.map((link) => {
                    const sNode = mapData.nodes.find((n) => n.device_id === link.source_device_id);
                    const dNode = mapData.nodes.find((n) => n.device_id === link.target_device_id);
                    if (!sNode || !dNode || sNode.site_name === dNode.site_name) return null;
                    const p1 = geoProjection.siteCoords.get(sNode.site_name);
                    const p2 = geoProjection.siteCoords.get(dNode.site_name);
                    if (!p1 || !p2) return null;
                    return (
                      <g key={link.id}>
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={link.status === 'down' ? '#ef4444' : '#f97316'}
                          strokeWidth={2.2}
                          className={link.status !== 'down' ? 'radar-flow-line' : undefined}
                        />
                        {link.distance_km && (
                          <text
                            x={(p1.x + p2.x) / 2}
                            y={(p1.y + p2.y) / 2 - 6}
                            fill="#94a3b8"
                            fontSize="10"
                            textAnchor="middle"
                          >
                            {link.distance_km} km
                          </text>
                        )}
                      </g>
                    );
                  })}
                  {geoProjection.validSites.map((s) => {
                    const pt = geoProjection.siteCoords.get(s.name);
                    if (!pt) return null;
                    const color = s.down > 0 ? '#ef4444' : s.warning > 0 ? '#f59e0b' : '#10b981';
                    return (
                      <g key={s.name}>
                        <circle cx={pt.x} cy={pt.y} r={22} fill={color} opacity={0.12} />
                        <circle cx={pt.x} cy={pt.y} r={12} fill="#131519" stroke={color} strokeWidth={2.5} />
                        <circle cx={pt.x} cy={pt.y} r={4} fill={color} />
                        <text x={pt.x} y={pt.y + 27} fill="#fff" fontSize="11" fontWeight="700" textAnchor="middle">
                          {s.name} ({s.up}↑ / {s.down}↓)
                        </text>
                        <text x={pt.x} y={pt.y + 41} fill="#71717a" fontSize="9" textAnchor="middle">
                          {Number(s.lat).toFixed(4)}, {Number(s.lng).toFixed(4)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          </div>
        )}

        {/* Links Strip for quick inspection & removal */}
        {mapData && mapData.links.length > 0 && (
          <div className="rounded border border-[#242832] bg-[#131519] p-2.5">
            <div className="flex flex-wrap gap-2">
              {mapData.links.map((lk) => (
                <div
                  key={lk.id}
                  className="inline-flex items-center gap-2 rounded border border-[#242832] bg-[#0b0c0e] px-2.5 py-1 font-mono text-[11px]"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      lk.status === 'down' ? 'bg-rose-500' : lk.status === 'degraded' ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                  <span className="text-zinc-200">
                    {lk.source_name} → {lk.target_name}
                  </span>
                  <span className="text-zinc-500">({lk.link_type})</span>
                  {canManage && lk.db_id && (
                    <button
                      type="button"
                      onClick={async () => {
                        await wispApi.deleteMapLink(lk.db_id as number);
                        await loadMap();
                      }}
                      className="text-rose-400 hover:text-rose-300"
                      title={t.deleteDeviceBtn}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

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
