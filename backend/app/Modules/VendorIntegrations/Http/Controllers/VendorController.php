<?php

namespace App\Modules\VendorIntegrations\Http\Controllers;

use App\Models\Device;
use App\Modules\VendorIntegrations\Services\VendorManager;
use App\Modules\WispCore\Models\WispAuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class VendorController extends Controller
{
    public function __construct(private readonly VendorManager $manager)
    {
    }

    public function telemetry(Request $request, int $deviceId): JsonResponse
    {
        $user = $request->user();
        if (! $user || (! $user->can('wisp.devices.view') && ! $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']))) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $device = Device::query()->findOrFail($deviceId);
        $refresh = $request->boolean('refresh');

        try {
            return response()->json($this->manager->getTelemetry($device, $refresh));
        } catch (\Throwable $e) {
            return response()->json([
                'message' => 'Vendor telemetry error: ' . $e->getMessage(),
            ], 502);
        }
    }

    public function diagnose(Request $request, int $deviceId): JsonResponse
    {
        $user = $request->user();
        if (! $user || (! $user->can('wisp.devices.diagnose') && ! $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc', 'wisp-support']))) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'tool' => ['required', 'in:ping,traceroute,pppoe_lookup'],
            'target' => ['nullable', 'string', 'max:128'],
            'count' => ['nullable', 'integer', 'min:1', 'max:10'],
            'username' => ['nullable', 'string', 'max:128'],
        ]);

        $device = Device::query()->findOrFail($deviceId);

        try {
            $result = $this->manager->runDiagnostic(
                device: $device,
                tool: $validated['tool'],
                params: $validated,
                userId: $user->user_id,
                request: $request,
            );

            return response()->json($result);
        } catch (\Throwable $e) {
            return response()->json([
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    public function action(Request $request, int $deviceId): JsonResponse
    {
        $user = $request->user();
        if (! $user || (! $user->can('wisp.devices.action') && ! $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc']))) {
            return response()->json(['message' => 'Forbidden: action permission required.'], 403);
        }

        $validated = $request->validate([
            'action' => ['required', 'in:reboot,bounce_poe,toggle_interface'],
            'confirm' => ['required', 'accepted'],
            'interface' => ['nullable', 'string', 'max:64'],
            'disabled' => ['nullable', 'boolean'],
        ]);

        $device = Device::query()->findOrFail($deviceId);

        try {
            $result = $this->manager->executeAction(
                device: $device,
                action: $validated['action'],
                params: $validated,
                userId: $user->user_id,
                request: $request,
            );

            return response()->json($result);
        } catch (\Throwable $e) {
            return response()->json([
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || ! $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc'])) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $logs = WispAuditLog::query()
            ->orderByDesc('id')
            ->limit(100)
            ->get();

        return response()->json(['logs' => $logs]);
    }
}
