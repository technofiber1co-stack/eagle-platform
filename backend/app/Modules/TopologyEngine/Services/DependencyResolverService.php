<?php

namespace App\Modules\TopologyEngine\Services;

use Illuminate\Support\Facades\DB;

/**
 * Resolves hierarchical parent-child dependencies and Root-Cause Suppression (PRTG-style).
 * Distinguishes true root outages from downstream devices unreachable via a failed upstream parent.
 */
class DependencyResolverService
{
    public const LATENCY_WARN_MS = 80.0;

    public const LOSS_WARN_PCT = 5.0;

    public function __construct(private readonly LiveStateService $liveState)
    {
    }

    /**
     * Load all monitored devices and resolve effective status, root cause, and blast radius.
     *
     * @return array<int, array<string, mixed>> Keyed by device_id
     */
    public function resolveAll(): array
    {
        $rows = DB::table('devices as d')
            ->leftJoin('locations as l', 'l.id', '=', 'd.location_id')
            ->leftJoin('wisp_device_meta as m', 'm.device_id', '=', 'd.device_id')
            ->leftJoin('wisp_sites as s', 's.id', '=', 'm.site_id')
            ->leftJoin('device_outages as o', function ($join): void {
                $join->on('o.device_id', '=', 'd.device_id')
                    ->whereNull('o.up_again');
            })
            ->get([
                'd.device_id',
                'd.hostname',
                'd.sysName',
                'd.display',
                'd.os',
                'd.hardware',
                'd.status',
                'd.disabled',
                'd.ignore_status',
                'd.uptime',
                'd.last_ping',
                'd.last_ping_timetaken',
                'd.last_polled',
                'd.location_id',
                'l.location as location_name',
                'm.site_id',
                'm.parent_device_id',
                'm.device_role',
                'm.critical_tier',
                'm.vendor_api_type',
                'm.last_reachable_at',
                's.name as wisp_site_name',
                's.site_type',
                'o.going_down as open_outage_since',
            ])
            ->unique('device_id');

        $devices = [];
        $criticalIds = [];

        foreach ($rows as $row) {
            $id = (int) $row->device_id;
            $isCritical = (bool) $row->critical_tier;
            if ($isCritical && ! (bool) $row->disabled) {
                $criticalIds[] = $id;
            }

            $devices[$id] = [
                'device_id' => $id,
                'name' => $row->display ?: ($row->sysName ?: $row->hostname),
                'hostname' => (string) $row->hostname,
                'os' => $row->os,
                'hardware' => $row->hardware,
                'site_id' => $row->site_id ? (int) $row->site_id : null,
                'site_name' => (string) ($row->wisp_site_name ?: ($row->location_name ?: 'Unassigned')),
                'site_type' => $row->site_type ?: 'tower',
                'parent_device_id' => $row->parent_device_id ? (int) $row->parent_device_id : null,
                'device_role' => $row->device_role ?: 'other',
                'critical_tier' => $isCritical,
                'vendor_api_type' => $row->vendor_api_type ?: 'none',
                'disabled' => (bool) $row->disabled,
                'raw_up' => (bool) $row->status,
                'uptime_seconds' => $row->uptime ? (int) $row->uptime : null,
                'rtt_ms' => $row->last_ping_timetaken !== null ? round((float) $row->last_ping_timetaken, 2) : null,
                'loss_pct' => null,
                'live_source' => 'standard_60s',
                'last_reachable_at' => $this->resolveLastReachable($row),
            ];
        }

        // Overlay 5-10s Fast Live Poller data from Redis when fresh (< 30 seconds old)
        $liveMap = $this->liveState->getLiveSnapshots($criticalIds);
        foreach ($liveMap as $id => $live) {
            if (! isset($devices[$id]) || $devices[$id]['disabled']) {
                continue;
            }
            $checkedAt = isset($live['checked_at']) ? strtotime((string) $live['checked_at']) : false;
            if ($checkedAt === false || (time() - $checkedAt) > 30) {
                continue;
            }

            $devices[$id]['raw_up'] = ($live['status'] ?? 'offline') === 'online';
            $devices[$id]['rtt_ms'] = isset($live['rtt_ms']) ? round((float) $live['rtt_ms'], 2) : $devices[$id]['rtt_ms'];
            $devices[$id]['loss_pct'] = isset($live['loss_pct']) ? round((float) $live['loss_pct'], 1) : 0.0;
            $devices[$id]['live_source'] = 'fast_5s';
            if ($devices[$id]['raw_up'] && isset($live['checked_at'])) {
                $devices[$id]['last_reachable_at'] = (string) $live['checked_at'];
            }
        }

        // Resolve effective status and root cause with cycle protection
        foreach ($devices as $id => &$dev) {
            $dev['effective_status'] = 'up';
            $dev['root_cause_device_id'] = null;
            $dev['root_cause_device_name'] = null;
            $dev['blast_radius_count'] = 0;

            if ($dev['disabled']) {
                $dev['effective_status'] = 'disabled';
                continue;
            }

            if (! $dev['raw_up']) {
                $highestDownAncestor = $this->findHighestDownAncestor($id, $devices);
                if ($highestDownAncestor !== null) {
                    $dev['effective_status'] = 'unreachable_via_parent';
                    $dev['root_cause_device_id'] = $highestDownAncestor['device_id'];
                    $dev['root_cause_device_name'] = $highestDownAncestor['name'];
                } else {
                    $dev['effective_status'] = 'down_root_cause';
                }
                continue;
            }

            if (
                ($dev['rtt_ms'] !== null && $dev['rtt_ms'] >= self::LATENCY_WARN_MS)
                || ($dev['loss_pct'] !== null && $dev['loss_pct'] >= self::LOSS_WARN_PCT)
            ) {
                $dev['effective_status'] = 'warning';
            }
        }
        unset($dev);

        // Compute Blast Radius: how many downstream devices are unreachable due to each root-cause outage
        foreach ($devices as $dev) {
            if ($dev['effective_status'] === 'unreachable_via_parent' && $dev['root_cause_device_id'] !== null) {
                $rootId = $dev['root_cause_device_id'];
                if (isset($devices[$rootId])) {
                    $devices[$rootId]['blast_radius_count']++;
                }
            }
        }

        return $devices;
    }

    /**
     * Check whether assigning $newParentId to $deviceId would introduce a dependency cycle.
     */
    public function wouldCreateCycle(int $deviceId, ?int $newParentId): bool
    {
        if ($newParentId === null) {
            return false;
        }
        if ($deviceId === $newParentId) {
            return true;
        }

        $parents = DB::table('wisp_device_meta')
            ->whereNotNull('parent_device_id')
            ->pluck('parent_device_id', 'device_id')
            ->map(fn ($v) => (int) $v)
            ->all();

        $cursor = $newParentId;
        $visited = [$deviceId => true];
        while ($cursor !== null) {
            if (isset($visited[$cursor])) {
                return true;
            }
            $visited[$cursor] = true;
            $cursor = $parents[$cursor] ?? null;
        }

        return false;
    }

    /**
     * @param  array<int, array<string, mixed>>  $devices
     * @return array<string, mixed>|null
     */
    private function findHighestDownAncestor(int $deviceId, array $devices): ?array
    {
        $visited = [$deviceId => true];
        $cursorId = $devices[$deviceId]['parent_device_id'] ?? null;
        $highestDown = null;

        while ($cursorId !== null && isset($devices[$cursorId]) && ! isset($visited[$cursorId])) {
            $visited[$cursorId] = true;
            $ancestor = $devices[$cursorId];
            if (! $ancestor['disabled'] && ! $ancestor['raw_up']) {
                $highestDown = $ancestor;
            }
            $cursorId = $ancestor['parent_device_id'] ?? null;
        }

        return $highestDown;
    }

    private function resolveLastReachable(object $row): ?string
    {
        if ($row->last_reachable_at) {
            return (string) $row->last_reachable_at;
        }
        if ($row->open_outage_since) {
            return date('c', (int) $row->open_outage_since);
        }

        return $row->last_ping ? (string) $row->last_ping : ($row->last_polled ? (string) $row->last_polled : null);
    }
}
