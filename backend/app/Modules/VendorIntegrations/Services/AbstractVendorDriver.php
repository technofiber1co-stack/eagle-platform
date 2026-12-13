<?php

namespace App\Modules\VendorIntegrations\Services;

use App\Models\Device;
use App\Modules\VendorIntegrations\Contracts\VendorDriverInterface;
use App\Modules\WispCore\Models\WispDeviceMeta;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

abstract class AbstractVendorDriver implements VendorDriverInterface
{
    protected function resolveHost(Device $device, array $config = []): string
    {
        if (! empty($config['host'])) {
            return (string) $config['host'];
        }
        if (is_string($device->ip) && strlen($device->ip) > 0) {
            $unpacked = @inet_ntop($device->ip);
            if ($unpacked !== false) {
                return $unpacked;
            }
        }

        return (string) $device->hostname;
    }

    protected function httpClient(array $config = [], int $timeout = 8): PendingRequest
    {
        $verifyTls = (bool) ($config['verify_tls'] ?? false);

        return Http::timeout($timeout)
            ->connectTimeout(4)
            ->withOptions(['verify' => $verifyTls])
            ->acceptJson();
    }

    /**
     * Read LibreNMS wireless_sensors table as baseline fallback when API creds are absent or unreachable.
     *
     * @return array<string, mixed>
     */
    protected function readSnmpWirelessFallback(int $deviceId): array
    {
        $rows = DB::table('wireless_sensors')
            ->where('device_id', $deviceId)
            ->where('sensor_deleted', 0)
            ->get(['sensor_class', 'sensor_descr', 'sensor_current']);

        $radio = [];
        foreach ($rows as $r) {
            $key = (string) $r->sensor_class;
            if (! isset($radio[$key]) && $r->sensor_current !== null) {
                $radio[$key] = (float) $r->sensor_current;
            }
        }

        return [
            'signal_dbm' => $radio['rssi'] ?? $radio['power'] ?? null,
            'noise_floor_dbm' => $radio['noise-floor'] ?? null,
            'cinr_db' => $radio['snr'] ?? $radio['sinr'] ?? null,
            'ccq_pct' => $radio['ccq'] ?? null,
            'frequency_mhz' => $radio['frequency'] ?? null,
            'tx_capacity_mbps' => isset($radio['rate']) ? round($radio['rate'] / 1_000_000, 2) : null,
            'clients_count' => isset($radio['clients']) ? (int) $radio['clients'] : null,
            'distance_km' => $radio['distance'] ?? null,
            'utilization_pct' => $radio['utilization'] ?? null,
        ];
    }

    protected function normalizeResponse(
        string $vendorType,
        string $source,
        array $radio = [],
        array $stations = [],
        ?int $pppoeActiveCount = null,
        array $system = [],
    ): array {
        return [
            'vendor_type' => $vendorType,
            'source' => $source,
            'radio' => $radio,
            'stations' => $stations,
            'pppoe_active_count' => $pppoeActiveCount,
            'system' => $system,
        ];
    }

    public function runDiagnostic(Device $device, WispDeviceMeta $meta, string $tool, array $params = []): array
    {
        return [
            'supported' => false,
            'tool' => $tool,
            'message' => "Diagnostic '{$tool}' is not supported by driver {$meta->vendor_api_type}.",
        ];
    }

    public function executeAction(Device $device, WispDeviceMeta $meta, string $action, array $params = []): array
    {
        return [
            'supported' => false,
            'action' => $action,
            'message' => "Action '{$action}' is not supported by driver {$meta->vendor_api_type}.",
        ];
    }
}
