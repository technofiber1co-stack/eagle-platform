<?php

namespace App\Modules\WispCore\Http\Controllers;

use App\Models\Device;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

class DashboardController extends Controller
{
    public function summary(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || (! $user->can('wisp.dashboard.view') && ! $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']))) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $totalDevices = Device::query()->where('disabled', 0)->count();
        $upDevices = Device::query()->where('disabled', 0)->where('status', 1)->count();
        $downDevices = Device::query()->where('disabled', 0)->where('status', 0)->count();
        $disabledDevices = Device::query()->where('disabled', 1)->count();

        $criticalDown = DB::table('devices as d')
            ->join('wisp_device_meta as m', 'm.device_id', '=', 'd.device_id')
            ->where('d.disabled', 0)
            ->where('d.status', 0)
            ->where('m.critical_tier', 1)
            ->count();

        $activeOutages = DB::table('devices as d')
            ->leftJoin('locations as l', 'l.id', '=', 'd.location_id')
            ->leftJoin('wisp_device_meta as m', 'm.device_id', '=', 'd.device_id')
            ->leftJoin('device_outages as o', function ($join): void {
                $join->on('o.device_id', '=', 'd.device_id')
                    ->whereNull('o.up_again');
            })
            ->where('d.disabled', 0)
            ->where('d.status', 0)
            ->orderByDesc('m.critical_tier')
            ->orderByDesc('o.going_down')
            ->limit(25)
            ->get([
                'd.device_id',
                'd.hostname',
                'd.sysName',
                'd.display',
                'd.os',
                'd.last_ping',
                'd.last_polled',
                'l.location as site_name',
                'm.device_role',
                'm.critical_tier',
                'm.last_reachable_at',
                'o.going_down',
            ])
            ->map(function ($row): array {
                $lastSeen = $row->last_reachable_at
                    ?? ($row->going_down ? date('c', (int) $row->going_down) : null)
                    ?? $row->last_ping
                    ?? $row->last_polled;

                return [
                    'device_id' => (int) $row->device_id,
                    'name' => $row->display ?: ($row->sysName ?: $row->hostname),
                    'hostname' => $row->hostname,
                    'os' => $row->os,
                    'site_name' => $row->site_name ?: 'Unassigned',
                    'device_role' => $row->device_role ?: 'other',
                    'critical_tier' => (bool) $row->critical_tier,
                    'status' => 'offline',
                    'last_seen_at' => $lastSeen,
                ];
            });

        return response()->json([
            'stats' => [
                'total_devices' => $totalDevices,
                'up_devices' => $upDevices,
                'down_devices' => $downDevices,
                'disabled_devices' => $disabledDevices,
                'critical_down' => $criticalDown,
                'health_percent' => $totalDevices > 0 ? round(($upDevices / $totalDevices) * 100, 1) : 100.0,
            ],
            'active_outages' => $activeOutages,
            'generated_at' => now()->toIso8601String(),
        ]);
    }
}
