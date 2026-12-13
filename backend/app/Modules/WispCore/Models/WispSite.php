<?php

namespace App\Modules\WispCore\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class WispSite extends Model
{
    protected $table = 'wisp_sites';

    protected $fillable = [
        'location_id',
        'parent_site_id',
        'name',
        'code',
        'site_type',
        'lat',
        'lng',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'location_id' => 'integer',
            'parent_site_id' => 'integer',
        ];
    }

    public function parentSite(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_site_id');
    }

    public function childSites(): HasMany
    {
        return $this->hasMany(self::class, 'parent_site_id');
    }

    public function deviceMeta(): HasMany
    {
        return $this->hasMany(WispDeviceMeta::class, 'site_id');
    }
}
