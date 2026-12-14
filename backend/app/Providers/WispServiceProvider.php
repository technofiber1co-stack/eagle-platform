<?php

namespace App\Providers;

use App\Modules\Alerting\Console\Commands\EvaluateAlertsCommand;
use App\Modules\Diagnostics\Console\Commands\SnapshotMetricsCommand;
use App\Modules\Support\Console\Commands\MigrateSupportFromPostgresCommand;
use App\Modules\TopologyEngine\Console\Commands\SyncFastPollTargetsCommand;
use App\Modules\VendorIntegrations\Console\Commands\SyncVendorTelemetryCommand;
use App\Modules\WispCore\Console\Commands\WispInitCommand;
use App\Modules\WispCore\Console\Commands\WispSeedDemoCommand;
use Illuminate\Console\Scheduling\Schedule;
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
     * Bootstrap WISP custom modules, migrations, API routes, and scheduled jobs.
     */
    public function boot(): void
    {
        if ($this->app->runningInConsole()) {
            $this->commands([
                WispInitCommand::class,
                WispSeedDemoCommand::class,
                SyncFastPollTargetsCommand::class,
                SyncVendorTelemetryCommand::class,
                EvaluateAlertsCommand::class,
                SnapshotMetricsCommand::class,
                MigrateSupportFromPostgresCommand::class,
            ]);

            $this->app->booted(function (): void {
                $schedule = $this->app->make(Schedule::class);
                $schedule->command('wisp:sync-fast-poll-targets')->everyMinute()->withoutOverlapping();
                $schedule->command('wisp:evaluate-alerts')->everyMinute()->withoutOverlapping();
                $schedule->command('wisp:snapshot-metrics')->everyFiveMinutes()->withoutOverlapping();
                $schedule->command('wisp:poll-vendors')->everyFiveMinutes()->withoutOverlapping();
            });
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
