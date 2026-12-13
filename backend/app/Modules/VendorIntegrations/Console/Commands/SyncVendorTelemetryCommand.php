<?php

namespace App\Modules\VendorIntegrations\Console\Commands;

use App\Models\Device;
use App\Modules\VendorIntegrations\Services\VendorManager;
use Illuminate\Console\Command;

class SyncVendorTelemetryCommand extends Command
{
    protected $signature = 'wisp:poll-vendors {--device_id= : Poll a single device ID}';

    protected $description = 'Collect deep WISP radio/PPPoE telemetry from configured MikroTik, Ubiquiti, Mimosa, and Cambium devices';

    public function handle(VendorManager $manager): int
    {
        $query = Device::query()->where('disabled', 0);
        if ($this->option('device_id')) {
            $query->where('device_id', (int) $this->option('device_id'));
        }

        $devices = $query->get();
        $ok = 0;

        foreach ($devices as $device) {
            try {
                $manager->getTelemetry($device, forceRefresh: true);
                $ok++;
            } catch (\Throwable $e) {
                $this->warn("Device {$device->device_id} ({$device->hostname}): {$e->getMessage()}");
            }
        }

        $this->info("Collected vendor telemetry for {$ok}/{$devices->count()} device(s).");

        return self::SUCCESS;
    }
}
