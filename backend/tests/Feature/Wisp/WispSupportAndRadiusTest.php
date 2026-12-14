<?php

namespace LibreNMS\Tests\Feature\Wisp;

use App\Modules\Support\Services\RadiusApiService;
use LibreNMS\Tests\TestCase;

class WispSupportAndRadiusTest extends TestCase
{
    public function test_radius_adapter_gracefully_handles_unconfigured_state(): void
    {
        $service = new RadiusApiService();
        $res = $service->getSessionDiagnostics('subscriber_01');

        $this->assertArrayHasKey('configured', $res);
        $this->assertArrayHasKey('sessions', $res);
        $this->assertIsArray($res['sessions']);
    }
}
