<?php

namespace App\Modules\WispCore\Console\Commands;

use App\Modules\WispCore\Database\Seeders\WispRolesSeeder;
use Illuminate\Console\Command;

class WispInitCommand extends Command
{
    protected $signature = 'wisp:init';

    protected $description = 'Initialize WISP NetGuard roles, permissions, and baseline tables';

    public function handle(WispRolesSeeder $seeder): int
    {
        $this->info('Running WISP NetGuard initialization...');
        $seeder->run();
        $this->info('WISP roles and permissions synced (wisp-admin, wisp-noc, wisp-support, wisp-field-tech).');

        return self::SUCCESS;
    }
}
