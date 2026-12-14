<?php

namespace App\Modules\Diagnostics\Http\Controllers;

use App\Modules\Diagnostics\Services\AnalyticsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class DiagnosticsController extends Controller
{
    public function __construct(private readonly AnalyticsService $analytics)
    {
    }

    public function autoDiagnose(Request $request): JsonResponse
    {
        if (! $this->canDiagnose($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'device_id' => ['nullable', 'integer', 'exists:devices,device_id'],
            'subscriber_username' => ['nullable', 'string', 'max:128'],
        ]);

        if (empty($validated['device_id']) && empty($validated['subscriber_username'])) {
            return response()->json([
                'message' => 'Provide either device_id or subscriber_username.',
            ], 422);
        }

        return response()->json(
            $this->analytics->autoDiagnose(
                deviceId: isset($validated['device_id']) ? (int) $validated['device_id'] : null,
                subscriberUsername: $validated['subscriber_username'] ?? null,
            )
        );
    }

    public function overview(Request $request): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        return response()->json([
            'flaps' => $this->analytics->flapReport(24),
            'capacity_warnings' => $this->analytics->capacityWarnings(),
            'heatmap_24h' => $this->analytics->heatmap24h(),
            'generated_at' => now()->toIso8601String(),
        ]);
    }

    public function correlation(Request $request, int $deviceId): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $hours = max(1, min(168, (int) $request->query('hours', 24)));

        return response()->json($this->analytics->correlationTimeline($deviceId, $hours));
    }

    private function canView(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.dashboard.view') || $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }

    private function canDiagnose(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.devices.diagnose') || $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }
}
