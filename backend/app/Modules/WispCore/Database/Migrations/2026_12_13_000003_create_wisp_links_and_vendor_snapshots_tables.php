<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('wisp_device_links', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('source_device_id')->index();
            $table->unsignedInteger('target_device_id')->index();
            $table->unsignedInteger('source_port_id')->nullable();
            $table->unsignedInteger('target_port_id')->nullable();
            $table->enum('link_type', ['backhaul', 'fiber', 'sector_cpe', 'switch_uplink'])->default('backhaul');
            $table->decimal('capacity_mbps', 10, 2)->nullable();
            $table->decimal('distance_km', 8, 3)->nullable();
            $table->enum('discovered_via', ['manual', 'lldp', 'mikrotik_neighbor', 'wireless_station'])->default('manual');
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->unique(['source_device_id', 'target_device_id', 'link_type'], 'wisp_links_unique_pair');
        });

        Schema::create('wisp_vendor_snapshots', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('device_id')->unique();
            $table->string('vendor_type', 32)->index();
            $table->string('source', 32)->default('api');
            $table->json('radio_telemetry')->nullable();
            $table->json('stations')->nullable();
            $table->unsignedInteger('pppoe_active_count')->nullable();
            $table->timestamp('collected_at')->nullable()->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wisp_vendor_snapshots');
        Schema::dropIfExists('wisp_device_links');
    }
};
