<?php

namespace App\Modules\WispCore\Http\Controllers;

use App\Actions\Device\ValidateDeviceAndCreate;
use App\Models\Device;
use App\Modules\TopologyEngine\Services\DependencyResolverService;
use App\Modules\TopologyEngine\Services\LiveStateService;
use App\Modules\WispCore\Models\WispAuditLog;
use App\Modules\WispCore\Models\WispDeviceLink;
use App\Modules\WispCore\Models\WispDeviceMeta;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use LibreNMS\Data\Source\Icmp\Fping;
use LibreNMS\Enum\AddressFamily;

class DeviceManagementController extends Controller
{
    public function __construct(
        private readonly DependencyResolverService $resolver,
        private readonly LiveStateService $liveState,
        private readonly Fping $fping,
    ) {
    }

    public function index(Request $request): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $resolved = $this->resolver->resolveAll();
        $dbDevices = Device::query()
            ->orderBy('device_id')
            ->get()
            ->keyBy('device_id');
        $metaByDevice = WispDeviceMeta::query()
            ->get()
            ->keyBy('device_id');

        $items = [];
        foreach ($dbDevices as $id => $device) {
            $meta = $metaByDevice->get($id);
            $res = $resolved[$id] ?? [];

            $items[] = [
                'device_id' => $device->device_id,
                'hostname' => $device->hostname,
                'display' => $device->display ?: ($device->sysName ?: $device->hostname),
                'ip' => $device->ip ?: $device->hostname,
                'os' => $device->os,
                'hardware' => $device->hardware,
                'snmpver' => $device->snmpver ?: 'v2c',
                'port' => (int) ($device->port ?: 161),
                'transport' => $device->transport ?: 'udp',
                'snmp_disable' => (bool) $device->snmp_disable,
                'has_community' => ! empty($device->community),
                'disabled' => (bool) $device->disabled,
                'site_id' => $meta?->site_id,
                'site_name' => $res['site_name'] ?? 'Unassigned',
                'parent_device_id' => $meta?->parent_device_id,
                'device_role' => $meta?->device_role ?? 'other',
                'critical_tier' => (bool) ($meta?->critical_tier ?? false),
                'vendor_api_type' => $meta?->vendor_api_type ?? 'none',
                'has_vendor_credentials' => ! empty($meta?->vendor_api_config['username']) || ! empty($meta?->vendor_api_config['api_token']),
                'effective_status' => $res['effective_status'] ?? ((bool) $device->disabled ? 'disabled' : ((bool) $device->status ? 'up' : 'down_root_cause')),
                'rtt_ms' => $res['rtt_ms'] ?? null,
                'loss_pct' => $res['loss_pct'] ?? null,
                'live_source' => $res['live_source'] ?? 'standard_60s',
                'last_reachable_at' => $res['last_reachable_at'] ?? null,
            ];
        }

        return response()->json(['devices' => $items]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'hostname' => ['required', 'string', 'max:128'],
            'display' => ['nullable', 'string', 'max:128'],
            'os' => ['nullable', 'string', 'max:32'],
            'hardware' => ['nullable', 'string', 'max:128'],
            'snmp_disable' => ['sometimes', 'boolean'],
            'snmpver' => ['nullable', 'in:v1,v2c,v3'],
            'community' => ['nullable', 'string', 'max:255'],
            'authlevel' => ['nullable', 'in:noAuthNoPriv,authNoPriv,authPriv'],
            'authname' => ['nullable', 'string', 'max:64'],
            'authpass' => ['nullable', 'string', 'max:64'],
            'authalgo' => ['nullable', 'in:MD5,SHA,SHA-224,SHA-256,SHA-384,SHA-512'],
            'cryptopass' => ['nullable', 'string', 'max:64'],
            'cryptoalgo' => ['nullable', 'in:AES,DES'],
            'port' => ['nullable', 'integer', 'min:1', 'max:65535'],
            'transport' => ['nullable', 'in:udp,tcp,udp6,tcp6'],
            'force_add' => ['sometimes', 'boolean'],
            'site_id' => ['nullable', 'integer', 'exists:wisp_sites,id'],
            'parent_device_id' => ['nullable', 'integer', 'exists:devices,device_id'],
            'device_role' => ['nullable', 'in:core_router,backhaul,switch,sector,cpe,ups,other'],
            'critical_tier' => ['sometimes', 'boolean'],
            'vendor_api_type' => ['nullable', 'in:none,routeros,uisp,mimosa,cambium'],
            'vendor_api_config' => ['nullable', 'array'],
        ]);

        $hostname = trim($validated['hostname']);
        if (Device::query()->where('hostname', $hostname)->exists()) {
            return response()->json(['message' => 'Device hostname/IP already exists.'], 422);
        }

        $snmpDisable = (bool) ($validated['snmp_disable'] ?? false);
        $forceAdd = (bool) ($validated['force_add'] ?? true);

        $device = new Device();
        $device->hostname = $hostname;
        $device->display = trim((string) ($validated['display'] ?? '')) ?: $hostname;
        $device->sysName = $device->display;
        $device->os = $validated['os'] ?: 'generic';
        $device->hardware = $validated['hardware'] ?? null;
        $device->snmp_disable = $snmpDisable;
        $device->snmpver = $validated['snmpver'] ?? 'v2c';
        $device->community = $snmpDisable ? null : ($validated['community'] ?? 'public');
        $device->authlevel = $validated['authlevel'] ?? null;
        $device->authname = $validated['authname'] ?? null;
        $device->authpass = $validated['authpass'] ?? null;
        $device->authalgo = $validated['authalgo'] ?? null;
        $device->cryptopass = $validated['cryptopass'] ?? null;
        $device->cryptoalgo = $validated['cryptoalgo'] ?? null;
        $device->port = (int) ($validated['port'] ?? 161);
        $device->transport = $validated['transport'] ?? 'udp';
        $device->type = $this->roleToLibreType($validated['device_role'] ?? 'other');
        $device->disabled = false;

        if (filter_var($hostname, FILTER_VALIDATE_IP)) {
            $device->ip = $hostname;
        }

        try {
            $action = new ValidateDeviceAndCreate($device, force: $forceAdd, ping_fallback: true);
            $action->execute();
        } catch (\Throwable $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        // Preserve explicit friendly display & OS if user picked one in force mode or generic detection
        if (! empty($validated['display'])) {
            $device->display = trim($validated['display']);
        }
        if (! empty($validated['os']) && ($forceAdd || empty($device->os) || $device->os === 'generic')) {
            $device->os = $validated['os'];
        }
        if (! empty($validated['hardware'])) {
            $device->hardware = $validated['hardware'];
        }
        $device->save();

        $meta = WispDeviceMeta::query()->updateOrCreate(
            ['device_id' => $device->device_id],
            [
                'site_id' => $validated['site_id'] ?? null,
                'parent_device_id' => $validated['parent_device_id'] ?? null,
                'device_role' => $validated['device_role'] ?? 'other',
                'critical_tier' => (bool) ($validated['critical_tier'] ?? false),
                'vendor_api_type' => $validated['vendor_api_type'] ?? 'none',
                ...(! empty($validated['vendor_api_config']) ? ['vendor_api_config' => $validated['vendor_api_config']] : []),
            ]
        );

        // Run an immediate fast ICMP probe so status/RTT is visible immediately
        $probe = $this->runImmediateIcmpProbe($device, $meta);
        $this->liveState->syncFastPollTargets();

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: $device->device_id,
            action: 'devices.created',
            payload: [
                'hostname' => $device->hostname,
                'display' => $device->display,
                'os' => $device->os,
                'snmp_disable' => $device->snmp_disable,
                'site_id' => $meta->site_id,
            ],
            result: 'success',
            request: $request,
        );

        return response()->json([
            'device' => $device->fresh(),
            'meta' => $meta->fresh(),
            'probe' => $probe,
        ], 201);
    }

    public function update(Request $request, int $deviceId): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $device = Device::query()->findOrFail($deviceId);

        $validated = $request->validate([
            'hostname' => ['sometimes', 'string', 'max:128'],
            'display' => ['nullable', 'string', 'max:128'],
            'os' => ['nullable', 'string', 'max:32'],
            'hardware' => ['nullable', 'string', 'max:128'],
            'snmp_disable' => ['sometimes', 'boolean'],
            'snmpver' => ['sometimes', 'in:v1,v2c,v3'],
            'community' => ['nullable', 'string', 'max:255'],
            'authlevel' => ['nullable', 'in:noAuthNoPriv,authNoPriv,authPriv'],
            'authname' => ['nullable', 'string', 'max:64'],
            'authpass' => ['nullable', 'string', 'max:64'],
            'authalgo' => ['nullable', 'in:MD5,SHA,SHA-224,SHA-256,SHA-384,SHA-512'],
            'cryptopass' => ['nullable', 'string', 'max:64'],
            'cryptoalgo' => ['nullable', 'in:AES,DES'],
            'port' => ['sometimes', 'integer', 'min:1', 'max:65535'],
            'transport' => ['sometimes', 'in:udp,tcp,udp6,tcp6'],
            'disabled' => ['sometimes', 'boolean'],
            'site_id' => ['nullable', 'integer', 'exists:wisp_sites,id'],
            'parent_device_id' => ['nullable', 'integer', 'exists:devices,device_id'],
            'device_role' => ['sometimes', 'in:core_router,backhaul,switch,sector,cpe,ups,other'],
            'critical_tier' => ['sometimes', 'boolean'],
            'vendor_api_type' => ['sometimes', 'in:none,routeros,uisp,mimosa,cambium'],
            'vendor_api_config' => ['nullable', 'array'],
        ]);

        if (isset($validated['hostname'])) {
            $newHost = trim($validated['hostname']);
            $dup = Device::query()
                ->where('hostname', $newHost)
                ->where('device_id', '!=', $deviceId)
                ->exists();
            if ($dup) {
                return response()->json(['message' => 'Another device already uses this hostname/IP.'], 422);
            }
            $device->hostname = $newHost;
            if (filter_var($newHost, FILTER_VALIDATE_IP)) {
                $device->ip = $newHost;
            }
        }

        if (array_key_exists('parent_device_id', $validated) && $this->resolver->wouldCreateCycle($deviceId, $validated['parent_device_id'])) {
            return response()->json(['message' => 'Selected parent creates a dependency cycle.'], 422);
        }

        foreach (['display', 'os', 'hardware', 'snmp_disable', 'snmpver', 'port', 'transport', 'disabled'] as $field) {
            if (array_key_exists($field, $validated)) {
                $device->{$field} = $validated[$field] ?? $device->{$field};
            }
        }

        foreach (['community', 'authlevel', 'authname', 'authpass', 'authalgo', 'cryptopass', 'cryptoalgo'] as $secretField) {
            if (! empty($validated[$secretField])) {
                $device->{$secretField} = $validated[$secretField];
            }
        }

        if (isset($validated['device_role'])) {
            $device->type = $this->roleToLibreType($validated['device_role']);
        }

        $device->save();

        $meta = WispDeviceMeta::query()->firstOrNew(['device_id' => $deviceId]);
        foreach (['site_id', 'parent_device_id', 'device_role', 'critical_tier', 'vendor_api_type'] as $metaField) {
            if (array_key_exists($metaField, $validated)) {
                $meta->{$metaField} = $validated[$metaField];
            }
        }
        if (isset($validated['vendor_api_config'])) {
            $existing = $meta->vendor_api_config ?? [];
            $merged = $existing;
            foreach ($validated['vendor_api_config'] as $k => $v) {
                if ($v !== null && $v !== '') {
                    $merged[$k] = $v;
                }
            }
            $meta->vendor_api_config = $merged;
        }
        $meta->save();

        $this->liveState->syncFastPollTargets();

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: $deviceId,
            action: 'devices.updated',
            payload: array_keys($validated),
            result: 'success',
            request: $request,
        );

        return response()->json(['device' => $device->fresh(), 'meta' => $meta->fresh()]);
    }

    public function destroy(Request $request, int $deviceId): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $device = Device::query()->findOrFail($deviceId);
        $hostname = $device->hostname;

        DB::transaction(function () use ($device, $deviceId): void {
            WispDeviceMeta::query()
                ->where('parent_device_id', $deviceId)
                ->update(['parent_device_id' => null]);

            WispDeviceLink::query()
                ->where('source_device_id', $deviceId)
                ->orWhere('target_device_id', $deviceId)
                ->delete();

            WispDeviceMeta::query()->where('device_id', $deviceId)->delete();
            $device->delete();
        });

        try {
            Redis::del(LiveStateService::LIVE_KEY_PREFIX . $deviceId);
        } catch (\Throwable) {
            // Optional Redis cleanup
        }

        $this->liveState->syncFastPollTargets();

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: null,
            action: 'devices.deleted',
            payload: ['device_id' => $deviceId, 'hostname' => $hostname],
            result: 'success',
            request: $request,
        );

        return response()->json(['deleted' => true, 'device_id' => $deviceId]);
    }

    public function pollNow(Request $request, int $deviceId): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $device = Device::query()->findOrFail($deviceId);
        $meta = WispDeviceMeta::query()->firstOrNew(['device_id' => $deviceId]);
        $probe = $this->runImmediateIcmpProbe($device, $meta);

        return response()->json([
            'device_id' => $deviceId,
            'hostname' => $device->hostname,
            'probe' => $probe,
        ]);
    }

    public function testProbe(Request $request): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'host' => ['required', 'string', 'max:128'],
            'check_ports' => ['nullable', 'array'],
        ]);

        $host = trim($validated['host']);
        $ping = $this->fping->ping($host, str_contains($host, ':') ? AddressFamily::IPv6 : AddressFamily::IPv4);

        $portsToCheck = $validated['check_ports'] ?? [22, 80, 443, 8728];
        $openPorts = [];
        foreach (array_slice($portsToCheck, 0, 6) as $port) {
            $p = (int) $port;
            if ($p < 1 || $p > 65535) {
                continue;
            }
            $fp = @fsockopen($host, $p, $errno, $errstr, 1.0);
            if ($fp !== false) {
                $openPorts[] = $p;
                fclose($fp);
            }
        }

        return response()->json([
            'host' => $host,
            'reachable' => $ping->isAlive(),
            'rtt_ms' => $ping->avg_latency ?: null,
            'loss_pct' => (float) $ping->loss,
            'open_ports' => $openPorts,
        ]);
    }

    /**
     * Execute immediate ICMP ping probe and synchronize live status in DB & Redis.
     *
     * @return array<string, mixed>
     */
    private function runImmediateIcmpProbe(Device $device, WispDeviceMeta $meta): array
    {
        $target = $device->pollerTarget();
        if ($target === '') {
            return ['reachable' => false, 'rtt_ms' => null, 'loss_pct' => 100.0];
        }

        $ping = $this->fping->ping($target, $device->ipFamily());
        $alive = $ping->isAlive();
        $rtt = $alive && $ping->avg_latency > 0 ? round((float) $ping->avg_latency, 2) : null;
        $loss = (float) $ping->loss;
        $now = now();

        $device->status = $alive;
        $device->status_reason = $alive ? '' : 'icmp';
        $device->last_ping = $now;
        $device->last_ping_timetaken = $rtt ?? 0.0;
        $device->save();

        if ($alive && $meta->exists) {
            $meta->last_reachable_at = $now;
            $meta->save();
        }

        if ($meta->critical_tier) {
            try {
                Redis::set(LiveStateService::LIVE_KEY_PREFIX . $device->device_id, json_encode([
                    'device_id' => $device->device_id,
                    'status' => $alive ? 'online' : 'offline',
                    'rtt_ms' => $rtt,
                    'loss_pct' => $loss,
                    'checked_at' => $now->toIso8601String(),
                ], JSON_THROW_ON_ERROR));
            } catch (\Throwable) {
                // Redis optional
            }
        }

        return [
            'reachable' => $alive,
            'rtt_ms' => $rtt,
            'loss_pct' => $loss,
            'checked_at' => $now->toIso8601String(),
        ];
    }

    private function roleToLibreType(string $role): string
    {
        return match ($role) {
            'core_router' => 'network',
            'backhaul', 'sector', 'cpe' => 'wireless',
            'switch' => 'network',
            'ups' => 'power',
            default => '',
        };
    }

    private function canView(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.devices.view') || $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }

    private function canManage(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.devices.manage') || $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc']));
    }
}
