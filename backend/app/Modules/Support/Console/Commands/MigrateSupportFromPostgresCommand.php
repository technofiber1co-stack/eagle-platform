<?php

namespace App\Modules\Support\Console\Commands;

use App\Modules\Support\Models\SupportBranch;
use App\Modules\Support\Models\SupportInstallation;
use App\Modules\Support\Models\SupportTicket;
use App\Modules\Support\Models\SupportWorkEvent;
use App\Modules\Support\Models\SupportWorkItem;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use PDO;

class MigrateSupportFromPostgresCommand extends Command
{
    protected $signature = 'support:migrate-from-postgres
        {--dsn= : PDO PostgreSQL DSN, e.g. pgsql:host=127.0.0.1;port=5432;dbname=techno_fiber}
        {--user= : PostgreSQL username}
        {--password= : PostgreSQL password}
        {--dry-run : Preview counts without writing to MariaDB}';

    protected $description = 'One-time idempotent migration of legacy Node.js/PostgreSQL Support data into VortexOps MariaDB';

    public function handle(): int
    {
        if (! in_array('pgsql', PDO::getAvailableDrivers(), true)) {
            $this->error('PHP PDO pgsql driver (pdo_pgsql) is not installed in this PHP runtime.');

            return self::FAILURE;
        }

        $dsn = (string) ($this->option('dsn') ?: env('LEGACY_SUPPORT_PG_DSN', ''));
        $user = (string) ($this->option('user') ?: env('LEGACY_SUPPORT_PG_USER', ''));
        $pass = (string) ($this->option('password') ?: env('LEGACY_SUPPORT_PG_PASSWORD', ''));

        if ($dsn === '') {
            $this->error('Provide --dsn or set LEGACY_SUPPORT_PG_DSN.');

            return self::FAILURE;
        }

        $pg = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);

        $dryRun = (bool) $this->option('dry-run');
        $this->info($dryRun ? 'Running in DRY-RUN mode (no writes)...' : 'Starting PostgreSQL -> MariaDB Support migration...');

        $branches = $pg->query('SELECT id, name, active FROM public.branches ORDER BY id')->fetchAll();
        $tickets = $pg->query('SELECT * FROM public.tickets ORDER BY created_at')->fetchAll();
        $installs = $pg->query('SELECT * FROM public.daily_installations ORDER BY created_at')->fetchAll();
        $workItems = $pg->query('SELECT * FROM public.amira_work_items ORDER BY id')->fetchAll();
        $workEvents = $pg->query('SELECT * FROM public.amira_work_events ORDER BY id')->fetchAll();

        $this->table(
            ['Table', 'Source Rows'],
            [
                ['branches', count($branches)],
                ['tickets', count($tickets)],
                ['daily_installations', count($installs)],
                ['amira_work_items', count($workItems)],
                ['amira_work_events', count($workEvents)],
            ]
        );

        if ($dryRun) {
            return self::SUCCESS;
        }

        DB::transaction(function () use ($branches, $tickets, $installs, $workItems, $workEvents): void {
            $branchIdMap = [];
            foreach ($branches as $b) {
                $model = SupportBranch::query()->updateOrCreate(
                    ['name' => $b['name']],
                    ['active' => (bool) $b['active']]
                );
                $branchIdMap[(int) $b['id']] = $model->id;
            }

            foreach ($tickets as $t) {
                SupportTicket::query()->updateOrCreate(
                    ['ticket_number' => $t['id']],
                    [
                        'subject' => $t['subject'] ?: 'Legacy Ticket',
                        'status' => $this->mapTicketStatus((string) ($t['status'] ?? '')),
                        'stage' => $t['stage'] ?? 'programming',
                        'result' => $t['result'] ?? 'قيد الفحص',
                        'diagnosis' => $t['diagnosis'] ?? null,
                        'notes' => $t['notes'] ?? null,
                        'customer_name' => $t['name'] ?? null,
                        'phone' => $t['phone'] ?? null,
                        'national_id' => $t['national_id'] ?? null,
                        'package_name' => $t['package_name'] ?? null,
                        'speed' => $t['speed'] ?? null,
                        'tower' => $t['tower'] ?? null,
                        'technician' => $t['technician'] ?? null,
                        'location' => $t['location'] ?? null,
                        'received_from' => $t['received_from'] ?? null,
                        'dish_photo' => $t['dish_photo'] ?? null,
                        'speed_photo' => $t['speed_photo'] ?? null,
                        'self_handled' => (bool) ($t['self_handled'] ?? false),
                        'branch_id' => isset($t['branch_id']) ? ($branchIdMap[(int) $t['branch_id']] ?? null) : null,
                    ]
                );
            }

            foreach ($installs as $i) {
                SupportInstallation::query()->updateOrCreate(
                    ['install_number' => $i['id']],
                    [
                        'customer_name' => $i['name'] ?? '',
                        'phone' => $i['phone'] ?? '',
                        'package_name' => $i['package_name'] ?? null,
                        'location' => $i['location'] ?? null,
                        'technician' => $i['technician'] ?? null,
                        'status' => $i['status'] ?? 'قيد التنفيذ',
                        'stage' => $i['stage'] ?? 'installation_manager',
                        'notes' => $i['notes'] ?? null,
                        'installation_date' => $i['installation_date'] ?? date('Y-m-d'),
                        'branch_id' => isset($i['branch_id']) ? ($branchIdMap[(int) $i['branch_id']] ?? null) : null,
                    ]
                );
            }

            foreach ($workItems as $w) {
                SupportWorkItem::query()->updateOrCreate(
                    ['item_code' => $w['item_id']],
                    [
                        'branch_id' => isset($w['branch_id']) ? ($branchIdMap[(int) $w['branch_id']] ?? null) : null,
                        'stage' => $w['stage'],
                        'recipient_role' => $w['recipient_role'] ?? 'wisp-support',
                        'assigned_name' => $w['assigned_name'] ?? null,
                        'cycle' => (int) ($w['cycle'] ?? 1),
                        'state' => $w['state'] ?? 'pending',
                    ]
                );
            }

            if (SupportWorkEvent::query()->count() === 0) {
                foreach ($workEvents as $ev) {
                    SupportWorkEvent::create([
                        'item_code' => $ev['item_id'],
                        'cycle' => (int) ($ev['cycle'] ?? 1),
                        'event_type' => $ev['event_type'],
                        'stage' => $ev['stage'],
                        'actor_name' => $ev['actor_name'] ?? 'legacy',
                        'detail' => $ev['detail'] ?? '',
                        'created_at' => $ev['created_at'] ?? now(),
                    ]);
                }
            }
        });

        $this->info('Support data migration completed successfully.');

        return self::SUCCESS;
    }

    private function mapTicketStatus(string $legacy): string
    {
        return match (true) {
            str_contains($legacy, 'مغلق') || str_contains($legacy, 'مكتمل') => 'closed',
            str_contains($legacy, 'محلول') => 'resolved',
            str_contains($legacy, 'انتظار') => 'waiting_customer',
            str_contains($legacy, 'قيد') => 'in_progress',
            default => 'open',
        };
    }
}
