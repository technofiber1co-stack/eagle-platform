<?php

namespace App\Modules\TopologyEngine\Http\Controllers;

use App\Modules\TopologyEngine\Services\DependencyResolverService;
use App\Modules\WispCore\Models\WispAuditLog;
use App\Modules\WispCore\Models\WispDeviceLink;
use App\Modules\WispCore\Models\WispSite;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

class MapController extends Controller
{
    public function __construct(private readonly DependencyResolverService $resolver)
    {
    }

    public function topology(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || (! $user->can('wisp.devices.view') && ! $user->hasAnyRole(['admin', 'global-read', 'wisp-admin', 'wisp-noc', 'wisp-support']))) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $devices = $this->resolver->resolveAll();
        $sites = WispSite::query()->orderBy('name')->get()->keyBy('id');

        // Fallback coordinates from LibreNMS locations table when wisp_sites has no explicit entry
        $locations = DB::table('locations')->get(['id', 'location', 'lat', 'lng'])->keyBy('location');

        $siteStats = [];
        $nodes = [];
        foreach ($devices as $dev) {
            $siteModel = $dev['site_id'] ? ($sites[$dev['site_id']] ?? null) : null;
            $locFallback = $locations[$dev['site_name']] ?? null;

            $lat = $siteModel?->lat ?? ($locFallback?->lat !== null ? (float) $locFallback->lat : null);
            $lng = $siteModel?->lng ?? ($locFallback?->lng !== null ? (float) $locFallback->lng : null);

            $siteKey = $dev['site_name'];
            $siteStats[$siteKey] ??= [
                'site_id' => $dev['site_id'],
                'name' => $siteKey,
                'site_type' => $dev['site_type'],
                'lat' => $lat,
                'lng' => $lng,
                'up' => 0,
                'warning' => 0,
                'down' => 0,
            ];

            if ($dev['effective_status'] === 'up') {
                $siteStats[$siteKey]['up']++;
            } elseif ($dev['effective_status'] === 'warning') {
                $siteStats[$siteKey]['warning']++;
            } elseif ($dev['effective_status'] !== 'disabled') {
                $siteStats[$siteKey]['down']++;
            }

            $nodes[] = [
                'device_id' => $dev['device_id'],
                'name' => $dev['name'],
                'hostname' => $dev['hostname'],
                'site_id' => $dev['site_id'],
                'site_name' => $dev['site_name'],
                'device_role' => $dev['device_role'],
                'critical_tier' => $dev['critical_tier'],
                'effective_status' => $dev['effective_status'],
                'rtt_ms' => $dev['rtt_ms'],
                'lat' => $lat,
                'lng' => $lng,
            ];
        }

        // Build Links from explicit wisp_device_links + parent_device_id + LibreNMS LLDP links
        $links = [];
        $seenPairs = [];

        $explicitLinks = WispDeviceLink::query()->get();
        foreach ($explicitLinks as $l) {
            if (! isset($devices[$l->source_device_id], $devices[$l->target_device_id])) {
                continue;
            }
            $pairKey = min($l->source_device_id, $l->target_device_id) . ':' . max($l->source_device_id, $l->target_device_id);
            $seenPairs[$pairKey] = true;
            $links[] = $this->formatLink(
                id: 'wisp-' . $l->id,
                dbId: $l->id,
                source: $devices[$l->source_device_id],
                target: $devices[$l->target_device_id],
                linkType: $l->link_type,
                capacityMbps: $l->capacity_mbps,
                distanceKm: $l->distance_km,
                discoveredVia: $l->discovered_via,
            );
        }

        // Parent-child dependency links
        foreach ($devices as $dev) {
            $parentId = $dev['parent_device_id'];
            if ($parentId === null || ! isset($devices[$parentId])) {
                continue;
            }
            $pairKey = min($parentId, $dev['device_id']) . ':' . max($parentId, $dev['device_id']);
            if (isset($seenPairs[$pairKey])) {
                continue;
            }
            $seenPairs[$pairKey] = true;
            $links[] = $this->formatLink(
                id: 'dep-' . $parentId . '-' . $dev['device_id'],
                dbId: null,
                source: $devices[$parentId],
                target: $dev,
                linkType: $dev['device_role'] === 'backhaul' ? 'backhaul' : 'switch_uplink',
                capacityMbps: null,
                distanceKm: null,
                discoveredVia: 'dependency',
            );
        }

        // LibreNMS auto-discovered LLDP/CDP links
        $lldpLinks = DB::table('links')
            ->where('active', 1)
            ->whereNotNull('remote_device_id')
            ->where('remote_device_id', '>', 0)
            ->get(['id', 'local_device_id', 'remote_device_id', 'protocol']);

        foreach ($lldpLinks as $ll) {
            $src = (int) $ll->local_device_id;
            $dst = (int) $ll->remote_device_id;
            if ($src === $dst || ! isset($devices[$src], $devices[$dst])) {
                continue;
            }
            $pairKey = min($src, $dst) . ':' . max($src, $dst);
            if (isset($seenPairs[$pairKey])) {
                continue;
            }
            $seenPairs[$pairKey] = true;
            $links[] = $this->formatLink(
                id: 'lldp-' . $ll->id,
                dbId: null,
                source: $devices[$src],
                target: $devices[$dst],
                linkType: 'backhaul',
                capacityMbps: null,
                distanceKm: null,
                discoveredVia: strtolower((string) ($ll->protocol ?: 'lldp')),
            );
        }

        return response()->json([
            'sites' => array_values($siteStats),
            'nodes' => $nodes,
            'links' => $links,
            'generated_at' => now()->toIso8601String(),
        ]);
    }

    public function storeLink(Request $request): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'source_device_id' => ['required', 'integer', 'exists:devices,device_id'],
            'target_device_id' => ['required', 'integer', 'different:source_device_id', 'exists:devices,device_id'],
            'link_type' => ['required', 'in:backhaul,fiber,sector_cpe,switch_uplink'],
            'capacity_mbps' => ['nullable', 'numeric', 'min:0'],
            'distance_km' => ['nullable', 'numeric', 'min:0'],
        ]);

        $link = WispDeviceLink::query()->updateOrCreate(
            [
                'source_device_id' => $validated['source_device_id'],
                'target_device_id' => $validated['target_device_id'],
                'link_type' => $validated['link_type'],
            ],
            [
                'capacity_mbps' => $validated['capacity_mbps'] ?? null,
                'distance_km' => $validated['distance_km'] ?? null,
                'discovered_via' => 'manual',
            ]
        );

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: (int) $validated['source_device_id'],
            action: 'map.link.saved',
            payload: $validated,
            result: 'success',
            request: $request,
        );

        return response()->json(['link' => $link], 201);
    }

    public function destroyLink(Request $request, int $id): JsonResponse
    {
        if (! $this->canManage($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $link = WispDeviceLink::query()->findOrFail($id);
        $link->delete();

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: $link->source_device_id,
            action: 'map.link.deleted',
            payload: ['link_id' => $id],
            result: 'success',
            request: $request,
        );

        return response()->json(['message' => 'Link deleted']);
    }

    private function formatLink(
        string $id,
        ?int $dbId,
        array $source,
        array $target,
        string $linkType,
        ?float $capacityMbps,
        ?float $distanceKm,
        string $discoveredVia,
    ): array {
        $srcDown = in_array($source['effective_status'], ['down_root_cause', 'unreachable_via_parent'], true);
        $dstDown = in_array($target['effective_status'], ['down_root_cause', 'unreachable_via_parent'], true);
        $anyWarn = $source['effective_status'] === 'warning' || $target['effective_status'] === 'warning';

        $status = ($srcDown || $dstDown) ? 'down' : ($anyWarn ? 'degraded' : 'up');

        return [
            'id' => $id,
            'db_id' => $dbId,
            'source_device_id' => $source['device_id'],
            'target_device_id' => $target['device_id'],
            'source_name' => $source['name'],
            'target_name' => $target['name'],
            'link_type' => $linkType,
            'status' => $status,
            'capacity_mbps' => $capacityMbps,
            'distance_km' => $distanceKm,
            'discovered_via' => $discoveredVia,
        ];
    }

    private function canManage(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.devices.action') || $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc']));
    }
}
