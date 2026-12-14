<?php

namespace App\Modules\Alerting\Http\Controllers;

use App\Modules\Alerting\Models\WispAlertIncident;
use App\Modules\Alerting\Models\WispAlertRule;
use App\Modules\Alerting\Services\AlertDispatcherService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class AlertingController extends Controller
{
    public function __construct(private readonly AlertDispatcherService $dispatcher)
    {
    }

    public function rules(Request $request): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        return response()->json([
            'rules' => WispAlertRule::query()->orderBy('id')->get(),
        ]);
    }

    public function storeRule(Request $request): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'severity' => ['required', 'in:warning,critical'],
            'trigger_type' => ['required', 'in:device_down,high_latency,packet_loss,rf_degraded,capacity_high,flap'],
            'threshold_value' => ['nullable', 'numeric'],
            'confirm_delay_sec' => ['required', 'integer', 'min:0', 'max:3600'],
            'escalate_after_sec' => ['required', 'integer', 'min:60', 'max:86400'],
            'suppress_on_parent_down' => ['required', 'boolean'],
            'channels' => ['required', 'array'],
            'enabled' => ['sometimes', 'boolean'],
        ]);

        $rule = WispAlertRule::create($validated);

        return response()->json(['rule' => $rule], 201);
    }

    public function incidents(Request $request): JsonResponse
    {
        if (! $this->canView($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $incidents = WispAlertIncident::query()
            ->orderByDesc('id')
            ->limit(100)
            ->get();

        return response()->json(['incidents' => $incidents]);
    }

    public function evaluate(Request $request): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        return response()->json([
            'result' => $this->dispatcher->evaluateCycle(),
        ]);
    }

    private function canView(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.dashboard.view') || $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }

    private function canManage(Request $request): bool
    {
        $user = $request->user();

        return $user && $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc']);
    }
}
