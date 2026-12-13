<?php

namespace App\Modules\WispCore\Models;

use App\Models\Device;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class WispDeviceMeta extends Model
{
    protected $table = 'wisp_device_meta';

    protected $fillable = [
        'device_id',
        'site_id',
        'parent_device_id',
        'device_role',
        'critical_tier',
        'vendor_api_type',
        'vendor_api_config',
        'last_reachable_at',
    ];

    protected $hidden = [
        'vendor_api_config',
    ];

    protected function casts(): array
    {
        return [
            'device_id' => 'integer',
            'site_id' => 'integer',
            'parent_device_id' => 'integer',
            'critical_tier' => 'boolean',
            'vendor_api_config' => 'encrypted:array',
            'last_reachable_at' => 'datetime',
        ];
    }

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class, 'device_id', 'device_id');
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(WispSite::class, 'site_id');
    }

    public function parentDevice(): BelongsTo
    {
        return $this->belongsTo(Device::class, 'parent_device_id', 'device_id');
    }
}
