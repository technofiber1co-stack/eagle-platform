<?php

namespace App\Modules\Support\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SupportTicket extends Model
{
    protected $table = 'support_tickets';

    public const STAGES = [
        'programming',
        'customer',
        'installation_manager',
        'field',
        'review',
        'archived',
    ];

    protected $fillable = [
        'ticket_number',
        'subject',
        'description',
        'status',
        'stage',
        'result',
        'diagnosis',
        'notes',
        'priority',
        'category',
        'subscriber_username',
        'customer_name',
        'phone',
        'national_id',
        'package_name',
        'speed',
        'tower',
        'technician',
        'location',
        'received_from',
        'dish_photo',
        'speed_photo',
        'self_handled',
        'device_id',
        'site_id',
        'branch_id',
        'created_by',
        'assigned_to',
        'resolved_at',
    ];

    protected function casts(): array
    {
        return [
            'device_id' => 'integer',
            'site_id' => 'integer',
            'branch_id' => 'integer',
            'self_handled' => 'boolean',
            'resolved_at' => 'datetime',
        ];
    }

    public function comments(): HasMany
    {
        return $this->hasMany(SupportTicketComment::class, 'ticket_id');
    }
}
