<?php

namespace App\Modules\VendorIntegrations\Drivers;

use App\Models\Device;
use App\Modules\VendorIntegrations\Services\AbstractVendorDriver;
use App\Modules\WispCore\Models\WispDeviceMeta;
use RuntimeException;

/**
 * Supports Mimosa B5/B11/B24/A5/C5 radios via HTTPS JSON API + SNMP fallback.
 */
class MimosaDriver extends AbstractVendorDriver
{
    public function supports(string $vendorType): bool
    {
        return $vendorType === 'mimosa';
    }

    public function collectTelemetry(Device $device, WispDeviceMeta $meta): array
    {
        $config = $meta->vendor_api_config ?? [];
        $fallback = $this->readSnmpWirelessFallback($device->device_id);

        if (empty($config['password']) && empty($config['api_token'])) {
            return $this->normalizeResponse('mimosa', 'snmp_fallback', $fallback);
        }

        $host = $this->resolveHost($device, $config);
        $port = (int) ($config['port'] ?? 443);
        $base = "https://{$host}:{$port}";

        $client = $this->httpClient($config);
        if (! empty($config['api_token'])) {
            $client = $client->withToken((string) $config['api_token']);
        } elseif (! empty($config['username'])) {
            $client = $client->withBasicAuth((string) $config['username'], (string) $config['password']);
        }

        $statsRes = $client->get("{$base}/api/v1/stats");
        if (! $statsRes->successful()) {
            return $this->normalizeResponse('mimosa', 'snmp_fallback', $fallback);
        }

        $stats = $statsRes->json() ?? [];
        $staRes = $client->get("{$base}/api/v1/wireless/stations");
        $rawStations = $staRes->successful() ? ($staRes->json() ?? []) : [];

        $stations = array_map(fn (array $s) => [
            'mac' => $s['mac'] ?? null,
            'name' => $s['name'] ?? ($s['mac'] ?? 'Mimosa Station'),
            'ip' => $s['ip'] ?? null,
            'signal_dbm' => $s['rxSignal'] ?? ($s['signal'] ?? null),
            'ccq_pct' => null,
            'tx_rate_mbps' => $s['txPhyRate'] ?? null,
            'rx_rate_mbps' => $s['rxPhyRate'] ?? null,
            'uptime' => $s['uptime'] ?? null,
        ], is_array($rawStations) ? $rawStations : []);

        $radio = array_merge($fallback, array_filter([
            'signal_dbm' => $stats['rxSignal'] ?? null,
            'chain0_dbm' => $stats['rxChain0'] ?? null,
            'chain1_dbm' => $stats['rxChain1'] ?? null,
            'cinr_db' => $stats['snr'] ?? null,
            'noise_floor_dbm' => $stats['noiseFloor'] ?? null,
            'frequency_mhz' => $stats['centerFreq'] ?? null,
            'channel_width_mhz' => $stats['channelWidth'] ?? null,
            'tx_capacity_mbps' => $stats['txPhyRate'] ?? null,
            'rx_capacity_mbps' => $stats['rxPhyRate'] ?? null,
            'gps_sync' => $stats['gpsLocked'] ?? null,
        ], fn ($v) => $v !== null));

        return $this->normalizeResponse('mimosa', 'mimosa_api', $radio, $stations, null, [
            'firmware' => $stats['firmwareVersion'] ?? null,
            'model' => $stats['model'] ?? null,
        ]);
    }

    public function executeAction(Device $device, WispDeviceMeta $meta, string $action, array $params = []): array
    {
        $config = $meta->vendor_api_config ?? [];
        if ($action === 'reboot' && (! empty($config['api_token']) || ! empty($config['password']))) {
            $host = $this->resolveHost($device, $config);
            $port = (int) ($config['port'] ?? 443);
            $client = $this->httpClient($config);
            if (! empty($config['api_token'])) {
                $client = $client->withToken((string) $config['api_token']);
            } else {
                $client = $client->withBasicAuth((string) ($config['username'] ?? 'admin'), (string) $config['password']);
            }
            $res = $client->post("https://{$host}:{$port}/api/v1/system/reboot");
            if (! $res->successful()) {
                throw new RuntimeException("Mimosa reboot failed ({$res->status()})");
            }

            return ['executed' => true, 'action' => 'reboot', 'source' => 'mimosa_api'];
        }

        return parent::executeAction($device, $meta, $action, $params);
    }
}
