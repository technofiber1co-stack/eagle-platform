<?php

namespace App\Modules\VendorIntegrations\Contracts;

use App\Models\Device;
use App\Modules\WispCore\Models\WispDeviceMeta;

interface VendorDriverInterface
{
    public function supports(string $vendorType): bool;

    /**
     * Collect normalized radio/router/station telemetry from the device or vendor controller.
     *
     * @return array{
     *   vendor_type: string,
     *   source: string,
     *   radio: array<string, mixed>,
     *   stations: array<int, array<string, mixed>>,
     *   pppoe_active_count: int|null,
     *   system: array<string, mixed>
     * }
     */
    public function collectTelemetry(Device $device, WispDeviceMeta $meta): array;

    /**
     * Run a live diagnostic command directly from the device (ping, traceroute, pppoe_lookup).
     *
     * @param  array<string, mixed>  $params
     * @return array<string, mixed>
     */
    public function runDiagnostic(Device $device, WispDeviceMeta $meta, string $tool, array $params = []): array;

    /**
     * Execute a guarded remediation action (reboot, bounce_poe, toggle_interface).
     *
     * @param  array<string, mixed>  $params
     * @return array<string, mixed>
     */
    public function executeAction(Device $device, WispDeviceMeta $meta, string $action, array $params = []): array;
}
