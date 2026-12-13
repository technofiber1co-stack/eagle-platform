<?php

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

    // Field Technician Minimal View (Device Tree + Online/Offline + Last Seen Before Offline)
    Route::get('tech/tree', [TechTreeController::class, 'index'])->name('tech.tree');
});
