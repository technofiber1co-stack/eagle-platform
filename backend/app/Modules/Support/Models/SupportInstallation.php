<?php

namespace App\Modules\Support\Models;

use Illuminate\Database\Eloquent\Model;

class SupportInstallation extends Model
{
    protected $table = 'support_installations';

    protected $fillable = [
        'install_number',
        'customer_name',
        'phone',
        'package_name',
        'location',
        'technician',
        'status',
        'stage',
        'notes',
        'installation_date',
        'subscriber_username',
        'branch_id',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'installation_date' => 'date',
            'branch_id' => 'integer',
        ];
    }
}
