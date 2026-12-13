<?php

namespace App\Modules\TopologyEngine\Http\Controllers;

use App\Modules\WispCore\Models\WispAuditLog;
use App\Modules\WispCore\Models\WispDeviceMeta;
use App\Modules\WispCore\Models\WispSite;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class SiteController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || (! $user->can('wisp.devices.view') && ! $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']))) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $sites = WispSite::query()
            ->withCount('deviceMeta')
            ->orderBy('name')
            ->get();

        return response()->json(['sites' => $sites]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'code' => ['nullable', 'string', 'max:50', 'unique:wisp_sites,code'],
            'site_type' => ['required', 'in:core,tower,pop,relay'],
            'parent_site_id' => ['nullable', 'integer', 'exists:wisp_sites,id'],
            'location_id' => ['nullable', 'integer'],
            'lat' => ['nullable', 'numeric', 'between:-90,90'],
            'lng' => ['nullable', 'numeric', 'between:-180,180'],
            'notes' => ['nullable', 'string'],
        ]);

        $site = WispSite::create($validated);

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: null,
            action: 'topology.site.created',
            payload: ['site_id' => $site->id, 'name' => $site->name],
            result: 'success',
            request: $request,
        );

        return response()->json(['site' => $site], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $site = WispSite::query()->findOrFail($id);

        $validated = $request->validate([
            'name' => ['sometimes', 'string', 'max:150'],
            'code' => ['nullable', 'string', 'max:50', 'unique:wisp_sites,code,' . $id],
            'site_type' => ['sometimes', 'in:core,tower,pop,relay'],
            'parent_site_id' => ['nullable', 'integer', 'exists:wisp_sites,id'],
            'lat' => ['nullable', 'numeric', 'between:-90,90'],
            'lng' => ['nullable', 'numeric', 'between:-180,180'],
            'notes' => ['nullable', 'string'],
        ]);

        if (($validated['parent_site_id'] ?? null) === $id) {
            return response()->json(['message' => 'Site cannot be its own parent.'], 422);
        }

        $site->update($validated);

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: null,
            action: 'topology.site.updated',
            payload: ['site_id' => $site->id, 'changes' => $validated],
            result: 'success',
            request: $request,
        );

        return response()->json(['site' => $site]);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $site = WispSite::query()->findOrFail($id);
        WispDeviceMeta::query()->where('site_id', $id)->update(['site_id' => null]);
        WispSite::query()->where('parent_site_id', $id)->update(['parent_site_id' => null]);
        $site->delete();

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: null,
            action: 'topology.site.deleted',
            payload: ['site_id' => $id],
            result: 'success',
            request: $request,
        );

        return response()->json(['message' => 'Site deleted']);
    }

    private function canManage(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.devices.action') || $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc']));
    }
}
