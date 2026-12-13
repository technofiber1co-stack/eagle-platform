<?php

namespace App\Modules\WispCore\Models;

use Illuminate\Database\Eloquent\Model;

class WispDeviceLink extends Model
{
    protected $table = 'wisp_device_links';

    protected $fillable = [
        'source_device_id',
        'target_device_id',
        'source_port_id',
        'target_port_id',
        'link_type',
        'capacity_mbps',
        'distance_km',
        'discovered_via',
        'metadata',
    ];

    protected function casts(): array
    {
        return [
            'source_device_id' => 'integer',
            'target_device_id' => 'integer',
            'source_port_id' => 'integer',
            'target_port_id' => 'integer',
            'capacity_mbps' => 'float',
            'distance_km' => 'float',
            'metadata' => 'array',
        ];
    }
}
