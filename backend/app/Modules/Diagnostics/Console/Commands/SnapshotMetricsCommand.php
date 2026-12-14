<?php

namespace App\Modules\Diagnostics\Console\Commands;

use App\Modules\TopologyEngine\Services\DependencyResolverService;
use App\Modules\WispCore\Models\WispVendorSnapshot;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class SnapshotMetricsCommand extends Command
{
    protected $signature = 'wisp:snapshot-metrics';

    protected $description = 'Persist current RTT, loss, and RF telemetry snapshots for Correlation Timeline';

    public function handle(DependencyResolverService $resolver): int
    {
        $devices = $resolver->resolveAll();
        $snapshots = WispVendorSnapshot::query()->get()->keyBy('device_id');

        $rows = [];
        $now = now();

        foreach ($devices as $dev) {
            if ($dev['disabled']) {
                continue;
            }
            $snap = $snapshots->get($dev['device_id']);
            $radio = is_array($snap?->radio_telemetry) ? $snap->radio_telemetry : [];

            $rows[] = [
                'device_id' => $dev['device_id'],
                'is_up' => $dev['raw_up'] ? 1 : 0,
                'rtt_ms' => $dev['rtt_ms'],
                'loss_pct' => $dev['loss_pct'],
                'signal_dbm' => isset($radio['signal_dbm']) ? (float) $radio['signal_dbm'] : null,
                'snr_db' => isset($radio['cinr_db']) ? (float) $radio['cinr_db'] : null,
                'ccq_pct' => isset($radio['ccq_pct']) ? (float) $radio['ccq_pct'] : null,
                'rx_mbps' => null,
                'tx_mbps' => null,
                'utilization_pct' => isset($radio['utilization_pct']) ? (float) $radio['utilization_pct'] : null,
                'recorded_at' => $now,
            ];
        }

        foreach (array_chunk($rows, 200) as $chunk) {
            DB::table('wisp_device_telemetry_history')->insert($chunk);
        }

        // Keep 30 days retention
        DB::table('wisp_device_telemetry_history')
            ->where('recorded_at', '<', now()->subDays(30))
            ->delete();

        $this->info('Persisted ' . count($rows) . ' telemetry history snapshot(s).');

        return self::SUCCESS;
    }
}
