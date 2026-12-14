<?php

namespace App\Modules\Diagnostics\Services;

use App\Modules\Support\Services\RadiusApiService;
use App\Modules\TopologyEngine\Services\DependencyResolverService;
use App\Modules\WispCore\Models\WispVendorSnapshot;
use Illuminate\Support\Facades\DB;

/**
 * Analytical Troubleshooting Engine:
 *  - One-Click Auto-Diagnose (Path Core -> Backhaul -> Switch -> Sector -> CPE + RADIUS sessions)
 *  - Cause Classification (Power vs RF Interference vs Congestion)
 *  - Flap Detection
 *  - Correlation Timeline
 *  - Capacity Planning & 24h Site Heatmap
 */
class AnalyticsService
{
    public function __construct(
        private readonly DependencyResolverService $resolver,
        private readonly RadiusApiService $radius,
    ) {
    }

    public function autoDiagnose(?int $deviceId, ?string $subscriberUsername = null): array
    {
        $allDevices = $this->resolver->resolveAll();
        $path = [];
        $targetDevice = null;

        if ($deviceId !== null && isset($allDevices[$deviceId])) {
            $targetDevice = $allDevices[$deviceId];
            $cursor = $deviceId;
            $visited = [];
            while ($cursor !== null && isset($allDevices[$cursor]) && ! isset($visited[$cursor])) {
                $visited[$cursor] = true;
                $node = $allDevices[$cursor];
                $path[] = [
                    'device_id' => $node['device_id'],
                    'name' => $node['name'],
                    'role' => $node['device_role'],
                    'site_name' => $node['site_name'],
                    'effective_status' => $node['effective_status'],
                    'rtt_ms' => $node['rtt_ms'],
                    'last_reachable_at' => $node['last_reachable_at'],
                ];
                $cursor = $node['parent_device_id'];
            }
            $path = array_reverse($path); // Core -> ... -> CPE
        }

        $vendorSnap = $deviceId !== null
            ? WispVendorSnapshot::query()->where('device_id', $deviceId)->first()
            : null;

        $radiusDiag = $subscriberUsername ? $this->radius->getSessionDiagnostics($subscriberUsername) : null;

        // Classify primary issue
        $verdictCode = 'healthy';
        $verdictSummary = 'المسار والشبكة تعمل بشكل طبيعي بدون مؤشرات خلل حالياً.';
        $findings = [];

        if ($targetDevice !== null) {
            if ($targetDevice['effective_status'] === 'unreachable_via_parent') {
                $verdictCode = 'upstream_outage';
                $verdictSummary = "العطل ليس في الجهاز نفسه، بل في الجهاز الأب ({$targetDevice['root_cause_device_name']}).";
                $findings[] = "Root-cause node #{$targetDevice['root_cause_device_id']} is down.";
            } elseif ($targetDevice['effective_status'] === 'down_root_cause') {
                $cause = $this->classifyDeviceOutageCause($targetDevice, $allDevices, $vendorSnap);
                $verdictCode = $cause;
                $verdictSummary = match ($cause) {
                    'power' => 'انقطاع كهرباء مرجّح في الموقع (عدة أجهزة في نفس البرج متوقفة معاً).',
                    'rf_interference' => 'خلل أو تداخل إشارة لاسلكية (RF) قبل السقوط.',
                    default => 'الجهاز متوقف بشكل مباشر — يرجى فحص التغذية أو الكابل.',
                };
            } elseif ($targetDevice['effective_status'] === 'warning') {
                $verdictCode = 'congestion_or_rf';
                $verdictSummary = 'الجهاز متصل ولكن يوجد ارتفاع في زمن الاستجابة أو فقدان حزم.';
            }
        }

        if ($vendorSnap && is_array($vendorSnap->radio_telemetry)) {
            $sig = $vendorSnap->radio_telemetry['signal_dbm'] ?? null;
            $ccq = $vendorSnap->radio_telemetry['ccq_pct'] ?? null;
            if ($sig !== null && (float) $sig <= -75) {
                $findings[] = "ضعف إشارة صحن/راديو ({$sig} dBm).";
                if ($verdictCode === 'healthy') {
                    $verdictCode = 'rf_weak';
                    $verdictSummary = "تم رصد ضعف في إشارة الصحن ({$sig} dBm) يتطلب إعادة توجيه.";
                }
            }
            if ($ccq !== null && (float) $ccq < 75) {
                $findings[] = "انخفاض جودة الإرسال CCQ ({$ccq}%).";
            }
        }

        if ($radiusDiag && ! empty($radiusDiag['sessions'])) {
            $sessionCount = count($radiusDiag['sessions']);
            $shortGaps = array_filter($radiusDiag['disconnect_gaps_sec'] ?? [], fn ($g) => $g <= 120);
            if ($sessionCount >= 5 && count($shortGaps) >= 2) {
                $findings[] = 'تذبذب متكرر في جلسات PPPoE (فصل ووصل متقارب خلال دقيقتين).';
                if ($verdictCode === 'healthy') {
                    $verdictCode = 'pppoe_flap';
                    $verdictSummary = 'يوجد تذبذب متكرر (Flapping) في جلسات PPPoE رغم بقاء المسار الأساسي متصلاً.';
                }
            }
        }

        return [
            'verdict_code' => $verdictCode,
            'verdict_summary' => $verdictSummary,
            'findings' => $findings,
            'path' => $path,
            'vendor_radio' => $vendorSnap?->radio_telemetry,
            'radius' => $radiusDiag,
            'checked_at' => now()->toIso8601String(),
        ];
    }

    public function flapReport(int $hours = 24): array
    {
        $sinceEpoch = time() - ($hours * 3600);
        $rows = DB::table('device_outages as o')
            ->join('devices as d', 'd.device_id', '=', 'o.device_id')
            ->where('o.going_down', '>=', $sinceEpoch)
            ->groupBy('o.device_id', 'd.hostname', 'd.display')
            ->havingRaw('COUNT(*) >= 2')
            ->orderByDesc('outage_count')
            ->limit(25)
            ->get([
                'o.device_id',
                'd.hostname',
                'd.display',
                DB::raw('COUNT(*) as outage_count'),
                DB::raw('MAX(o.going_down) as last_outage_epoch'),
            ]);

        return $rows->map(fn ($r) => [
            'device_id' => (int) $r->device_id,
            'name' => $r->display ?: $r->hostname,
            'outage_count' => (int) $r->outage_count,
            'last_outage_at' => date('c', (int) $r->last_outage_epoch),
        ])->all();
    }

    public function correlationTimeline(int $deviceId, int $hours = 24): array
    {
        $since = now()->subHours($hours);

        $series = DB::table('wisp_device_telemetry_history')
            ->where('device_id', $deviceId)
            ->where('recorded_at', '>=', $since)
            ->orderBy('recorded_at')
            ->limit(288)
            ->get(['is_up', 'rtt_ms', 'loss_pct', 'signal_dbm', 'snr_db', 'ccq_pct', 'rx_mbps', 'tx_mbps', 'recorded_at']);

        $auditEvents = DB::table('wisp_audit_logs')
            ->where('device_id', $deviceId)
            ->where('created_at', '>=', $since)
            ->orderByDesc('created_at')
            ->limit(30)
            ->get(['action', 'result', 'created_at']);

        return [
            'device_id' => $deviceId,
            'series' => $series,
            'audit_events' => $auditEvents,
        ];
    }

    public function capacityWarnings(): array
    {
        $ports = DB::table('ports as p')
            ->join('devices as d', 'd.device_id', '=', 'p.device_id')
            ->where('p.deleted', 0)
            ->where('p.disabled', 0)
            ->where('p.ifSpeed', '>', 0)
            ->whereRaw('((GREATEST(COALESCE(p.ifInOctets_rate, 0), COALESCE(p.ifOutOctets_rate, 0)) * 8) / p.ifSpeed) >= 0.70')
            ->orderByRaw('((GREATEST(COALESCE(p.ifInOctets_rate, 0), COALESCE(p.ifOutOctets_rate, 0)) * 8) / p.ifSpeed) DESC')
            ->limit(20)
            ->get([
                'd.device_id',
                'd.hostname',
                'd.display',
                'p.ifName',
                'p.ifSpeed',
                'p.ifInOctets_rate',
                'p.ifOutOctets_rate',
            ]);

        return $ports->map(function ($p): array {
            $peakBps = max((int) $p->ifInOctets_rate, (int) $p->ifOutOctets_rate) * 8;
            $utilPct = round(($peakBps / (int) $p->ifSpeed) * 100, 1);

            return [
                'device_id' => (int) $p->device_id,
                'device_name' => $p->display ?: $p->hostname,
                'interface' => (string) $p->ifName,
                'capacity_mbps' => round(((int) $p->ifSpeed) / 1_000_000, 1),
                'peak_mbps' => round($peakBps / 1_000_000, 2),
                'utilization_pct' => $utilPct,
            ];
        })->all();
    }

    public function heatmap24h(): array
    {
        $allDevices = $this->resolver->resolveAll();
        $sites = [];

        foreach ($allDevices as $dev) {
            $site = $dev['site_name'];
            $sites[$site] ??= ['site_name' => $site, 'up' => 0, 'warn' => 0, 'down' => 0];
            if ($dev['effective_status'] === 'up') {
                $sites[$site]['up']++;
            } elseif ($dev['effective_status'] === 'warning') {
                $sites[$site]['warn']++;
            } elseif ($dev['effective_status'] !== 'disabled') {
                $sites[$site]['down']++;
            }
        }

        // Build 24 hourly slices per site from outages
        $sinceEpoch = time() - (24 * 3600);
        $outages = DB::table('device_outages as o')
            ->leftJoin('wisp_device_meta as m', 'm.device_id', '=', 'o.device_id')
            ->leftJoin('wisp_sites as s', 's.id', '=', 'm.site_id')
            ->leftJoin('devices as d', 'd.device_id', '=', 'o.device_id')
            ->leftJoin('locations as l', 'l.id', '=', 'd.location_id')
            ->where('o.going_down', '>=', $sinceEpoch)
            ->get([
                'o.going_down',
                'o.up_again',
                DB::raw("COALESCE(s.name, l.location, 'Unassigned') as site_name"),
            ]);

        $hourlyMap = [];
        foreach ($sites as $siteName => $_) {
            $hourlyMap[$siteName] = array_fill(0, 24, 'ok');
        }

        $now = time();
        foreach ($outages as $o) {
            $siteName = (string) $o->site_name;
            if (! isset($hourlyMap[$siteName])) {
                continue;
            }
            $startHour = (int) floor(($now - (int) $o->going_down) / 3600);
            $endHour = $o->up_again ? (int) floor(($now - (int) $o->up_again) / 3600) : 0;
            for ($h = max(0, $endHour); $h <= min(23, $startHour); $h++) {
                $hourlyMap[$siteName][23 - $h] = 'down';
            }
        }

        $rows = [];
        foreach ($sites as $siteName => $counts) {
            if ($counts['down'] > 0) {
                $hourlyMap[$siteName][23] = 'down';
            } elseif ($counts['warn'] > 0 && $hourlyMap[$siteName][23] === 'ok') {
                $hourlyMap[$siteName][23] = 'warn';
            }
            $rows[] = [
                'site_name' => $siteName,
                'counts' => $counts,
                'hours' => $hourlyMap[$siteName],
            ];
        }

        return $rows;
    }

    private function classifyDeviceOutageCause(array $device, array $allDevices, ?WispVendorSnapshot $snap): string
    {
        // If 2+ devices in the same site are down simultaneously, suspect site power loss
        $sameSiteDown = 0;
        foreach ($allDevices as $other) {
            if ($other['site_name'] === $device['site_name'] && ! $other['raw_up'] && ! $other['disabled']) {
                $sameSiteDown++;
            }
        }
        if ($sameSiteDown >= 2) {
            return 'power';
        }

        if ($snap && is_array($snap->radio_telemetry)) {
            $sig = $snap->radio_telemetry['signal_dbm'] ?? null;
            if ($sig !== null && (float) $sig <= -75) {
                return 'rf_interference';
            }
        }

        return 'unknown';
    }
}
