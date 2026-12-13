<?php

namespace App\Modules\TopologyEngine\Console\Commands;

use App\Modules\TopologyEngine\Services\LiveStateService;
use Illuminate\Console\Command;

class SyncFastPollTargetsCommand extends Command
{
    protected $signature = 'wisp:sync-fast-poll-targets';

    protected $description = 'Synchronize critical-tier WISP devices to Redis for 5-10s fast live polling';

    public function handle(LiveStateService $liveState): int
    {
        $count = $liveState->syncFastPollTargets();
        $this->info("Synced {$count} critical-tier target(s) to Redis.");

        return self::SUCCESS;
    }
}
