<?php

namespace App\Modules\VendorIntegrations\Drivers;

use App\Models\Device;
use App\Modules\VendorIntegrations\Services\AbstractVendorDriver;
use App\Modules\WispCore\Models\WispDeviceMeta;
use RuntimeException;

/**
 * Supports Cambium ePMP / PMP 450 / PTP 670-820 via cnMaestro API v2 + SNMP wireless MIBs.
 */
class CambiumDriver extends AbstractVendorDriver
{
    public function supports(string $vendorType): bool
    {
        return $vendorType === 'cambium';
    }

    public function collectTelemetry(Device $device, WispDeviceMeta $meta): array
    {
        $config = $meta->vendor_api_config ?? [];
        $fallback = $this->readSnmpWirelessFallback($device->device_id);

        if (empty($config['cnmaestro_url']) || empty($config['api_token']) || empty($config['device_mac'])) {
            return $this->normalizeResponse('cambium', 'snmp_fallback', $fallback);
        }

        $base = rtrim((string) $config['cnmaestro_url'], '/');
        $mac = (string) $config['device_mac'];
        $client = $this->httpClient($config)->withToken((string) $config['api_token']);

        $devRes = $client->get("{$base}/api/v2/devices/{$mac}");
        if (! $devRes->successful()) {
            return $this->normalizeResponse('cambium', 'snmp_fallback', $fallback);
        }

        $payload = $devRes->json('data.0') ?? ($devRes->json('data') ?? []);
        $smRes = $client->get("{$base}/api/v2/devices/{$mac}/sm");
        $rawSms = $smRes->successful() ? ($smRes->json('data') ?? []) : [];

        $stations = array_map(fn (array $s) => [
            'mac' => $s['mac'] ?? null,
            'name' => $s['name'] ?? ($s['mac'] ?? 'SM'),
            'ip' => $s['ip'] ?? null,
            'signal_dbm' => $s['rssi'] ?? null,
            'ccq_pct' => $s['dl_quality'] ?? null,
            'tx_rate_mbps' => $s['dl_rate'] ?? null,
            'rx_rate_mbps' => $s['ul_rate'] ?? null,
            'uptime' => $s['uptime'] ?? null,
        ], is_array($rawSms) ? $rawSms : []);

        $radio = array_merge($fallback, array_filter([
            'signal_dbm' => $payload['rssi'] ?? null,
            'cinr_db' => $payload['snr'] ?? null,
            'frequency_mhz' => $payload['frequency'] ?? null,
            'channel_width_mhz' => $payload['channel_width'] ?? null,
            'utilization_pct' => $payload['frame_utilization'] ?? null,
            'gps_sync' => $payload['gps_sync'] ?? null,
            'clients_count' => count($stations) ?: ($fallback['clients_count'] ?? null),
        ], fn ($v) => $v !== null));

        return $this->normalizeResponse('cambium', 'cnmaestro_api', $radio, $stations, null, [
            'model' => $payload['type'] ?? null,
            'firmware' => $payload['software_version'] ?? null,
        ]);
    }

    public function executeAction(Device $device, WispDeviceMeta $meta, string $action, array $params = []): array
    {
        $config = $meta->vendor_api_config ?? [];
        if ($action === 'reboot' && ! empty($config['cnmaestro_url']) && ! empty($config['api_token']) && ! empty($config['device_mac'])) {
            $base = rtrim((string) $config['cnmaestro_url'], '/');
            $res = $this->httpClient($config)
                ->withToken((string) $config['api_token'])
                ->post("{$base}/api/v2/devices/{$config['device_mac']}/reboot");

            if (! $res->successful()) {
                throw new RuntimeException("cnMaestro reboot failed ({$res->status()})");
            }

            return ['executed' => true, 'action' => 'reboot', 'source' => 'cnmaestro_api'];
        }

        return parent::executeAction($device, $meta, $action, $params);
    }
}
