<?php

namespace App\Modules\VendorIntegrations\Drivers;

use App\Models\Device;
use App\Modules\VendorIntegrations\Clients\RouterOsSocketClient;
use App\Modules\VendorIntegrations\Services\AbstractVendorDriver;
use App\Modules\WispCore\Models\WispDeviceMeta;
use RuntimeException;

class MikrotikRouterOsDriver extends AbstractVendorDriver
{
    public function supports(string $vendorType): bool
    {
        return $vendorType === 'routeros';
    }

    public function collectTelemetry(Device $device, WispDeviceMeta $meta): array
    {
        $config = $meta->vendor_api_config ?? [];
        $fallbackRadio = $this->readSnmpWirelessFallback($device->device_id);

        if (empty($config['username'])) {
            return $this->normalizeResponse('routeros', 'snmp_fallback', $fallbackRadio);
        }

        $mode = $config['mode'] ?? 'rest'; // 'rest' (v7 HTTPS) or 'api' (8728/8729)
        if ($mode === 'rest') {
            return $this->collectViaRest($device, $config, $fallbackRadio);
        }

        return $this->collectViaSocketApi($device, $config, $fallbackRadio);
    }

    public function runDiagnostic(Device $device, WispDeviceMeta $meta, string $tool, array $params = []): array
    {
        $config = $meta->vendor_api_config ?? [];
        if (empty($config['username'])) {
            throw new RuntimeException('RouterOS API credentials are not configured for this device.');
        }

        $mode = $config['mode'] ?? 'rest';

        return match ($tool) {
            'ping' => $this->runPing($device, $config, $mode, (string) ($params['target'] ?? ''), (int) ($params['count'] ?? 4)),
            'traceroute' => $this->runTraceroute($device, $config, $mode, (string) ($params['target'] ?? '')),
            'pppoe_lookup' => $this->lookupPppoe($device, $config, $mode, (string) ($params['username'] ?? '')),
            default => parent::runDiagnostic($device, $meta, $tool, $params),
        };
    }

    public function executeAction(Device $device, WispDeviceMeta $meta, string $action, array $params = []): array
    {
        $config = $meta->vendor_api_config ?? [];
        if (empty($config['username'])) {
            throw new RuntimeException('RouterOS API credentials are not configured for this device.');
        }

        $mode = $config['mode'] ?? 'rest';
        $host = $this->resolveHost($device, $config);

        if ($action === 'reboot') {
            if ($mode === 'rest') {
                $this->restPost($host, $config, '/system/reboot', []);
            } else {
                $client = $this->connectSocket($host, $config);
                $client->command('/system/reboot');
                $client->disconnect();
            }

            return ['executed' => true, 'action' => 'reboot', 'message' => 'Reboot command sent to RouterOS.'];
        }

        if ($action === 'bounce_poe') {
            $iface = (string) ($params['interface'] ?? '');
            if ($iface === '') {
                throw new RuntimeException('Interface name is required for bounce_poe.');
            }
            if ($mode === 'rest') {
                $this->restPost($host, $config, '/interface/ethernet/poe/power-cycle', ['numbers' => $iface, 'duration' => '5s']);
            } else {
                $client = $this->connectSocket($host, $config);
                $client->command('/interface/ethernet/poe/power-cycle', ['numbers' => $iface, 'duration' => '5s']);
                $client->disconnect();
            }

            return ['executed' => true, 'action' => 'bounce_poe', 'interface' => $iface];
        }

        if ($action === 'toggle_interface') {
            $iface = (string) ($params['interface'] ?? '');
            $disabled = (bool) ($params['disabled'] ?? false);
            if ($iface === '') {
                throw new RuntimeException('Interface name is required.');
            }
            if ($mode === 'rest') {
                $this->restPatch($host, $config, "/interface/{$iface}", ['disabled' => $disabled ? 'true' : 'false']);
            } else {
                $client = $this->connectSocket($host, $config);
                $client->command($disabled ? '/interface/disable' : '/interface/enable', ['numbers' => $iface]);
                $client->disconnect();
            }

            return ['executed' => true, 'action' => 'toggle_interface', 'interface' => $iface, 'disabled' => $disabled];
        }

        return parent::executeAction($device, $meta, $action, $params);
    }

    private function collectViaRest(Device $device, array $config, array $fallbackRadio): array
    {
        $host = $this->resolveHost($device, $config);
        $resource = $this->restGet($host, $config, '/system/resource');
        $pppActive = $this->restGetSafe($host, $config, '/ppp/active');
        $wirelessRegs = $this->restGetSafe($host, $config, '/interface/wireless/registration-table');

        $stations = array_map(fn (array $s) => [
            'mac' => $s['mac-address'] ?? null,
            'name' => $s['radio-name'] ?? ($s['interface'] ?? 'station'),
            'ip' => $s['last-ip'] ?? null,
            'signal_dbm' => isset($s['signal-strength']) ? (float) strtok((string) $s['signal-strength'], '@') : null,
            'ccq_pct' => isset($s['tx-ccq']) ? (float) $s['tx-ccq'] : null,
            'tx_rate_mbps' => $s['tx-rate'] ?? null,
            'rx_rate_mbps' => $s['rx-rate'] ?? null,
            'uptime' => $s['uptime'] ?? null,
        ], is_array($wirelessRegs) ? $wirelessRegs : []);

        return $this->normalizeResponse(
            vendorType: 'routeros',
            source: 'routeros_rest',
            radio: $fallbackRadio,
            stations: $stations,
            pppoeActiveCount: is_array($pppActive) ? count($pppActive) : null,
            system: [
                'version' => $resource['version'] ?? null,
                'board_name' => $resource['board-name'] ?? null,
                'cpu_load' => isset($resource['cpu-load']) ? (int) $resource['cpu-load'] : null,
                'free_memory' => $resource['free-memory'] ?? null,
                'uptime' => $resource['uptime'] ?? null,
            ],
        );
    }

    private function collectViaSocketApi(Device $device, array $config, array $fallbackRadio): array
    {
        $host = $this->resolveHost($device, $config);
        $client = $this->connectSocket($host, $config);

        try {
            $resource = $client->command('/system/resource/print')[0] ?? [];
            $pppActive = $client->command('/ppp/active/print');
            $regs = $client->command('/interface/wireless/registration-table/print');
        } finally {
            $client->disconnect();
        }

        $stations = [];
        foreach ($regs as $k => $s) {
            if (! is_int($k) || ! is_array($s)) {
                continue;
            }
            $stations[] = [
                'mac' => $s['mac-address'] ?? null,
                'name' => $s['radio-name'] ?? ($s['interface'] ?? 'station'),
                'ip' => $s['last-ip'] ?? null,
                'signal_dbm' => isset($s['signal-strength']) ? (float) strtok((string) $s['signal-strength'], '@') : null,
                'ccq_pct' => isset($s['tx-ccq']) ? (float) $s['tx-ccq'] : null,
                'tx_rate_mbps' => $s['tx-rate'] ?? null,
                'rx_rate_mbps' => $s['rx-rate'] ?? null,
                'uptime' => $s['uptime'] ?? null,
            ];
        }

        $pppoeCount = count(array_filter($pppActive, fn ($v, $k) => is_int($k), ARRAY_FILTER_USE_BOTH));

        return $this->normalizeResponse(
            vendorType: 'routeros',
            source: 'routeros_api',
            radio: $fallbackRadio,
            stations: $stations,
            pppoeActiveCount: $pppoeCount,
            system: [
                'version' => $resource['version'] ?? null,
                'board_name' => $resource['board-name'] ?? null,
                'cpu_load' => isset($resource['cpu-load']) ? (int) $resource['cpu-load'] : null,
                'uptime' => $resource['uptime'] ?? null,
            ],
        );
    }

    private function runPing(Device $device, array $config, string $mode, string $target, int $count): array
    {
        if ($target === '') {
            throw new RuntimeException('Target IP or hostname is required.');
        }
        $count = max(1, min(10, $count));
        $host = $this->resolveHost($device, $config);

        if ($mode === 'rest') {
            $rows = $this->restPost($host, $config, '/ping', ['address' => $target, 'count' => (string) $count]);
        } else {
            $client = $this->connectSocket($host, $config);
            try {
                $rows = $client->command('/ping', ['address' => $target, 'count' => $count]);
            } finally {
                $client->disconnect();
            }
        }

        return ['tool' => 'ping', 'target' => $target, 'results' => $rows];
    }

    private function runTraceroute(Device $device, array $config, string $mode, string $target): array
    {
        if ($target === '') {
            throw new RuntimeException('Target IP or hostname is required.');
        }
        $host = $this->resolveHost($device, $config);

        if ($mode === 'rest') {
            $rows = $this->restPost($host, $config, '/tool/traceroute', ['address' => $target, 'count' => '2']);
        } else {
            $client = $this->connectSocket($host, $config);
            try {
                $rows = $client->command('/tool/traceroute', ['address' => $target, 'count' => 2]);
            } finally {
                $client->disconnect();
            }
        }

        return ['tool' => 'traceroute', 'target' => $target, 'hops' => $rows];
    }

    private function lookupPppoe(Device $device, array $config, string $mode, string $username): array
    {
        if ($username === '') {
            throw new RuntimeException('PPPoE username is required.');
        }
        $host = $this->resolveHost($device, $config);

        if ($mode === 'rest') {
            $rows = $this->restGet($host, $config, '/ppp/active?name=' . urlencode($username));
        } else {
            $client = $this->connectSocket($host, $config);
            try {
                $rows = $client->command('/ppp/active/print', ['?name' => $username]);
            } finally {
                $client->disconnect();
            }
        }

        return ['tool' => 'pppoe_lookup', 'username' => $username, 'sessions' => $rows];
    }

    private function baseRestUrl(string $host, array $config): string
    {
        $scheme = ($config['use_tls'] ?? true) ? 'https' : 'http';
        $port = (int) ($config['port'] ?? ($scheme === 'https' ? 443 : 80));

        return "{$scheme}://{$host}:{$port}/rest";
    }

    private function restGet(string $host, array $config, string $path): array
    {
        $res = $this->httpClient($config)
            ->withBasicAuth((string) $config['username'], (string) ($config['password'] ?? ''))
            ->get($this->baseRestUrl($host, $config) . $path);

        if (! $res->successful()) {
            throw new RuntimeException("RouterOS REST GET {$path} failed ({$res->status()})");
        }

        return $res->json() ?? [];
    }

    private function restGetSafe(string $host, array $config, string $path): array
    {
        try {
            return $this->restGet($host, $config, $path);
        } catch (\Throwable) {
            return [];
        }
    }

    private function restPost(string $host, array $config, string $path, array $body): array
    {
        $res = $this->httpClient($config, 15)
            ->withBasicAuth((string) $config['username'], (string) ($config['password'] ?? ''))
            ->post($this->baseRestUrl($host, $config) . $path, $body);

        if (! $res->successful()) {
            throw new RuntimeException("RouterOS REST POST {$path} failed ({$res->status()})");
        }

        return $res->json() ?? [];
    }

    private function restPatch(string $host, array $config, string $path, array $body): array
    {
        $res = $this->httpClient($config)
            ->withBasicAuth((string) $config['username'], (string) ($config['password'] ?? ''))
            ->patch($this->baseRestUrl($host, $config) . $path, $body);

        if (! $res->successful()) {
            throw new RuntimeException("RouterOS REST PATCH {$path} failed ({$res->status()})");
        }

        return $res->json() ?? [];
    }

    private function connectSocket(string $host, array $config): RouterOsSocketClient
    {
        $ssl = (bool) ($config['use_tls'] ?? false);
        $port = (int) ($config['port'] ?? ($ssl ? 8729 : 8728));
        $client = new RouterOsSocketClient();
        $client->connect($host, $port, (string) $config['username'], (string) ($config['password'] ?? ''), $ssl);

        return $client;
    }
}
