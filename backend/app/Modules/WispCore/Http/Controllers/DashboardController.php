<?php

namespace App\Modules\WispCore\Http\Controllers;

use App\Modules\TopologyEngine\Services\DependencyResolverService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class DashboardController extends Controller
{
    public function __construct(private readonly DependencyResolverService $resolver)
    {
    }

    public function summary(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || (! $user->can('wisp.dashboard.view') && ! $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']))) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $devices = array_values($this->resolver->resolveAll());

        $totalDevices = 0;
        $upDevices = 0;
        $warningDevices = 0;
        $downDevices = 0;
        $disabledDevices = 0;
        $criticalDown = 0;
        $activeOutages = [];

        foreach ($devices as $dev) {
            if ($dev['disabled']) {
                $disabledDevices++;
                continue;
            }

            $totalDevices++;
            $eff = $dev['effective_status'];

            if ($eff === 'up' || $eff === 'warning') {
                $upDevices++;
                if ($eff === 'warning') {
                    $warningDevices++;
                }
                continue;
            }

            $downDevices++;
            if ($dev['critical_tier']) {
                $criticalDown++;
            }

            $activeOutages[] = [
                'device_id' => $dev['device_id'],
                'name' => $dev['name'],
                'hostname' => $dev['hostname'],
                'os' => $dev['os'],
                'site_name' => $dev['site_name'],
                'device_role' => $dev['device_role'],
                'critical_tier' => $dev['critical_tier'],
                'status' => $eff === 'unreachable_via_parent' ? 'suppressed' : 'offline',
                'effective_status' => $eff,
                'root_cause_device_name' => $dev['root_cause_device_name'],
                'blast_radius_count' => $dev['blast_radius_count'],
                'last_seen_at' => $dev['last_reachable_at'],
            ];
        }

        // Prioritize root-cause outages, then critical tier
        usort($activeOutages, function (array $a, array $b): int {
            $aRoot = ($a['effective_status'] === 'down_root_cause') ? 0 : 1;
            $bRoot = ($b['effective_status'] === 'down_root_cause') ? 0 : 1;
            if ($aRoot !== $bRoot) {
                return $aRoot <=> $bRoot;
            }
            if ($a['critical_tier'] !== $b['critical_tier']) {
                return ($b['critical_tier'] ? 1 : 0) <=> ($a['critical_tier'] ? 1 : 0);
            }

            return ($b['blast_radius_count'] ?? 0) <=> ($a['blast_radius_count'] ?? 0);
        });

        return response()->json([
            'stats' => [
                'total_devices' => $totalDevices,
                'up_devices' => $upDevices,
                'warning_devices' => $warningDevices,
                'down_devices' => $downDevices,
                'disabled_devices' => $disabledDevices,
                'critical_down' => $criticalDown,
                'health_percent' => $totalDevices > 0 ? round(($upDevices / $totalDevices) * 100, 1) : 100.0,
            ],
            'active_outages' => array_slice($activeOutages, 0, 25),
            'generated_at' => now()->toIso8601String(),
        ]);
    }
}
