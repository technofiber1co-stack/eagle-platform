<?php

namespace App\Modules\Support\Models;

use Illuminate\Database\Eloquent\Model;

class SupportWorkEvent extends Model
{
    public $timestamps = false;

    protected $table = 'support_work_events';

    protected $fillable = [
        'item_code',
        'cycle',
        'event_type',
        'stage',
        'actor_user_id',
        'actor_name',
        'detail',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'cycle' => 'integer',
            'created_at' => 'datetime',
        ];
    }
}
