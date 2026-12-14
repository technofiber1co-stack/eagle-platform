<?php

namespace App\Modules\VendorIntegrations\Drivers;

use App\Models\Device;
use App\Modules\VendorIntegrations\Services\AbstractVendorDriver;
use App\Modules\WispCore\Models\WispDeviceMeta;
use RuntimeException;

/**
 * Supports Ubiquiti airMAX AC/M, LTU, and airFiber via:
 * 1) UISP NMS API v2.1 (base_url + api_token + uisp_device_id)
 * 2) Direct radio HTTPS JSON API (/status.cgi + /sta.cgi)
 * 3) LibreNMS SNMP wireless_sensors fallback
 */
class UbiquitiDriver extends AbstractVendorDriver
{
    public function supports(string $vendorType): bool
    {
        return $vendorType === 'uisp';
    }

    public function collectTelemetry(Device $device, WispDeviceMeta $meta): array
    {
        $config = $meta->vendor_api_config ?? [];
        $fallback = $this->readSnmpWirelessFallback($device->device_id);

        if (! empty($config['uisp_url']) && ! empty($config['api_token']) && ! empty($config['uisp_device_id'])) {
            return $this->collectFromUisp($config, $fallback);
        }

        if (! empty($config['username'])) {
            return $this->collectFromLocalRadio($device, $config, $fallback);
        }

        return $this->normalizeResponse('uisp', 'snmp_fallback', $fallback);
    }

    public function executeAction(Device $device, WispDeviceMeta $meta, string $action, array $params = []): array
    {
        $config = $meta->vendor_api_config ?? [];

        if ($action === 'reboot' && ! empty($config['uisp_url']) && ! empty($config['api_token']) && ! empty($config['uisp_device_id'])) {
            $url = rtrim((string) $config['uisp_url'], '/') . "/nms/api/v2.1/devices/{$config['uisp_device_id']}/restart";
            $res = $this->httpClient($config)->withHeaders(['x-auth-token' => (string) $config['api_token']])->post($url);
            if (! $res->successful()) {
                throw new RuntimeException("UISP restart failed ({$res->status()})");
            }

            return ['executed' => true, 'action' => 'reboot', 'source' => 'uisp_api'];
        }

        return parent::executeAction($device, $meta, $action, $params);
    }

    private function collectFromUisp(array $config, array $fallback): array
    {
        $base = rtrim((string) $config['uisp_url'], '/');
        $id = (string) $config['uisp_device_id'];
        $headers = ['x-auth-token' => (string) $config['api_token']];

        $detailRes = $this->httpClient($config)->withHeaders($headers)->get("{$base}/nms/api/v2.1/devices/{$id}/detail");
        if (! $detailRes->successful()) {
            return $this->normalizeResponse('uisp', 'snmp_fallback', $fallback);
        }

        $d = $detailRes->json() ?? [];
        $airmax = $d['airmax'] ?? ($d['ltu'] ?? ($d['airfiber'] ?? []));

        $stationsRes = $this->httpClient($config)->withHeaders($headers)->get("{$base}/nms/api/v2.1/devices/airmaxes/{$id}/stations");
        $rawStations = $stationsRes->successful() ? ($stationsRes->json() ?? []) : [];

        $stations = array_map(fn (array $s) => [
            'mac' => $s['mac'] ?? null,
            'name' => $s['name'] ?? ($s['deviceIdentification']['name'] ?? 'CPE'),
            'ip' => $s['ipAddress'] ?? null,
            'signal_dbm' => $s['signal'] ?? null,
            'ccq_pct' => $s['ccq'] ?? null,
            'tx_rate_mbps' => $s['txRate'] ?? null,
            'rx_rate_mbps' => $s['rxRate'] ?? null,
            'uptime' => $s['uptime'] ?? null,
        ], is_array($rawStations) ? $rawStations : []);

        $radio = array_merge($fallback, array_filter([
            'signal_dbm' => $d['overview']['signal'] ?? ($airmax['signal'] ?? null),
            'noise_floor_dbm' => $airmax['noiseFloor'] ?? null,
            'cinr_db' => $airmax['cinr'] ?? null,
            'ccq_pct' => $airmax['ccq'] ?? null,
            'airtime_pct' => $airmax['airtime'] ?? null,
            'frequency_mhz' => $airmax['frequency'] ?? null,
            'channel_width_mhz' => $airmax['channelWidth'] ?? null,
            'tx_capacity_mbps' => isset($airmax['downlinkCapacity']) ? round($airmax['downlinkCapacity'] / 1_000_000, 2) : null,
            'rx_capacity_mbps' => isset($airmax['uplinkCapacity']) ? round($airmax['uplinkCapacity'] / 1_000_000, 2) : null,
            'distance_km' => isset($airmax['distance']) ? round($airmax['distance'] / 1000, 2) : null,
        ], fn ($v) => $v !== null));

        return $this->normalizeResponse(
            vendorType: 'uisp',
            source: 'uisp_api',
            radio: $radio,
            stations: $stations,
            system: [
                'model' => $d['identification']['modelName'] ?? null,
                'firmware' => $d['identification']['firmwareVersion'] ?? null,
                'uptime' => $d['overview']['uptime'] ?? null,
            ],
        );
    }

    private function collectFromLocalRadio(Device $device, array $config, array $fallback): array
    {
        $host = $this->resolveHost($device, $config);
        $port = (int) ($config['port'] ?? 443);
        $base = "https://{$host}:{$port}";

        $loginRes = $this->httpClient($config)->post("{$base}/api/auth", [
            'username' => (string) $config['username'],
            'password' => (string) ($config['password'] ?? ''),
        ]);

        if (! $loginRes->successful()) {
            return $this->normalizeResponse('uisp', 'snmp_fallback', $fallback);
        }

        $token = $loginRes->header('X-Auth-Token');
        $req = $token ? $this->httpClient($config)->withHeaders(['X-Auth-Token' => $token]) : $this->httpClient($config);
        $status = $req->get("{$base}/status.cgi")->json() ?? [];
        $wireless = $status['wireless'] ?? [];
        $staList = $wireless['sta'] ?? [];

        $stations = array_map(fn (array $s) => [
            'mac' => $s['mac'] ?? null,
            'name' => $s['remote']['hostname'] ?? ($s['name'] ?? 'Station'),
            'ip' => $s['lastip'] ?? null,
            'signal_dbm' => $s['signal'] ?? null,
            'ccq_pct' => $s['ccq'] ?? null,
            'tx_rate_mbps' => $s['tx'] ?? null,
            'rx_rate_mbps' => $s['rx'] ?? null,
            'uptime' => $s['uptime'] ?? null,
        ], is_array($staList) ? $staList : []);

        $radio = array_merge($fallback, array_filter([
            'signal_dbm' => $wireless['signal'] ?? null,
            'noise_floor_dbm' => $wireless['noisef'] ?? null,
            'ccq_pct' => $wireless['ccq'] ?? null,
            'frequency_mhz' => $wireless['frequency'] ?? null,
            'channel_width_mhz' => $wireless['chanbw'] ?? null,
            'tx_capacity_mbps' => isset($wireless['txrate']) ? (float) $wireless['txrate'] : null,
            'rx_capacity_mbps' => isset($wireless['rxrate']) ? (float) $wireless['rxrate'] : null,
        ], fn ($v) => $v !== null));

        return $this->normalizeResponse('uisp', 'airmax_json', $radio, $stations, null, [
            'firmware' => $status['host']['fwversion'] ?? null,
            'model' => $status['host']['devmodel'] ?? null,
        ]);
    }
}
