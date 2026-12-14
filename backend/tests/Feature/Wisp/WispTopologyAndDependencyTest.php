<?php

namespace LibreNMS\Tests\Feature\Wisp;

use App\Modules\TopologyEngine\Services\DependencyResolverService;
use App\Modules\TopologyEngine\Services\LiveStateService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\DB;
use LibreNMS\Tests\TestCase;

class WispTopologyAndDependencyTest extends TestCase
{
    use DatabaseTransactions;

    public function test_would_create_cycle_detects_direct_and_transitive_loops(): void
    {
        $resolver = new DependencyResolverService(new LiveStateService());

        $this->assertTrue($resolver->wouldCreateCycle(10, 10));
        $this->assertFalse($resolver->wouldCreateCycle(10, null));

        DB::table('wisp_device_meta')->insert([
            ['device_id' => 101, 'parent_device_id' => 100, 'device_role' => 'backhaul', 'critical_tier' => 1],
            ['device_id' => 102, 'parent_device_id' => 101, 'device_role' => 'sector', 'critical_tier' => 0],
        ]);

        // Assigning child 102 as parent of root 100 must be rejected as a cycle
        $this->assertTrue($resolver->wouldCreateCycle(100, 102));
        $this->assertFalse($resolver->wouldCreateCycle(103, 102));
    }

    public function test_health_endpoint_returns_json(): void
    {
        $response = $this->getJson('/api/wisp/health');
        $response->assertJsonStructure(['status', 'checks' => ['database', 'redis'], 'librenms_version']);
    }
}
