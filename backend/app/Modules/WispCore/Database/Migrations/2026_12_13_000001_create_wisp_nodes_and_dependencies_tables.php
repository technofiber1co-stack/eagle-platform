<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('wisp_sites', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('location_id')->nullable()->index();
            $table->unsignedBigInteger('parent_site_id')->nullable()->index();
            $table->string('name', 150);
            $table->string('code', 50)->nullable()->unique();
            $table->enum('site_type', ['core', 'tower', 'pop', 'relay'])->default('tower');
            $table->decimal('lat', 10, 7)->nullable();
            $table->decimal('lng', 10, 7)->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::create('wisp_device_meta', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('device_id')->unique();
            $table->unsignedBigInteger('site_id')->nullable()->index();
            $table->unsignedInteger('parent_device_id')->nullable()->index();
            $table->enum('device_role', [
                'core_router',
                'backhaul',
                'switch',
                'sector',
                'cpe',
                'ups',
                'other',
            ])->default('other');
            $table->boolean('critical_tier')->default(false)->index();
            $table->enum('vendor_api_type', [
                'none',
                'routeros',
                'uisp',
                'mimosa',
                'cambium',
            ])->default('none');
            $table->text('vendor_api_config')->nullable();
            $table->timestamp('last_reachable_at')->nullable()->index();
            $table->timestamps();
        });

        Schema::create('wisp_audit_logs', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('user_id')->nullable()->index();
            $table->unsignedInteger('device_id')->nullable()->index();
            $table->string('action', 100)->index();
            $table->json('payload')->nullable();
            $table->string('result', 32)->default('success');
            $table->string('ip_address', 45)->nullable();
            $table->timestamp('created_at')->useCurrent()->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wisp_audit_logs');
        Schema::dropIfExists('wisp_device_meta');
        Schema::dropIfExists('wisp_sites');
    }
};
