<?php

namespace App\Modules\VendorIntegrations\Services;

use App\Models\Device;
use App\Modules\VendorIntegrations\Contracts\VendorDriverInterface;
use App\Modules\VendorIntegrations\Drivers\CambiumDriver;
use App\Modules\VendorIntegrations\Drivers\MikrotikRouterOsDriver;
use App\Modules\VendorIntegrations\Drivers\MimosaDriver;
use App\Modules\VendorIntegrations\Drivers\UbiquitiDriver;
use App\Modules\WispCore\Models\WispAuditLog;
use App\Modules\WispCore\Models\WispDeviceMeta;
use App\Modules\WispCore\Models\WispVendorSnapshot;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Redis;

class VendorManager
{
    public const CACHE_PREFIX = 'wisp:vendor:device:';

    /** @var array<int, VendorDriverInterface> */
    private array $drivers;

    public function __construct(
        MikrotikRouterOsDriver $mikrotik,
        UbiquitiDriver $ubiquiti,
        MimosaDriver $mimosa,
        CambiumDriver $cambium,
    ) {
        $this->drivers = [$mikrotik, $ubiquiti, $mimosa, $cambium];
    }

    public function getTelemetry(Device $device, bool $forceRefresh = false): array
    {
        $cacheKey = self::CACHE_PREFIX . $device->device_id;

        if (! $forceRefresh) {
            try {
                $cached = Redis::get($cacheKey);
                if (is_string($cached) && $cached !== '') {
                    $decoded = json_decode($cached, true);
                    if (is_array($decoded)) {
                        return $decoded;
                    }
                }
            } catch (\Throwable) {
                // Fallback to DB snapshot or live collect.
            }
        }

        $meta = $this->resolveMeta($device);
        $vendorType = $this->inferVendorType($device, $meta);
        $driver = $this->findDriver($vendorType);

        $telemetry = $driver
            ? $driver->collectTelemetry($device, $meta)
            : [
                'vendor_type' => $vendorType,
                'source' => 'none',
                'radio' => [],
                'stations' => [],
                'pppoe_active_count' => null,
                'system' => [],
            ];

        $telemetry['collected_at'] = now()->toIso8601String();

        WispVendorSnapshot::query()->updateOrCreate(
            ['device_id' => $device->device_id],
            [
                'vendor_type' => $telemetry['vendor_type'],
                'source' => $telemetry['source'],
                'radio_telemetry' => $telemetry['radio'],
                'stations' => $telemetry['stations'],
                'pppoe_active_count' => $telemetry['pppoe_active_count'],
                'collected_at' => now(),
            ]
        );

        try {
            Redis::setex($cacheKey, 300, json_encode($telemetry, JSON_THROW_ON_ERROR));
        } catch (\Throwable) {
            // Redis optional
        }

        return $telemetry;
    }

    public function runDiagnostic(Device $device, string $tool, array $params, ?int $userId, ?Request $request = null): array
    {
        $meta = $this->resolveMeta($device);
        $vendorType = $this->inferVendorType($device, $meta);
        $driver = $this->findDriver($vendorType);

        if (! $driver) {
            if ($tool === 'ping') {
                $target = trim((string) ($params['target'] ?? '')) ?: ($device->pollerTarget());
                $res = app(\LibreNMS\Data\Source\Icmp\Fping::class)->ping($target, $device->ipFamily());

                return [
                    'supported' => true,
                    'source' => 'noc_probe',
                    'tool' => 'ping',
                    'target' => $target,
                    'reachable' => $res->isAlive(),
                    'avg_latency_ms' => $res->avg_latency ?: null,
                    'loss_pct' => (float) $res->loss,
                ];
            }

            return [
                'supported' => false,
                'tool' => $tool,
                'message' => 'No vendor integration driver configured for this device.',
            ];
        }

        try {
            $result = $driver->runDiagnostic($device, $meta, $tool, $params);
            WispAuditLog::record($userId, $device->device_id, "vendor.diagnose.{$tool}", $params, 'success', $request);

            return $result;
        } catch (\Throwable $e) {
            WispAuditLog::record($userId, $device->device_id, "vendor.diagnose.{$tool}", ['error' => $e->getMessage()], 'failed', $request);
            throw $e;
        }
    }

    public function executeAction(Device $device, string $action, array $params, ?int $userId, ?Request $request = null): array
    {
        $meta = $this->resolveMeta($device);
        $vendorType = $this->inferVendorType($device, $meta);
        $driver = $this->findDriver($vendorType);

        if (! $driver) {
            return [
                'supported' => false,
                'action' => $action,
                'message' => 'No vendor integration driver configured for this device.',
            ];
        }

        try {
            $result = $driver->executeAction($device, $meta, $action, $params);
            WispAuditLog::record($userId, $device->device_id, "vendor.action.{$action}", $params, 'success', $request);

            return $result;
        } catch (\Throwable $e) {
            WispAuditLog::record($userId, $device->device_id, "vendor.action.{$action}", ['error' => $e->getMessage()], 'failed', $request);
            throw $e;
        }
    }

    private function resolveMeta(Device $device): WispDeviceMeta
    {
        return WispDeviceMeta::query()->firstOrNew(
            ['device_id' => $device->device_id],
            ['vendor_api_type' => 'none']
        );
    }

    private function inferVendorType(Device $device, WispDeviceMeta $meta): string
    {
        if ($meta->vendor_api_type && $meta->vendor_api_type !== 'none') {
            return $meta->vendor_api_type;
        }

        $os = strtolower((string) $device->os);

        return match (true) {
            str_contains($os, 'routeros') => 'routeros',
            str_contains($os, 'airos') || str_contains($os, 'edgeos') || str_contains($os, 'unifi') || str_contains($os, 'airfiber') => 'uisp',
            str_contains($os, 'mimosa') => 'mimosa',
            str_contains($os, 'cambium') || str_contains($os, 'epmp') || str_contains($os, 'canopy') => 'cambium',
            default => 'none',
        };
    }

    private function findDriver(string $vendorType): ?VendorDriverInterface
    {
        foreach ($this->drivers as $driver) {
            if ($driver->supports($vendorType)) {
                return $driver;
            }
        }

        return null;
    }
}
