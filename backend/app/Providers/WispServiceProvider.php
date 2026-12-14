<?php

namespace App\Providers;

use App\Modules\Alerting\Console\Commands\EvaluateAlertsCommand;
use App\Modules\Diagnostics\Console\Commands\SnapshotMetricsCommand;
use App\Modules\TopologyEngine\Console\Commands\SyncFastPollTargetsCommand;
use App\Modules\VendorIntegrations\Console\Commands\SyncVendorTelemetryCommand;
use App\Modules\WispCore\Console\Commands\WispInitCommand;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;

class WispServiceProvider extends ServiceProvider
{
    /**
     * Register WISP platform services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap WISP custom modules, migrations, and API routes.
     */
    public function boot(): void
    {
        if ($this->app->runningInConsole()) {
            $this->commands([
                WispInitCommand::class,
                SyncFastPollTargetsCommand::class,
                SyncVendorTelemetryCommand::class,
                EvaluateAlertsCommand::class,
                SnapshotMetricsCommand::class,
            ]);
        }

        $this->loadMigrationsFrom([
            app_path('Modules/WispCore/Database/Migrations'),
            app_path('Modules/Support/Database/Migrations'),
        ]);

        if (file_exists(base_path('routes/wisp_api.php'))) {
            Route::middleware('api')
                ->prefix('api/wisp')
                ->name('wisp.')
                ->group(base_path('routes/wisp_api.php'));
        }
    }
}
