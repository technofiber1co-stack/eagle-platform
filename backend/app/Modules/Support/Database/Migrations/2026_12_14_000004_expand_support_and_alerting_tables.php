<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('support_branches', function (Blueprint $table): void {
            $table->id();
            $table->string('name', 120)->unique();
            $table->boolean('active')->default(true);
            $table->timestamps();
        });

        Schema::create('support_user_branches', function (Blueprint $table): void {
            $table->unsignedInteger('user_id');
            $table->unsignedBigInteger('branch_id');
            $table->primary(['user_id', 'branch_id']);
        });

        Schema::table('support_tickets', function (Blueprint $table): void {
            $table->unsignedBigInteger('branch_id')->nullable()->index()->after('site_id');
            $table->string('customer_name', 150)->nullable()->after('subscriber_username');
            $table->string('phone', 40)->nullable()->after('customer_name');
            $table->string('national_id', 64)->nullable()->after('phone');
            $table->string('package_name', 80)->nullable()->after('national_id');
            $table->string('speed', 40)->nullable()->after('package_name');
            $table->string('tower', 120)->nullable()->after('speed');
            $table->string('stage', 40)->default('programming')->index()->after('status');
            $table->string('result', 120)->default('قيد الفحص')->after('stage');
            $table->text('diagnosis')->nullable()->after('result');
            $table->text('notes')->nullable()->after('diagnosis');
            $table->string('technician', 120)->nullable()->after('assigned_to');
            $table->string('location', 180)->nullable()->after('technician');
            $table->string('received_from', 80)->nullable()->after('location');
            $table->longText('dish_photo')->nullable()->after('received_from');
            $table->longText('speed_photo')->nullable()->after('dish_photo');
            $table->boolean('self_handled')->default(false)->after('speed_photo');
        });

        Schema::create('support_installations', function (Blueprint $table): void {
            $table->id();
            $table->string('install_number', 32)->unique();
            $table->string('customer_name', 150);
            $table->string('phone', 40);
            $table->string('package_name', 80)->nullable();
            $table->string('location', 180)->nullable();
            $table->string('technician', 120)->nullable();
            $table->string('status', 60)->default('قيد التنفيذ')->index();
            $table->string('stage', 40)->default('installation_manager')->index();
            $table->text('notes')->nullable();
            $table->date('installation_date')->index();
            $table->string('subscriber_username', 128)->nullable()->index();
            $table->unsignedBigInteger('branch_id')->nullable()->index();
            $table->unsignedInteger('created_by')->nullable()->index();
            $table->timestamps();
        });

        Schema::create('support_work_items', function (Blueprint $table): void {
            $table->id();
            $table->string('item_code', 32)->unique();
            $table->unsignedBigInteger('branch_id')->nullable()->index();
            $table->string('stage', 40)->index();
            $table->string('recipient_role', 40)->index();
            $table->unsignedInteger('assigned_user_id')->nullable()->index();
            $table->string('assigned_name', 120)->nullable();
            $table->unsignedInteger('cycle')->default(1);
            $table->enum('state', ['pending', 'received', 'working', 'completed'])->default('pending')->index();
            $table->timestamp('received_at')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();
        });

        Schema::create('support_work_events', function (Blueprint $table): void {
            $table->id();
            $table->string('item_code', 32)->index();
            $table->unsignedInteger('cycle')->default(1);
            $table->string('event_type', 40);
            $table->string('stage', 40);
            $table->unsignedInteger('actor_user_id')->nullable();
            $table->string('actor_name', 120);
            $table->text('detail')->nullable();
            $table->timestamp('created_at')->useCurrent();
        });

        Schema::create('support_custom_fields', function (Blueprint $table): void {
            $table->id();
            $table->string('label', 120);
            $table->enum('field_type', ['text', 'select'])->default('text');
            $table->enum('scope', ['tickets', 'installations', 'both'])->default('tickets');
            $table->boolean('required')->default(false);
            $table->json('options')->nullable();
            $table->integer('sort_order')->default(0);
            $table->boolean('active')->default(true);
            $table->timestamps();
        });

        Schema::create('support_custom_field_values', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('field_id')->index();
            $table->enum('record_type', ['ticket', 'installation']);
            $table->unsignedBigInteger('record_id');
            $table->text('value')->nullable();
            $table->timestamps();

            $table->unique(['field_id', 'record_type', 'record_id'], 'support_cfv_unique');
        });

        Schema::create('support_ticket_locks', function (Blueprint $table): void {
            $table->unsignedBigInteger('ticket_id')->primary();
            $table->unsignedInteger('user_id')->index();
            $table->string('user_name', 120);
            $table->timestamp('expires_at')->index();
        });

        Schema::create('wisp_alert_rules', function (Blueprint $table): void {
            $table->id();
            $table->string('name', 150);
            $table->enum('severity', ['warning', 'critical'])->default('critical');
            $table->enum('trigger_type', ['device_down', 'high_latency', 'packet_loss', 'rf_degraded', 'capacity_high', 'flap'])->default('device_down');
            $table->decimal('threshold_value', 10, 2)->nullable();
            $table->unsignedInteger('confirm_delay_sec')->default(30);
            $table->unsignedInteger('escalate_after_sec')->default(600);
            $table->boolean('suppress_on_parent_down')->default(true);
            $table->json('channels')->nullable();
            $table->boolean('enabled')->default(true);
            $table->timestamps();
        });

        Schema::create('wisp_alert_incidents', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('rule_id')->nullable()->index();
            $table->unsignedInteger('device_id')->index();
            $table->enum('state', ['pending_confirm', 'active', 'escalated', 'suppressed', 'resolved'])->default('pending_confirm')->index();
            $table->string('cause_category', 40)->nullable();
            $table->unsignedInteger('blast_radius_count')->default(0);
            $table->text('summary')->nullable();
            $table->timestamp('first_detected_at')->useCurrent();
            $table->timestamp('confirmed_at')->nullable();
            $table->timestamp('escalated_at')->nullable();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();
        });

        Schema::create('wisp_alert_deliveries', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('incident_id')->index();
            $table->string('channel', 32);
            $table->enum('status', ['sent', 'failed', 'skipped'])->default('sent');
            $table->text('response_message')->nullable();
            $table->timestamp('sent_at')->useCurrent();
        });

        Schema::create('wisp_device_telemetry_history', function (Blueprint $table): void {
            $table->id();
            $table->unsignedInteger('device_id')->index();
            $table->boolean('is_up')->default(true);
            $table->float('rtt_ms')->nullable();
            $table->float('loss_pct')->nullable();
            $table->float('signal_dbm')->nullable();
            $table->float('snr_db')->nullable();
            $table->float('ccq_pct')->nullable();
            $table->float('rx_mbps')->nullable();
            $table->float('tx_mbps')->nullable();
            $table->float('utilization_pct')->nullable();
            $table->timestamp('recorded_at')->useCurrent()->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wisp_device_telemetry_history');
        Schema::dropIfExists('wisp_alert_deliveries');
        Schema::dropIfExists('wisp_alert_incidents');
        Schema::dropIfExists('wisp_alert_rules');
        Schema::dropIfExists('support_ticket_locks');
        Schema::dropIfExists('support_custom_field_values');
        Schema::dropIfExists('support_custom_fields');
        Schema::dropIfExists('support_work_events');
        Schema::dropIfExists('support_work_items');
        Schema::dropIfExists('support_installations');

        Schema::table('support_tickets', function (Blueprint $table): void {
            $table->dropColumn([
                'branch_id', 'customer_name', 'phone', 'national_id', 'package_name',
                'speed', 'tower', 'stage', 'result', 'diagnosis', 'notes', 'technician',
                'location', 'received_from', 'dish_photo', 'speed_photo', 'self_handled',
            ]);
        });

        Schema::dropIfExists('support_user_branches');
        Schema::dropIfExists('support_branches');
    }
};
