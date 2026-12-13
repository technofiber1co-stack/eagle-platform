<?php

namespace App\Modules\WispCore\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use LibreNMS\Util\Version;

class HealthController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $dbOk = true;
        $redisOk = true;

        try {
            DB::connection()->getPdo();
        } catch (\Throwable) {
            $dbOk = false;
        }

        try {
            Redis::connection()->ping();
        } catch (\Throwable) {
            $redisOk = false;
        }

        $healthy = $dbOk && $redisOk;

        return response()->json([
            'status' => $healthy ? 'ok' : 'degraded',
            'checks' => [
                'database' => $dbOk,
                'redis' => $redisOk,
            ],
            'librenms_version' => class_exists(Version::class) ? Version::get()->name() : '26.9.1.1',
            'timestamp' => now()->toIso8601String(),
        ], $healthy ? 200 : 503);
    }
}
