<?php

namespace App\Modules\Support\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Redis;

/**
 * API-Only RADIUS Adapter.
 * Strictly avoids duplicating billing/profile storage; used ONLY for:
 *  1) Linking subscriber_username to Support Tickets
 *  2) Fetching session history, session durations, disconnect-reconnect gaps,
 *     and active PPPoE IP / NAS for Auto-Diagnose.
 */
class RadiusApiService
{
    public const CACHE_PREFIX = 'wisp:radius:diag:';

    public function isConfigured(): bool
    {
        return trim((string) env('RADIUS_API_BASE_URL', '')) !== '';
    }

    /**
     * Fetch PPPoE session diagnostics from external RADIUS API (cached 45s in Redis).
     *
     * @return array<string, mixed>
     */
    public function getSessionDiagnostics(string $username): array
    {
        $username = trim($username);
        if ($username === '') {
            return ['configured' => $this->isConfigured(), 'found' => false, 'sessions' => []];
        }

        if (! $this->isConfigured()) {
            return [
                'configured' => false,
                'username' => $username,
                'found' => false,
                'current_ip' => null,
                'nas_ip' => null,
                'mac' => null,
                'online' => null,
                'sessions' => [],
                'disconnect_gaps_sec' => [],
                'message' => 'RADIUS_API_BASE_URL is not configured yet.',
            ];
        }

        $cacheKey = self::CACHE_PREFIX . md5($username);
        try {
            $cached = Redis::get($cacheKey);
            if (is_string($cached) && $cached !== '') {
                $decoded = json_decode($cached, true);
                if (is_array($decoded)) {
                    return $decoded;
                }
            }
        } catch (\Throwable) {
            // Continue live
        }

        $baseUrl = rtrim((string) env('RADIUS_API_BASE_URL'), '/');
        $token = (string) env('RADIUS_API_TOKEN', '');
        $timeout = (int) env('RADIUS_API_TIMEOUT', 5);

        $req = Http::timeout($timeout)->acceptJson();
        if ($token !== '') {
            $req = $req->withToken($token);
        }

        $res = $req->get("{$baseUrl}/subscribers/" . urlencode($username) . '/sessions');
        if (! $res->successful()) {
            return [
                'configured' => true,
                'username' => $username,
                'found' => false,
                'error' => "RADIUS API returned HTTP {$res->status()}",
                'sessions' => [],
                'disconnect_gaps_sec' => [],
            ];
        }

        $raw = $res->json() ?? [];
        $sessions = is_array($raw['sessions'] ?? null) ? $raw['sessions'] : [];

        // Calculate gaps between consecutive disconnect (stop_time) and next connect (start_time)
        $gaps = [];
        for ($i = 0; $i < count($sessions) - 1; $i++) {
            $newerStart = isset($sessions[$i]['start_time']) ? strtotime((string) $sessions[$i]['start_time']) : false;
            $olderStop = isset($sessions[$i + 1]['stop_time']) ? strtotime((string) $sessions[$i + 1]['stop_time']) : false;
            if ($newerStart !== false && $olderStop !== false && $newerStart >= $olderStop) {
                $gaps[] = $newerStart - $olderStop;
            }
        }

        $normalized = [
            'configured' => true,
            'username' => $username,
            'found' => (bool) ($raw['found'] ?? ($sessions !== [])),
            'online' => $raw['online'] ?? null,
            'current_ip' => $raw['current_ip'] ?? ($sessions[0]['framed_ip'] ?? null),
            'nas_ip' => $raw['nas_ip'] ?? ($sessions[0]['nas_ip'] ?? null),
            'mac' => $raw['calling_station_id'] ?? ($sessions[0]['calling_station_id'] ?? null),
            'sessions' => array_slice($sessions, 0, 20),
            'disconnect_gaps_sec' => $gaps,
        ];

        try {
            Redis::setex($cacheKey, 45, json_encode($normalized, JSON_THROW_ON_ERROR));
        } catch (\Throwable) {
            // Optional cache
        }

        return $normalized;
    }
}
