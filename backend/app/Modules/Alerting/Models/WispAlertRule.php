<?php

namespace App\Modules\Alerting\Models;

use Illuminate\Database\Eloquent\Model;

class WispAlertRule extends Model
{
    protected $table = 'wisp_alert_rules';

    protected $fillable = [
        'name',
        'severity',
        'trigger_type',
        'threshold_value',
        'confirm_delay_sec',
        'escalate_after_sec',
        'suppress_on_parent_down',
        'channels',
        'enabled',
    ];

    protected function casts(): array
    {
        return [
            'threshold_value' => 'float',
            'confirm_delay_sec' => 'integer',
            'escalate_after_sec' => 'integer',
            'suppress_on_parent_down' => 'boolean',
            'channels' => 'array',
            'enabled' => 'boolean',
        ];
    }
}
