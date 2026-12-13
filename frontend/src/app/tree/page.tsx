'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertOctagon,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Radio,
  RefreshCw,
  Search,
  Zap,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { DeviceSensorDrawer } from '@/components/DeviceSensorDrawer';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type {
  AuthUser,
  EffectiveStatus,
  LiveDeviceSnapshot,
  TopologyNode,
  TopologyTreeResponse,
  WispSite,
} from '@/lib/types';

function flattenNodes(nodes: TopologyNode[]): TopologyNode[] {
  const out: TopologyNode[] = [];
  for (const n of nodes) {
    out.push(n);
    if (n.children?.length) {
      out.push(...flattenNodes(n.children));
    }
  }
  return out;
}

export default function PrtgTreePage() {
  const { t } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tree, setTree] = useState<TopologyTreeResponse | null>(null);
  const [sites, setSites] = useState<WispSite[]>([]);
  const [liveMap, setLiveMap] = useState<Record<number, LiveDeviceSnapshot>>({});
  const [liveHealthy, setLiveHealthy] = useState(false);
  const [search, setSearch] = useState('');
  const [expandedSites, setExpandedSites] = useState<Record<string, boolean>>({});
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTree = useCallback(
    async (query = search) => {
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

        const [treeRes, sitesRes] = await Promise.all([
          wispApi.topologyTree(query || undefined),
          wispApi.sites().catch(() => ({ sites: [] })),
        ]);
        setTree(treeRes);
        setSites(sitesRes.sites);

        setExpandedSites((prev) => {
          const next = { ...prev };
          for (const s of treeRes.sites) {
            if (next[s.site_name] === undefined) {
              next[s.site_name] =
                s.counts.down_root_cause > 0 ||
                s.counts.unreachable_via_parent > 0 ||
                treeRes.sites.length <= 5;
            }
          }
          return next;
        });
      } catch {
        router.replace('/login');
      } finally {
        setLoading(false);
      }
    },
    [router, search, user],
  );

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace('/login');
      return;
    }
    void loadTree('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll 5s live snapshot for critical-tier devices using Bearer token
  useEffect(() => {
    if (!user) return;
    let active = true;

    const pullLive = async () => {
      try {
        const res = await wispApi.liveSnapshot();
        if (!active) return;
        const mapped: Record<number, LiveDeviceSnapshot> = {};
        for (const [k, val] of Object.entries(res.devices || {})) {
          mapped[Number(k)] = val;
        }
        setLiveMap(mapped);
        setLiveHealthy(true);
      } catch {
        if (active) setLiveHealthy(false);
      }
    };

    void pullLive();
    const timer = setInterval(() => void pullLive(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user]);

  const allDevices = useMemo(() => {
    if (!tree) return [];
    return tree.sites.flatMap((s) => flattenNodes(s.devices));
  }, [tree]);

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        {t.loading}
      </div>
    );
  }

  const canManage =
    user.primary_role === 'wisp-admin' || user.primary_role === 'wisp-noc';

  return (
    <AppShell user={user}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">{t.treeTitle}</h1>
          <p className="mt-0.5 text-xs text-slate-400">{t.treeSubtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
              liveHealthy
                ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300'
                : 'border-amber-500/30 bg-amber-950/30 text-amber-300'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            {liveHealthy ? t.liveConnected : t.liveReconnecting}
          </span>

          <button
            type="button"
            onClick={() => void loadTree(search)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-brand-500"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t.refresh}
          </button>
        </div>
      </div>

      {/* Root-Cause Suppression & Blast Radius Banner */}
      {tree && tree.root_outages.length > 0 && (
        <div className="mb-5 rounded-2xl border border-rose-500/40 bg-rose-950/25 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold text-rose-300">
            <AlertOctagon className="h-4 w-4" />
            {t.rootOutagesTitle}
          </div>
          <div className="flex flex-wrap gap-2">
            {tree.root_outages.map((ro) => (
              <button
                key={ro.device_id}
                type="button"
                onClick={() => setSelectedDeviceId(ro.device_id)}
                className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-slate-900/90 px-3 py-2 text-xs text-white transition hover:border-rose-400"
              >
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                <span className="font-semibold">{ro.name}</span>
                <span className="text-slate-400">({ro.site_name})</span>
                {ro.blast_radius_count > 0 && (
                  <span className="rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-rose-200">
                    +{ro.blast_radius_count} {t.affectedDevices}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative mb-5">
        <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => {
            const next = e.target.value;
            setSearch(next);
            void loadTree(next);
          }}
          placeholder={t.searchDevices}
          className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2.5 pe-4 ps-10 text-sm text-white outline-none transition focus:border-brand-500"
        />
      </div>

      {/* Hierarchical Tower -> Parent -> Child Tree */}
      {!tree?.sites.length && !loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center text-sm text-slate-400">
          {t.noDevicesFound}
        </div>
      ) : (
        <div className="space-y-3">
          {tree?.sites.map((site) => {
            const isOpen = !!expandedSites[site.site_name];
            return (
              <div
                key={site.site_name}
                className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/75"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedSites((prev) => ({
                      ...prev,
                      [site.site_name]: !isOpen,
                    }))
                  }
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-start transition hover:bg-slate-800/60"
                >
                  <div className="flex items-center gap-2 font-semibold text-white">
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    )}
                    <span className="text-sm">{site.site_name}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-emerald-300">
                      {site.counts.up} {t.statusUp}
                    </span>
                    {site.counts.warning > 0 && (
                      <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-amber-300">
                        {site.counts.warning} {t.statusWarning}
                      </span>
                    )}
                    {site.counts.down_root_cause > 0 && (
                      <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-rose-300">
                        {site.counts.down_root_cause} {t.statusRootDown}
                      </span>
                    )}
                    {site.counts.unreachable_via_parent > 0 && (
                      <span className="rounded-full bg-slate-700/80 px-2.5 py-0.5 text-slate-300">
                        {site.counts.unreachable_via_parent} {t.statusUnreachableParent}
                      </span>
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="divide-y divide-slate-800/70 border-t border-slate-800">
                    {site.devices.map((node) => (
                      <TreeNodeRow
                        key={node.device_id}
                        node={node}
                        depth={0}
                        liveMap={liveMap}
                        onSelect={setSelectedDeviceId}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <DeviceSensorDrawer
        deviceId={selectedDeviceId}
        allDevices={allDevices}
        sites={sites}
        canManage={canManage}
        onClose={() => setSelectedDeviceId(null)}
        onSaved={() => void loadTree(search)}
      />
    </AppShell>
  );
}

function TreeNodeRow({
  node,
  depth,
  liveMap,
  onSelect,
}: {
  node: TopologyNode;
  depth: number;
  liveMap: Record<number, LiveDeviceSnapshot>;
  onSelect: (deviceId: number) => void;
}) {
  const { t } = useI18n();
  const live = liveMap[node.device_id];
  const rtt = live?.rtt_ms ?? node.rtt_ms;
  const loss = live?.loss_pct ?? node.loss_pct;

  const status: EffectiveStatus = live
    ? live.status === 'offline'
      ? node.effective_status === 'unreachable_via_parent'
        ? 'unreachable_via_parent'
        : 'down_root_cause'
      : (live.rtt_ms !== null && live.rtt_ms >= 80) || live.loss_pct >= 5
        ? 'warning'
        : 'up'
    : node.effective_status;

  const pillStyle = {
    up: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    warning: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    down_root_cause: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    unreachable_via_parent: 'bg-slate-800 text-slate-300 border-slate-700',
    disabled: 'bg-slate-900 text-slate-500 border-slate-800',
  }[status];

  const statusLabel = {
    up: t.statusUp,
    warning: t.statusWarning,
    down_root_cause: t.statusRootDown,
    unreachable_via_parent: t.statusUnreachableParent,
    disabled: t.statusDisabled,
  }[status];

  return (
    <>
      <div
        onClick={() => onSelect(node.device_id)}
        style={{ paddingInlineStart: `${16 + depth * 22}px` }}
        className="flex cursor-pointer flex-wrap items-center justify-between gap-3 py-3 pe-4 transition hover:bg-slate-800/40"
      >
        <div className="flex items-center gap-2.5">
          {depth > 0 && <GitBranch className="h-3.5 w-3.5 text-slate-500" />}
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              status === 'up'
                ? 'bg-emerald-400'
                : status === 'warning'
                  ? 'bg-amber-400'
                  : status === 'down_root_cause'
                    ? 'bg-rose-500'
                    : 'bg-slate-500'
            }`}
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-white">{node.name}</span>
              {node.critical_tier && (
                <span className="rounded bg-brand-600/20 px-1.5 py-0.5 text-[10px] font-bold text-brand-500">
                  {t.fastLiveBadge}
                </span>
              )}
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                {node.device_role}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              {node.hostname}
              {node.root_cause_device_name && status === 'unreachable_via_parent' && (
                <span className="ms-2 text-amber-300">
                  ({t.viaParent}: {node.root_cause_device_name})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {node.sensors_summary.wireless_count > 0 && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-800/80 px-2 py-1 text-[11px] text-slate-300">
              <Radio className="h-3 w-3 text-brand-500" />
              {node.sensors_summary.wireless_count}
            </span>
          )}

          <span className="rounded-lg bg-slate-800/80 px-2 py-1 text-[11px] text-slate-300">
            {t.portsLabel}: {node.sensors_summary.ports_up}/
            {node.sensors_summary.ports_up + node.sensors_summary.ports_down}
          </span>

          {rtt !== null && (
            <span className="rounded-lg bg-slate-800/80 px-2 py-1 font-mono text-[11px] text-sky-300">
              {rtt} ms
            </span>
          )}

          {loss !== null && loss > 0 && (
            <span className="rounded-lg bg-amber-950/60 px-2 py-1 font-mono text-[11px] text-amber-300">
              {loss}% {t.lossPct}
            </span>
          )}

          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pillStyle}`}>
            {statusLabel}
          </span>
        </div>
      </div>

      {node.children?.map((child) => (
        <TreeNodeRow
          key={child.device_id}
          node={child}
          depth={depth + 1}
          liveMap={liveMap}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}
