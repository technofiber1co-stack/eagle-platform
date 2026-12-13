<?php

namespace App\Modules\WispCore\Http\Controllers;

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

        if ($statusFilter === 'online') {
            $query->where('d.status', 1);
        } elseif ($statusFilter === 'offline') {
            $query->where('d.status', 0);
        }

        $rows = $query
            ->orderBy('site_label')
            ->orderBy('d.status') // offline first inside each site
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
                'm.last_reachable_at',
                DB::raw("COALESCE(s.name, l.location, 'General') as site_label"),
                'o.going_down as open_outage_since',
            ])
            ->unique('device_id');

        // Group strictly into Site -> Devices tree with only status & last_seen_before_offline
        $sites = [];
        foreach ($rows as $row) {
            $siteName = (string) $row->site_label;
            if (! isset($sites[$siteName])) {
                $sites[$siteName] = [
                    'site_name' => $siteName,
                    'online_count' => 0,
                    'offline_count' => 0,
                    'devices' => [],
                ];
            }

            $isOnline = (bool) $row->status;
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
                'device_id' => (int) $row->device_id,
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
