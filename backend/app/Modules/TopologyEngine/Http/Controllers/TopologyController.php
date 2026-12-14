<?php

namespace App\Modules\TopologyEngine\Http\Controllers;

use App\Models\Device;
use App\Modules\TopologyEngine\Services\DependencyResolverService;
use App\Modules\TopologyEngine\Services\LiveStateService;
use App\Modules\TopologyEngine\Services\TreeBuilderService;
use App\Modules\WispCore\Models\WispAuditLog;
use App\Modules\WispCore\Models\WispDeviceMeta;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

class TopologyController extends Controller
{
    public function __construct(
        private readonly TreeBuilderService $treeBuilder,
        private readonly DependencyResolverService $resolver,
        private readonly LiveStateService $liveState,
    ) {
    }

    public function tree(Request $request): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $search = $request->query('search');

        return response()->json(
            $this->treeBuilder->buildTree(is_string($search) ? $search : null)
        );
    }

    public function deviceSensors(Request $request, int $deviceId): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $resolved = $this->resolver->resolveAll();
        if (! isset($resolved[$deviceId])) {
            return response()->json(['message' => 'Device not found'], 404);
        }

        $device = $resolved[$deviceId];

        $sensors = DB::table('sensors')
            ->where('device_id', $deviceId)
            ->where('sensor_deleted', 0)
            ->orderBy('sensor_class')
            ->get([
                'sensor_id',
                'sensor_class',
                'sensor_descr',
                'sensor_current',
                'sensor_limit',
                'sensor_limit_warn',
                'sensor_limit_low',
                'sensor_limit_low_warn',
            ])
            ->map(function ($s): array {
                $val = $s->sensor_current !== null ? (float) $s->sensor_current : null;
                $status = 'ok';
                if ($val !== null) {
                    if (($s->sensor_limit !== null && $val >= (float) $s->sensor_limit)
                        || ($s->sensor_limit_low !== null && $val <= (float) $s->sensor_limit_low)) {
                        $status = 'critical';
                    } elseif (($s->sensor_limit_warn !== null && $val >= (float) $s->sensor_limit_warn)
                        || ($s->sensor_limit_low_warn !== null && $val <= (float) $s->sensor_limit_low_warn)) {
                        $status = 'warning';
                    }
                }

                return [
                    'sensor_id' => (int) $s->sensor_id,
                    'class' => (string) $s->sensor_class,
                    'label' => (string) $s->sensor_descr,
                    'value' => $val,
                    'status' => $status,
                ];
            });

        $wireless = DB::table('wireless_sensors')
            ->where('device_id', $deviceId)
            ->where('sensor_deleted', 0)
            ->orderBy('sensor_class')
            ->get([
                'sensor_id',
                'sensor_class',
                'sensor_descr',
                'sensor_current',
                'sensor_limit_low',
                'sensor_limit_low_warn',
                'lastupdate',
            ])
            ->map(fn ($w) => [
                'sensor_id' => (int) $w->sensor_id,
                'class' => (string) $w->sensor_class,
                'label' => (string) ($w->sensor_descr ?: $w->sensor_class),
                'value' => $w->sensor_current !== null ? (float) $w->sensor_current : null,
                'updated_at' => $w->lastupdate,
            ]);

        $ports = DB::table('ports')
            ->where('device_id', $deviceId)
            ->where('deleted', 0)
            ->where('disabled', 0)
            ->orderBy('ifIndex')
            ->get([
                'port_id',
                'ifName',
                'ifDescr',
                'ifAlias',
                'ifOperStatus',
                'ifAdminStatus',
                'ifSpeed',
                'ifInOctets_rate',
                'ifOutOctets_rate',
            ])
            ->map(fn ($p) => [
                'port_id' => (int) $p->port_id,
                'name' => (string) ($p->ifName ?: $p->ifDescr),
                'alias' => (string) ($p->ifAlias ?? ''),
                'admin_status' => (string) ($p->ifAdminStatus ?? 'unknown'),
                'oper_status' => (string) ($p->ifOperStatus ?? 'unknown'),
                'speed_mbps' => $p->ifSpeed ? round(((int) $p->ifSpeed) / 1_000_000, 1) : null,
                'rx_mbps' => $p->ifInOctets_rate !== null ? round(((int) $p->ifInOctets_rate * 8) / 1_000_000, 2) : 0.0,
                'tx_mbps' => $p->ifOutOctets_rate !== null ? round(((int) $p->ifOutOctets_rate * 8) / 1_000_000, 2) : 0.0,
            ]);

        return response()->json([
            'device' => $device,
            'sensors' => $sensors,
            'wireless_sensors' => $wireless,
            'ports' => $ports,
        ]);
    }

    public function updateDeviceMeta(Request $request, int $deviceId): JsonResponse
    {
        if (! $this->canManageTopology($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        if (! Device::query()->where('device_id', $deviceId)->exists()) {
            return response()->json(['message' => 'Device not found'], 404);
        }

        $validated = $request->validate([
            'site_id' => ['nullable', 'integer', 'exists:wisp_sites,id'],
            'parent_device_id' => ['nullable', 'integer', 'exists:devices,device_id'],
            'device_role' => ['sometimes', 'in:core_router,backhaul,switch,sector,cpe,ups,other'],
            'critical_tier' => ['sometimes', 'boolean'],
            'vendor_api_type' => ['sometimes', 'in:none,routeros,uisp,mimosa,cambium'],
            'vendor_api_config' => ['sometimes', 'array'],
        ]);

        if (array_key_exists('parent_device_id', $validated)) {
            $newParent = $validated['parent_device_id'] !== null ? (int) $validated['parent_device_id'] : null;
            if ($this->resolver->wouldCreateCycle($deviceId, $newParent)) {
                return response()->json([
                    'message' => 'Invalid parent_device_id: dependency cycle detected.',
                ], 422);
            }
        }

        $existing = WispDeviceMeta::query()->where('device_id', $deviceId)->first();
        if (isset($validated['vendor_api_config']) && $existing && is_array($existing->vendor_api_config)) {
            $incomingCfg = $validated['vendor_api_config'];
            foreach (['password', 'api_token'] as $secretKey) {
                if (array_key_exists($secretKey, $incomingCfg) && ($incomingCfg[$secretKey] === '' || $incomingCfg[$secretKey] === null)) {
                    $incomingCfg[$secretKey] = $existing->vendor_api_config[$secretKey] ?? null;
                }
            }
            $validated['vendor_api_config'] = $incomingCfg;
        }

        $meta = WispDeviceMeta::query()->updateOrCreate(
            ['device_id' => $deviceId],
            $validated
        );

        $this->liveState->syncFastPollTargets();

        $auditPayload = $validated;
        if (isset($auditPayload['vendor_api_config'])) {
            $auditPayload['vendor_api_config'] = ['updated' => true];
        }

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: $deviceId,
            action: 'topology.device_meta.updated',
            payload: $auditPayload,
            result: 'success',
            request: $request,
        );

        return response()->json(['meta' => $meta]);
    }

    private function canView(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.devices.view') || $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }

    private function canManageTopology(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.devices.action') || $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc']));
    }
}
