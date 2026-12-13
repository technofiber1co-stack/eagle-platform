<?php

use App\Modules\TopologyEngine\Http\Controllers\LiveStreamController;
use App\Modules\TopologyEngine\Http\Controllers\MapController;
use App\Modules\TopologyEngine\Http\Controllers\SiteController;
use App\Modules\TopologyEngine\Http\Controllers\TopologyController;
use App\Modules\VendorIntegrations\Http\Controllers\VendorController;
use App\Modules\WispCore\Http\Controllers\AuthController;
use App\Modules\WispCore\Http\Controllers\DashboardController;
use App\Modules\WispCore\Http\Controllers\HealthController;
use App\Modules\WispCore\Http\Controllers\TechTreeController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| WISP NetGuard API Routes (/api/wisp/*)
|--------------------------------------------------------------------------
*/

Route::withoutMiddleware('auth:sanctum')->group(function (): void {
    Route::get('health', HealthController::class)->name('health');
    Route::post('auth/login', [AuthController::class, 'login'])->name('auth.login');
});

Route::group([], function (): void {
    Route::get('auth/me', [AuthController::class, 'me'])->name('auth.me');
    Route::post('auth/logout', [AuthController::class, 'logout'])->name('auth.logout');

    // NOC & Executive Dashboard Summary
    Route::get('dashboard/summary', [DashboardController::class, 'summary'])->name('dashboard.summary');

    // PRTG-style Hierarchical Topology, Dependencies, Sites & Device Sensors
    Route::prefix('topology')->name('topology.')->group(function (): void {
        Route::get('tree', [TopologyController::class, 'tree'])->name('tree');
        Route::get('devices/{deviceId}/sensors', [TopologyController::class, 'deviceSensors'])->name('devices.sensors');
        Route::put('devices/{deviceId}/meta', [TopologyController::class, 'updateDeviceMeta'])->name('devices.meta');

        Route::get('sites', [SiteController::class, 'index'])->name('sites.index');
        Route::post('sites', [SiteController::class, 'store'])->name('sites.store');
        Route::put('sites/{id}', [SiteController::class, 'update'])->name('sites.update');
        Route::delete('sites/{id}', [SiteController::class, 'destroy'])->name('sites.destroy');
    });

    // Geo & Logical Network Map + Backhaul Links
    Route::prefix('map')->name('map.')->group(function (): void {
        Route::get('topology', [MapController::class, 'topology'])->name('topology');
        Route::post('links', [MapController::class, 'storeLink'])->name('links.store');
        Route::delete('links/{id}', [MapController::class, 'destroyLink'])->name('links.destroy');
    });

    // Deep Multi-Vendor Telemetry, Live Diagnostics & Guarded Remediation Actions
    Route::prefix('devices/{deviceId}')->name('devices.')->group(function (): void {
        Route::get('vendor/telemetry', [VendorController::class, 'telemetry'])->name('vendor.telemetry');
        Route::post('diagnose', [VendorController::class, 'diagnose'])->name('diagnose');
        Route::post('action', [VendorController::class, 'action'])->name('action');
    });

    Route::get('audit-logs', [VendorController::class, 'auditLogs'])->name('audit.logs');

    // Fast Live Polling Snapshot & SSE Stream (5-10s critical devices)
    Route::prefix('live')->name('live.')->group(function (): void {
        Route::get('snapshot', [LiveStreamController::class, 'snapshot'])->name('snapshot');
        Route::get('stream', [LiveStreamController::class, 'stream'])->name('stream');
    });

    // Field Technician Minimal View (Device Tree + Online/Offline + Last Seen Before Offline)
    Route::get('tech/tree', [TechTreeController::class, 'index'])->name('tech.tree');
});
