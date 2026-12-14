<?php

namespace App\Modules\TopologyEngine\Http\Controllers;

use App\Modules\TopologyEngine\Services\LiveStateService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Symfony\Component\HttpFoundation\StreamedResponse;

class LiveStreamController extends Controller
{
    public function __construct(private readonly LiveStateService $liveState)
    {
    }

    public function snapshot(Request $request): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        return response()->json([
            'devices' => $this->liveState->getAllLiveSnapshots(),
            'generated_at' => now()->toIso8601String(),
        ]);
    }

    /**
     * Server-Sent Events (SSE) stream pushing 5-second critical-tier device updates to NOC UI.
     */
    public function stream(Request $request): StreamedResponse|JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        return response()->stream(function (): void {
            @set_time_limit(0);
            $startedAt = time();
            $maxDuration = 55; // Clean recycle before proxy timeouts; EventSource reconnects automatically.

            while ((time() - $startedAt) < $maxDuration) {
                if (connection_aborted()) {
                    break;
                }

                $payload = json_encode([
                    'devices' => $this->liveState->getAllLiveSnapshots(),
                    'ts' => now()->toIso8601String(),
                ]);

                echo "event: live-update\n";
                echo "data: {$payload}\n\n";

                if (ob_get_level() > 0) {
                    @ob_flush();
                }
                flush();

                sleep(5);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache, no-store',
            'Connection' => 'keep-alive',
            'X-Accel-Buffering' => 'no',
        ]);
    }

    private function canView(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.dashboard.view') || $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }
}
