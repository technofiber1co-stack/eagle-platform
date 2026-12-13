<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Integrated Support Ticketing tables (migrated from Node.js/PostgreSQL in Phase 4).
        // Tickets are created manually by NOC/Support; no automated ticket opening.
        Schema::create('support_tickets', function (Blueprint $table): void {
            $table->id();
            $table->string('ticket_number', 32)->unique();
            $table->string('subject', 255);
            $table->text('description')->nullable();
            $table->enum('status', ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'])->default('open')->index();
            $table->enum('priority', ['low', 'medium', 'high', 'critical'])->default('medium')->index();
            $table->string('category', 80)->nullable();
            $table->string('subscriber_username', 128)->nullable()->index();
            $table->unsignedInteger('device_id')->nullable()->index();
            $table->unsignedBigInteger('site_id')->nullable()->index();
            $table->unsignedInteger('created_by')->nullable()->index();
            $table->unsignedInteger('assigned_to')->nullable()->index();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();
        });

        Schema::create('support_ticket_comments', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('ticket_id')->index();
            $table->unsignedInteger('user_id')->nullable()->index();
            $table->boolean('is_internal')->default(false);
            $table->text('body');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('support_ticket_comments');
        Schema::dropIfExists('support_tickets');
    }
};
