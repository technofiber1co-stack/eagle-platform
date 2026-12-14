<?php

namespace App\Modules\Support\Http\Controllers;

use App\Modules\Support\Models\SupportInstallation;
use App\Modules\Support\Models\SupportWorkItem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

class InstallationController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $query = SupportInstallation::query()->orderByDesc('installation_date')->orderByDesc('id');
        if ($stage = $request->query('stage')) {
            $query->where('stage', $stage);
        }
        if ($branchId = $request->query('branch_id')) {
            $query->where('branch_id', (int) $branchId);
        }

        return response()->json(['installations' => $query->limit(150)->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'customer_name' => ['required', 'string', 'max:150'],
            'phone' => ['required', 'string', 'max:40'],
            'package_name' => ['nullable', 'string', 'max:80'],
            'location' => ['nullable', 'string', 'max:180'],
            'technician' => ['nullable', 'string', 'max:120'],
            'notes' => ['nullable', 'string'],
            'installation_date' => ['required', 'date'],
            'subscriber_username' => ['nullable', 'string', 'max:128'],
            'branch_id' => ['nullable', 'integer', 'exists:support_branches,id'],
        ]);

        $nextId = ((int) DB::table('support_installations')->max('id')) + 1;
        $installNumber = 'IN-' . str_pad((string) $nextId, 4, '0', STR_PAD_LEFT);

        $item = SupportInstallation::create([
            ...$validated,
            'install_number' => $installNumber,
            'status' => 'قيد التنفيذ',
            'stage' => 'installation_manager',
            'created_by' => $request->user()?->user_id,
        ]);

        SupportWorkItem::create([
            'item_code' => $item->install_number,
            'branch_id' => $item->branch_id,
            'stage' => $item->stage,
            'recipient_role' => 'wisp-support',
            'cycle' => 1,
            'state' => 'pending',
        ]);

        return response()->json(['installation' => $item], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $item = SupportInstallation::query()->findOrFail($id);
        $validated = $request->validate([
            'status' => ['sometimes', 'string', 'max:60'],
            'stage' => ['sometimes', 'in:installation_manager,field,review,archived'],
            'technician' => ['nullable', 'string', 'max:120'],
            'notes' => ['nullable', 'string'],
            'subscriber_username' => ['nullable', 'string', 'max:128'],
        ]);

        $item->update($validated);

        return response()->json(['installation' => $item->fresh()]);
    }

    private function canAccess(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.support.tickets.manage') || $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }
}
