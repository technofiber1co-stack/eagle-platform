<?php

namespace App\Modules\Support\Models;

use Illuminate\Database\Eloquent\Model;

class SupportTicketComment extends Model
{
    protected $table = 'support_ticket_comments';

    protected $fillable = [
        'ticket_id',
        'user_id',
        'is_internal',
        'body',
    ];

    protected function casts(): array
    {
        return [
            'ticket_id' => 'integer',
            'user_id' => 'integer',
            'is_internal' => 'boolean',
        ];
    }
}
