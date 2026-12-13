<?php

namespace App\Modules\TopologyEngine\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;

/**
 * Manages synchronization between MariaDB critical devices and Redis fast-polling state.
 */
class LiveStateService
{
    public const TARGETS_KEY = 'wisp:fast_poll:targets';

    public const LIVE_KEY_PREFIX = 'wisp:live:device:';

    public const STREAM_CHANNEL = 'wisp.live.events';

    /**
     * Publish active critical-tier devices to Redis so the fast poller picks them up without DB polling overhead.
     */
    public function syncFastPollTargets(): int
    {
        $rows = DB::table('devices as d')
            ->join('wisp_device_meta as m', 'm.device_id', '=', 'd.device_id')
            ->where('d.disabled', 0)
            ->where('m.critical_tier', 1)
            ->get([
                'd.device_id',
                'd.hostname',
                'd.ip',
                'd.os',
                'm.device_role',
            ]);

        $targets = [];
        foreach ($rows as $row) {
            $host = $this->resolveHostAddress($row->ip, $row->hostname);
            if ($host === '') {
                continue;
            }
            $targets[] = [
                'device_id' => (int) $row->device_id,
                'host' => $host,
                'hostname' => (string) $row->hostname,
                'os' => (string) ($row->os ?? ''),
                'role' => (string) ($row->device_role ?? 'other'),
            ];
        }

        try {
            Redis::set(self::TARGETS_KEY, json_encode($targets, JSON_THROW_ON_ERROR));
        } catch (\Throwable) {
            // Redis may be unavailable during offline CLI or unit tests.
        }

        return count($targets);
    }

    /**
     * Read cached fast-polling metrics for a list of device IDs from Redis.
     *
     * @param  array<int, int>  $deviceIds
     * @return array<int, array<string, mixed>>
     */
    public function getLiveSnapshots(array $deviceIds): array
    {
        if ($deviceIds === []) {
            return [];
        }

        try {
            $keys = array_map(fn (int $id) => self::LIVE_KEY_PREFIX . $id, $deviceIds);
            $raw = Redis::mget($keys);
        } catch (\Throwable) {
            return [];
        }

        $result = [];
        foreach ($deviceIds as $idx => $id) {
            $payload = $raw[$idx] ?? null;
            if (! is_string($payload) || $payload === '') {
                continue;
            }
            $decoded = json_decode($payload, true);
            if (is_array($decoded)) {
                $result[$id] = $decoded;
            }
        }

        return $result;
    }

    /**
     * Return all live fast-poller snapshots currently in Redis.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getAllLiveSnapshots(): array
    {
        $criticalIds = DB::table('devices as d')
            ->join('wisp_device_meta as m', 'm.device_id', '=', 'd.device_id')
            ->where('d.disabled', 0)
            ->where('m.critical_tier', 1)
            ->pluck('d.device_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        return $this->getLiveSnapshots($criticalIds);
    }

    private function resolveHostAddress(mixed $ipBinary, ?string $hostname): string
    {
        if (is_string($ipBinary) && strlen($ipBinary) > 0) {
            $unpacked = @inet_ntop($ipBinary);
            if ($unpacked !== false) {
                return $unpacked;
            }
        }

        return trim((string) $hostname);
    }
}
