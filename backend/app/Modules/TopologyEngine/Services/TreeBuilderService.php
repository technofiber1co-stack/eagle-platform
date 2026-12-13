<?php

namespace App\Modules\TopologyEngine\Services;

use Illuminate\Support\Facades\DB;

/**
 * Builds the PRTG-style hierarchical Site -> Parent Device -> Child Devices tree
 * enriched with roll-up health counts and sensor summaries.
 */
class TreeBuilderService
{
    public function __construct(private readonly DependencyResolverService $resolver)
    {
    }

    public function buildTree(?string $search = null): array
    {
        $devices = $this->resolver->resolveAll();
        $sensorSummaries = $this->loadSensorSummaries();

        $searchLower = $search ? mb_strtolower(trim($search)) : '';

        // Attach sensor chips & children containers
        $nodes = [];
        foreach ($devices as $id => $dev) {
            $dev['sensors_summary'] = $sensorSummaries[$id] ?? [
                'ports_up' => 0,
                'ports_down' => 0,
                'wireless_count' => 0,
                'alerts_warn' => 0,
            ];
            $dev['children'] = [];
            $nodes[$id] = $dev;
        }

        // Build parent-child hierarchy within or across sites
        $rootsBySite = [];
        foreach ($nodes as $id => $node) {
            $parentId = $node['parent_device_id'];
            if ($parentId !== null && $parentId !== $id && isset($nodes[$parentId])) {
                $nodes[$parentId]['children'][] = $id;
            } else {
                $siteName = $node['site_name'];
                $rootsBySite[$siteName][] = $id;
            }
        }

        $sites = [];
        $globalTotals = $this->emptyCounters();

        ksort($rootsBySite);
        foreach ($rootsBySite as $siteName => $rootIds) {
            $siteCounters = $this->emptyCounters();
            $treeNodes = [];

            foreach ($rootIds as $rootId) {
                $built = $this->materializeNode($rootId, $nodes, $searchLower, $siteCounters);
                if ($built !== null) {
                    $treeNodes[] = $built;
                }
            }

            if ($treeNodes === []) {
                continue;
            }

            foreach ($globalTotals as $k => $v) {
                $globalTotals[$k] += $siteCounters[$k];
            }

            $sites[] = [
                'site_name' => $siteName,
                'counts' => $siteCounters,
                'devices' => $treeNodes,
            ];
        }

        // Root-cause outages sorted by blast radius
        $rootOutages = array_values(array_filter(
            $devices,
            fn (array $d) => $d['effective_status'] === 'down_root_cause'
        ));
        usort($rootOutages, fn (array $a, array $b) => $b['blast_radius_count'] <=> $a['blast_radius_count']);

        return [
            'totals' => $globalTotals,
            'root_outages' => $rootOutages,
            'sites' => $sites,
            'generated_at' => now()->toIso8601String(),
        ];
    }

    /**
     * @param  array<int, array<string, mixed>>  $nodes
     * @param  array<string, int>  $siteCounters
     */
    private function materializeNode(int $nodeId, array $nodes, string $searchLower, array &$siteCounters, array $visited = []): ?array
    {
        if (isset($visited[$nodeId]) || ! isset($nodes[$nodeId])) {
            return null;
        }
        $visited[$nodeId] = true;

        $node = $nodes[$nodeId];
        $children = [];
        foreach ($node['children'] as $childId) {
            $childBuilt = $this->materializeNode($childId, $nodes, $searchLower, $siteCounters, $visited);
            if ($childBuilt !== null) {
                $children[] = $childBuilt;
            }
        }

        $matchesSearch = $searchLower === ''
            || str_contains(mb_strtolower($node['name']), $searchLower)
            || str_contains(mb_strtolower($node['hostname']), $searchLower)
            || str_contains(mb_strtolower($node['site_name']), $searchLower);

        if (! $matchesSearch && $children === []) {
            return null;
        }

        $this->incrementCounter($siteCounters, $node['effective_status']);

        $node['children'] = $children;

        return $node;
    }

    /**
     * @return array<int, array<string, int>>
     */
    private function loadSensorSummaries(): array
    {
        $summary = [];

        $ports = DB::table('ports')
            ->where('deleted', 0)
            ->where('disabled', 0)
            ->groupBy('device_id')
            ->get([
                'device_id',
                DB::raw("SUM(CASE WHEN ifOperStatus = 'up' THEN 1 ELSE 0 END) as ports_up"),
                DB::raw("SUM(CASE WHEN ifAdminStatus = 'up' AND ifOperStatus != 'up' THEN 1 ELSE 0 END) as ports_down"),
            ]);

        foreach ($ports as $p) {
            $summary[(int) $p->device_id] = [
                'ports_up' => (int) $p->ports_up,
                'ports_down' => (int) $p->ports_down,
                'wireless_count' => 0,
                'alerts_warn' => 0,
            ];
        }

        $wireless = DB::table('wireless_sensors')
            ->where('sensor_deleted', 0)
            ->groupBy('device_id')
            ->get([
                'device_id',
                DB::raw('COUNT(*) as wireless_count'),
            ]);

        foreach ($wireless as $w) {
            $id = (int) $w->device_id;
            $summary[$id] ??= ['ports_up' => 0, 'ports_down' => 0, 'wireless_count' => 0, 'alerts_warn' => 0];
            $summary[$id]['wireless_count'] = (int) $w->wireless_count;
        }

        return $summary;
    }

    /**
     * @return array<string, int>
     */
    private function emptyCounters(): array
    {
        return [
            'total' => 0,
            'up' => 0,
            'warning' => 0,
            'down_root_cause' => 0,
            'unreachable_via_parent' => 0,
            'disabled' => 0,
        ];
    }

    /**
     * @param  array<string, int>  $counters
     */
    private function incrementCounter(array &$counters, string $status): void
    {
        $counters['total']++;
        if (isset($counters[$status])) {
            $counters[$status]++;
        }
    }
}
