<?php

namespace App\Modules\Alerting\Models;

use Illuminate\Database\Eloquent\Model;

class WispAlertIncident extends Model
{
    protected $table = 'wisp_alert_incidents';

    protected $fillable = [
        'rule_id',
        'device_id',
        'state',
        'cause_category',
        'blast_radius_count',
        'summary',
        'first_detected_at',
        'confirmed_at',
        'escalated_at',
        'resolved_at',
    ];

    protected function casts(): array
    {
        return [
            'rule_id' => 'integer',
            'device_id' => 'integer',
            'blast_radius_count' => 'integer',
            'first_detected_at' => 'datetime',
            'confirmed_at' => 'datetime',
            'escalated_at' => 'datetime',
            'resolved_at' => 'datetime',
        ];
    }
}
