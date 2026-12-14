<?php

use App\Modules\Alerting\Http\Controllers\AlertingController;
use App\Modules\Diagnostics\Http\Controllers\DiagnosticsController;
use App\Modules\Support\Http\Controllers\BranchController;
use App\Modules\Support\Http\Controllers\InstallationController;
use App\Modules\Support\Http\Controllers\TicketController;
use App\Modules\TopologyEngine\Http\Controllers\LiveStreamController;
use App\Modules\TopologyEngine\Http\Controllers\MapController;
use App\Modules\TopologyEngine\Http\Controllers\SiteController;
use App\Modules\TopologyEngine\Http\Controllers\TopologyController;
use App\Modules\VendorIntegrations\Http\Controllers\VendorController;
use App\Modules\WispCore\Http\Controllers\AuthController;
use App\Modules\WispCore\Http\Controllers\DashboardController;
use App\Modules\WispCore\Http\Controllers\DeviceManagementController;
use App\Modules\WispCore\Http\Controllers\HealthController;
use App\Modules\WispCore\Http\Controllers\TechTreeController;
use App\Modules\WispCore\Http\Controllers\UserManagementController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| WISP NetGuard / VortexOps API Routes (/api/wisp/*)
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

    // Geo & Spatial Radar Network Map + Backhaul Links
    Route::prefix('map')->name('map.')->group(function (): void {
        Route::get('topology', [MapController::class, 'topology'])->name('topology');
        Route::post('links', [MapController::class, 'storeLink'])->name('links.store');
        Route::delete('links/{id}', [MapController::class, 'destroyLink'])->name('links.destroy');
    });

    // Deep Multi-Vendor Telemetry, Live Diagnostics & Guarded Remediation Actions
    Route::get('devices', [DeviceManagementController::class, 'index'])->name('devices.index');
    Route::post('devices', [DeviceManagementController::class, 'store'])->name('devices.store');
    Route::post('devices/test-probe', [DeviceManagementController::class, 'testProbe'])->name('devices.test_probe');
    Route::put('devices/{deviceId}', [DeviceManagementController::class, 'update'])->name('devices.update');
    Route::delete('devices/{deviceId}', [DeviceManagementController::class, 'destroy'])->name('devices.destroy');
    Route::post('devices/{deviceId}/poll-now', [DeviceManagementController::class, 'pollNow'])->name('devices.poll_now');

    Route::prefix('devices/{deviceId}')->name('devices.')->group(function (): void {
        Route::get('vendor/telemetry', [VendorController::class, 'telemetry'])->name('vendor.telemetry');
        Route::post('diagnose', [VendorController::class, 'diagnose'])->name('diagnose');
        Route::post('action', [VendorController::class, 'action'])->name('action');
    });

    // User & Role Management + Audit Logs
    Route::prefix('users')->name('users.')->group(function (): void {
        Route::get('/', [UserManagementController::class, 'index'])->name('index');
        Route::post('/', [UserManagementController::class, 'store'])->name('store');
        Route::put('{userId}', [UserManagementController::class, 'update'])->name('update');
        Route::delete('{userId}', [UserManagementController::class, 'destroy'])->name('destroy');
    });

    Route::get('audit-logs', [VendorController::class, 'auditLogs'])->name('audit.logs');

    // Fast Live Polling Snapshot & SSE Stream (5-10s critical devices)
    Route::prefix('live')->name('live.')->group(function (): void {
        Route::get('snapshot', [LiveStreamController::class, 'snapshot'])->name('snapshot');
        Route::get('stream', [LiveStreamController::class, 'stream'])->name('stream');
    });

    // Analytical Troubleshooting Engine & One-Click Auto-Diagnose (+ RADIUS sessions)
    Route::post('diagnose/auto', [DiagnosticsController::class, 'autoDiagnose'])->name('diagnose.auto');
    Route::prefix('analytics')->name('analytics.')->group(function (): void {
        Route::get('overview', [DiagnosticsController::class, 'overview'])->name('overview');
        Route::get('correlation/{deviceId}', [DiagnosticsController::class, 'correlation'])->name('correlation');
    });

    // Graduated Alerting Engine (Telegram / WhatsApp / Email / WebPush)
    Route::prefix('alerts')->name('alerts.')->group(function (): void {
        Route::get('rules', [AlertingController::class, 'rules'])->name('rules.index');
        Route::post('rules', [AlertingController::class, 'storeRule'])->name('rules.store');
        Route::patch('rules/{id}', [AlertingController::class, 'updateRule'])->name('rules.update');
        Route::delete('rules/{id}', [AlertingController::class, 'deleteRule'])->name('rules.destroy');
        Route::get('incidents', [AlertingController::class, 'incidents'])->name('incidents.index');
        Route::post('incidents/{id}/ack', [AlertingController::class, 'ackIncident'])->name('incidents.ack');
        Route::post('evaluate', [AlertingController::class, 'evaluate'])->name('evaluate');
    });

    // Integrated Support System (Tickets, Daily Installations, Branches, Follow-up, Locks)
    Route::prefix('support')->name('support.')->group(function (): void {
        Route::get('branches', [BranchController::class, 'index'])->name('branches.index');
        Route::post('branches', [BranchController::class, 'store'])->name('branches.store');

        Route::get('tickets', [TicketController::class, 'index'])->name('tickets.index');
        Route::post('tickets', [TicketController::class, 'store'])->name('tickets.store');
        Route::get('tickets/{id}', [TicketController::class, 'show'])->name('tickets.show');
        Route::patch('tickets/{id}', [TicketController::class, 'update'])->name('tickets.update');
        Route::post('tickets/{id}/comments', [TicketController::class, 'addComment'])->name('tickets.comments');
        Route::post('tickets/{id}/lock', [TicketController::class, 'lock'])->name('tickets.lock');
        Route::delete('tickets/{id}/lock', [TicketController::class, 'unlock'])->name('tickets.unlock');

        Route::post('work/{itemCode}/ack', [TicketController::class, 'acknowledgeWork'])->name('work.ack');

        Route::get('installations', [InstallationController::class, 'index'])->name('installations.index');
        Route::post('installations', [InstallationController::class, 'store'])->name('installations.store');
        Route::patch('installations/{id}', [InstallationController::class, 'update'])->name('installations.update');
    });

    // Field Technician Minimal View (Device Tree + Online/Offline + Last Seen Before Offline)
    Route::get('tech/tree', [TechTreeController::class, 'index'])->name('tech.tree');
});
