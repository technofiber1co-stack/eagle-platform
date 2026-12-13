<?php

namespace App\Modules\WispCore\Http\Controllers;

use App\Modules\TopologyEngine\Services\LiveStateService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

/**
 * Dedicated minimal endpoint for non-technical Field Technicians.
 * Exposes ONLY: Device Tree + Online/Offline Status + Last Seen before offline.
 */
class TechTreeController extends Controller
{
    public function __construct(private readonly LiveStateService $liveState)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $statusFilter = $request->query('status'); // 'online' | 'offline' | null

        $query = DB::table('devices as d')
            ->leftJoin('locations as l', 'l.id', '=', 'd.location_id')
            ->leftJoin('wisp_device_meta as m', 'm.device_id', '=', 'd.device_id')
            ->leftJoin('wisp_sites as s', 's.id', '=', 'm.site_id')
            ->leftJoin('device_outages as o', function ($join): void {
                $join->on('o.device_id', '=', 'd.device_id')
                    ->whereNull('o.up_again');
            })
            ->where('d.disabled', 0);

        if ($search !== '') {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like): void {
                $q->where('d.hostname', 'like', $like)
                    ->orWhere('d.sysName', 'like', $like)
                    ->orWhere('d.display', 'like', $like)
                    ->orWhere('l.location', 'like', $like)
                    ->orWhere('s.name', 'like', $like);
            });
        }

        $rows = $query
            ->orderBy('site_label')
            ->orderBy('d.status')
            ->orderBy('d.hostname')
            ->get([
                'd.device_id',
                'd.hostname',
                'd.sysName',
                'd.display',
                'd.status',
                'd.last_ping',
                'd.last_polled',
                'm.parent_device_id',
                'm.critical_tier',
                'm.last_reachable_at',
                DB::raw("COALESCE(s.name, l.location, 'General') as site_label"),
                'o.going_down as open_outage_since',
            ])
            ->unique('device_id');

        $criticalIds = $rows
            ->filter(fn ($r) => (bool) $r->critical_tier)
            ->pluck('device_id')
            ->map(fn ($id) => (int) $id)
            ->values()
            ->all();

        $liveMap = $this->liveState->getLiveSnapshots($criticalIds);

        $sites = [];
        foreach ($rows as $row) {
            $deviceId = (int) $row->device_id;
            $isOnline = (bool) $row->status;

            // Overlay fresh 5s Fast Poller state if available (< 30s)
            if (isset($liveMap[$deviceId])) {
                $checkedAt = isset($liveMap[$deviceId]['checked_at'])
                    ? strtotime((string) $liveMap[$deviceId]['checked_at'])
                    : false;
                if ($checkedAt !== false && (time() - $checkedAt) <= 30) {
                    $isOnline = ($liveMap[$deviceId]['status'] ?? 'offline') === 'online';
                }
            }

            if ($statusFilter === 'online' && ! $isOnline) {
                continue;
            }
            if ($statusFilter === 'offline' && $isOnline) {
                continue;
            }

            $siteName = (string) $row->site_label;
            if (! isset($sites[$siteName])) {
                $sites[$siteName] = [
                    'site_name' => $siteName,
                    'online_count' => 0,
                    'offline_count' => 0,
                    'devices' => [],
                ];
            }

            if ($isOnline) {
                $sites[$siteName]['online_count']++;
            } else {
                $sites[$siteName]['offline_count']++;
            }

            $lastSeenBeforeOffline = null;
            if (! $isOnline) {
                $lastSeenBeforeOffline = $row->last_reachable_at
                    ?? ($row->open_outage_since ? date('c', (int) $row->open_outage_since) : null)
                    ?? $row->last_ping
                    ?? $row->last_polled;
            }

            $sites[$siteName]['devices'][] = [
                'device_id' => $deviceId,
                'parent_device_id' => $row->parent_device_id ? (int) $row->parent_device_id : null,
                'name' => $row->display ?: ($row->sysName ?: $row->hostname),
                'status' => $isOnline ? 'online' : 'offline',
                'last_seen_before_offline' => $lastSeenBeforeOffline,
            ];
        }

        return response()->json([
            'sites' => array_values($sites),
            'generated_at' => now()->toIso8601String(),
        ]);
    }
}
