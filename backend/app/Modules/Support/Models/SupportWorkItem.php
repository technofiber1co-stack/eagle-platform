<?php

namespace App\Modules\Support\Models;

use Illuminate\Database\Eloquent\Model;

class SupportWorkItem extends Model
{
    protected $table = 'support_work_items';

    protected $fillable = [
        'item_code',
        'branch_id',
        'stage',
        'recipient_role',
        'assigned_user_id',
        'assigned_name',
        'cycle',
        'state',
        'received_at',
        'started_at',
        'completed_at',
    ];

    protected function casts(): array
    {
        return [
            'branch_id' => 'integer',
            'cycle' => 'integer',
            'received_at' => 'datetime',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
        ];
    }
}
