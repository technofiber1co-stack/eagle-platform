'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertOctagon,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Plus,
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
      <div className="flex min-h-screen items-center justify-center bg-[#0b0c0e] text-xs text-zinc-400">
        {t.loading}
      </div>
    );
  }

  const canManage =
    user.primary_role === 'wisp-admin' || user.primary_role === 'wisp-noc';

  return (
    <AppShell user={user}>
      <div className="space-y-3 text-xs">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242832] bg-[#131519] px-3 py-2">
          <div className="flex items-center gap-3">
            <span className="font-bold text-white">{t.treeTitle}</span>
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] ${
                liveHealthy
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
              }`}
            >
              <Zap className="h-3 w-3" />
              {liveHealthy ? t.liveConnected : t.liveReconnecting}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  const next = e.target.value;
                  setSearch(next);
                  void loadTree(next);
                }}
                placeholder={t.searchDevices}
                className="w-56 rounded border border-[#2d323e] bg-[#07080a] py-1 pe-2 ps-8 text-white outline-none focus:border-brand-500"
              />
            </div>

            {canManage && (
              <Link
                href="/devices"
                className="inline-flex items-center gap-1 rounded bg-brand-500 px-2.5 py-1 font-bold text-white hover:bg-brand-600"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.addDeviceBtn}
              </Link>
            )}

            <button
              type="button"
              onClick={() => void loadTree(search)}
              className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1 text-zinc-200 hover:border-brand-500"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              {t.refresh}
            </button>
          </div>
        </div>

        {/* Root-Cause Suppression Banner */}
        {tree && tree.root_outages.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded border border-rose-500/40 bg-rose-950/20 px-3 py-2">
            <span className="flex items-center gap-1.5 font-bold text-rose-300">
              <AlertOctagon className="h-3.5 w-3.5" />
              {t.rootOutagesTitle}:
            </span>
            {tree.root_outages.map((ro) => (
              <button
                key={ro.device_id}
                type="button"
                onClick={() => setSelectedDeviceId(ro.device_id)}
                className="rounded border border-rose-500/40 bg-[#0b0c0e] px-2 py-0.5 font-mono text-rose-200 hover:border-rose-400"
              >
                {ro.name} (+{ro.blast_radius_count} {t.affectedDevices})
              </button>
            ))}
          </div>
        )}

        {/* Split-Pane Matrix + Docked Inspector */}
        <div
          className={`grid gap-3 ${
            selectedDeviceId !== null ? 'lg:grid-cols-[1fr_430px]' : 'grid-cols-1'
          }`}
        >
          <div className="space-y-2">
            {!tree?.sites.length && !loading ? (
              <div className="rounded border border-[#242832] bg-[#131519] p-6 text-center text-zinc-400">
                {t.noDevicesFound}
              </div>
            ) : (
              tree?.sites.map((site) => {
                const isOpen = !!expandedSites[site.site_name];
                return (
                  <div
                    key={site.site_name}
                    className="overflow-hidden rounded border border-[#242832] bg-[#131519]"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSites((prev) => ({
                          ...prev,
                          [site.site_name]: !isOpen,
                        }))
                      }
                      className="flex w-full items-center justify-between bg-[#1b1e24]/50 px-3 py-2 text-start hover:bg-[#1b1e24]"
                    >
                      <span className="flex items-center gap-1.5 font-bold text-white">
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                        )}
                        {site.site_name}
                      </span>

                      <span className="flex items-center gap-3 font-mono tabular-nums text-[11px]">
                        <span className="text-emerald-400">{site.counts.up} UP</span>
                        {site.counts.warning > 0 && (
                          <span className="text-amber-400">{site.counts.warning} WARN</span>
                        )}
                        {site.counts.down_root_cause > 0 && (
                          <span className="text-rose-400">
                            {site.counts.down_root_cause} DOWN
                          </span>
                        )}
                        {site.counts.unreachable_via_parent > 0 && (
                          <span className="text-zinc-400">
                            {site.counts.unreachable_via_parent} SUP
                          </span>
                        )}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="divide-y divide-[#242832]/80 border-t border-[#242832]">
                        {site.devices.map((node) => (
                          <TreeNodeRow
                            key={node.device_id}
                            node={node}
                            depth={0}
                            selectedId={selectedDeviceId}
                            liveMap={liveMap}
                            onSelect={setSelectedDeviceId}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Docked Split-Pane Inspector on Desktop */}
          {selectedDeviceId !== null && (
            <div className="hidden lg:block lg:h-[calc(100vh-140px)] lg:sticky lg:top-0">
              <DeviceSensorDrawer
                variant="split"
                deviceId={selectedDeviceId}
                allDevices={allDevices}
                sites={sites}
                canManage={canManage}
                onClose={() => setSelectedDeviceId(null)}
                onSaved={() => void loadTree(search)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Mobile Slide-Over Drawer */}
      <div className="lg:hidden">
        <DeviceSensorDrawer
          variant="drawer"
          deviceId={selectedDeviceId}
          allDevices={allDevices}
          sites={sites}
          canManage={canManage}
          onClose={() => setSelectedDeviceId(null)}
          onSaved={() => void loadTree(search)}
        />
      </div>
    </AppShell>
  );
}

function TreeNodeRow({
  node,
  depth,
  selectedId,
  liveMap,
  onSelect,
}: {
  node: TopologyNode;
  depth: number;
  selectedId: number | null;
  liveMap: Record<number, LiveDeviceSnapshot>;
  onSelect: (deviceId: number) => void;
}) {
  const { t } = useI18n();
  const live = liveMap[node.device_id];
  const rtt = live?.rtt_ms ?? node.rtt_ms;

  const status: EffectiveStatus = live
    ? live.status === 'offline'
      ? node.effective_status === 'unreachable_via_parent'
        ? 'unreachable_via_parent'
        : 'down_root_cause'
      : (live.rtt_ms !== null && live.rtt_ms >= 80) || live.loss_pct >= 5
        ? 'warning'
        : 'up'
    : node.effective_status;

  const ledColor = {
    up: 'bg-emerald-400',
    warning: 'bg-amber-400',
    down_root_cause: 'bg-rose-500',
    unreachable_via_parent: 'bg-zinc-500',
    disabled: 'bg-zinc-700',
  }[status];

  const isSelected = selectedId === node.device_id;

  return (
    <>
      <div
        onClick={() => onSelect(node.device_id)}
        style={{ paddingInlineStart: `${12 + depth * 20}px` }}
        className={`flex h-9 cursor-pointer items-center justify-between gap-2 pe-3 transition ${
          isSelected
            ? 'border-s-2 border-brand-500 bg-brand-500/10'
            : 'hover:bg-[#1b1e24]/60'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {depth > 0 && <GitBranch className="h-3 w-3 shrink-0 text-zinc-600" />}
          <span className={`h-2 w-2 shrink-0 rounded-sm ${ledColor}`} />
          <span className="truncate font-mono font-semibold text-white">{node.name}</span>
          <span className="hidden truncate font-mono text-[11px] text-zinc-500 sm:inline">
            {node.hostname}
          </span>
          {node.critical_tier && (
            <span className="rounded border border-brand-500/40 bg-brand-500/15 px-1 font-mono text-[10px] text-brand-500">
              {t.fastLiveBadge}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 font-mono tabular-nums text-[11px]">
          <span className="hidden text-zinc-400 sm:inline">
            P:{node.sensors_summary.ports_up}/
            {node.sensors_summary.ports_up + node.sensors_summary.ports_down}
          </span>
          <span className="w-14 text-end text-sky-400">
            {rtt !== null ? `${rtt}ms` : '—'}
          </span>
          <span
            className={
              status === 'up'
                ? 'text-emerald-400'
                : status === 'warning'
                  ? 'text-amber-400'
                  : status === 'down_root_cause'
                    ? 'text-rose-400 font-bold'
                    : 'text-zinc-500'
            }
          >
            {status === 'up'
              ? 'UP'
              : status === 'warning'
                ? 'WARN'
                : status === 'down_root_cause'
                  ? 'DOWN'
                  : 'PARENT'}
          </span>
        </div>
      </div>

      {node.children?.map((child) => (
        <TreeNodeRow
          key={child.device_id}
          node={child}
          depth={depth + 1}
          selectedId={selectedId}
          liveMap={liveMap}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}
