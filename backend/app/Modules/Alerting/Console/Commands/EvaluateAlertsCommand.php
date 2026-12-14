<?php

namespace App\Modules\Alerting\Console\Commands;

use App\Modules\Alerting\Services\AlertDispatcherService;
use Illuminate\Console\Command;

class EvaluateAlertsCommand extends Command
{
    protected $signature = 'wisp:evaluate-alerts';

    protected $description = 'Evaluate graduated WISP alert rules with dependency suppression and escalation';

    public function handle(AlertDispatcherService $dispatcher): int
    {
        $res = $dispatcher->evaluateCycle();
        $this->info(json_encode($res));

        return self::SUCCESS;
    }
}
