<?php

namespace App\Modules\WispCore\Models;

use Illuminate\Database\Eloquent\Model;

class WispVendorSnapshot extends Model
{
    protected $table = 'wisp_vendor_snapshots';

    protected $fillable = [
        'device_id',
        'vendor_type',
        'source',
        'radio_telemetry',
        'stations',
        'pppoe_active_count',
        'collected_at',
    ];

    protected function casts(): array
    {
        return [
            'device_id' => 'integer',
            'radio_telemetry' => 'array',
            'stations' => 'array',
            'pppoe_active_count' => 'integer',
            'collected_at' => 'datetime',
        ];
    }
}
