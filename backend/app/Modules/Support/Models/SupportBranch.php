<?php

namespace App\Modules\Support\Models;

use Illuminate\Database\Eloquent\Model;

class SupportBranch extends Model
{
    protected $table = 'support_branches';

    protected $fillable = ['name', 'active'];

    protected function casts(): array
    {
        return ['active' => 'boolean'];
    }
}
