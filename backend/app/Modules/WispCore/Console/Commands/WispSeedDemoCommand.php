<?php

namespace App\Modules\WispCore\Console\Commands;

use App\Models\Device;
use App\Models\User;
use App\Modules\Support\Models\SupportTicket;
use App\Modules\Support\Models\SupportWorkItem;
use App\Modules\TopologyEngine\Services\LiveStateService;
use App\Modules\WispCore\Database\Seeders\WispRolesSeeder;
use App\Modules\WispCore\Models\WispSite;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class WispSeedDemoCommand extends Command
{
    protected $signature = 'wisp:seed-demo {--repair : Repair mojibake Arabic text on existing demo records}';

    protected $description = 'Seed or repair UTF-8 demo topology, devices, users, and support tickets for VortexOps';

    public function handle(WispRolesSeeder $rolesSeeder, LiveStateService $liveState): int
    {
        $rolesSeeder->run();

        // Repair mojibake Arabic realnames on demo users
        $tech = User::query()->where('username', 'tech1')->first();
        if ($tech && ($this->option('repair') || str_contains((string) $tech->realname, 'ط'))) {
            $tech->realname = 'أحمد (فني الصيانة)';
            $tech->save();
        }

        // Repair or ensure UTF-8 site names
        $siteNames = [
            'CORE-HQ' => 'المركز الرئيسي (HQ)',
            'TWR-NORTH' => 'برج الشمال',
            'TWR-EAST' => 'برج الحي الشرقي',
        ];
        foreach ($siteNames as $code => $arabicName) {
            WispSite::query()
                ->where('code', $code)
                ->update(['name' => $arabicName]);
        }

        // Also fix any double-encoded site names by ID order if codes weren't matched
        $sites = WispSite::query()->orderBy('id')->get();
        $fallbackNames = array_values($siteNames);
        foreach ($sites as $idx => $site) {
            if (isset($fallbackNames[$idx]) && (str_contains((string) $site->name, 'ط') || str_contains((string) $site->name, 'ظ'))) {
                $site->name = $fallbackNames[$idx];
                $site->save();
            }
        }

        // Clean friendly display names for demo devices if they still equal raw IP
        $displayMap = [
            'ccr-core-01.hq' => 'CCR-Core-01 (HQ)',
            'bh-north-b11.01' => 'BH-North-B11',
            'sec-east-ltu-03' => 'Sec-East-LTU-03',
            'cpe-east-1042' => 'CPE-East-1042',
        ];
        foreach ($displayMap as $sysName => $display) {
            Device::query()
                ->where('sysName', $sysName)
                ->update(['display' => $display]);
        }

        // Fix support_branches Arabic mojibake
        DB::table('support_branches')
            ->where('id', 1)
            ->update(['name' => 'الفرع الرئيسي']);

        // Fix demo ticket TF-0001 Arabic mojibake and guarantee support_work_items row exists
        $ticket = SupportTicket::query()->where('ticket_number', 'TF-0001')->first();
        if ($ticket) {
            if ($this->option('repair') || str_contains((string) $ticket->subject, 'ط')) {
                $ticket->update([
                    'subject' => 'انقطاع إشارة مشترك الحي الشرقي',
                    'customer_name' => 'علي محمد',
                    'tower' => 'برج الحي الشرقي',
                ]);
            }

            SupportWorkItem::query()->firstOrCreate(
                ['item_code' => $ticket->ticket_number],
                [
                    'branch_id' => $ticket->branch_id,
                    'stage' => $ticket->stage ?: 'programming',
                    'recipient_role' => ($ticket->stage === 'field') ? 'wisp-field-tech' : 'wisp-noc',
                    'cycle' => 1,
                    'state' => 'pending',
                ]
            );
        }

        $synced = $liveState->syncFastPollTargets();
        $this->info("VortexOps demo UTF-8 data repaired/verified. Fast-poll targets synced: {$synced}");

        return self::SUCCESS;
    }
}
