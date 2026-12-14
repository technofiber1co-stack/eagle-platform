<?php

namespace App\Modules\WispCore\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;

class WispAuditLog extends Model
{
    public $timestamps = false;

    protected $table = 'wisp_audit_logs';

    protected $fillable = [
        'user_id',
        'device_id',
        'action',
        'payload',
        'result',
        'ip_address',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'created_at' => 'datetime',
        ];
    }

    public static function record(
        ?int $userId,
        ?int $deviceId,
        string $action,
        array $payload = [],
        string $result = 'success',
        ?Request $request = null,
    ): self {
        return self::create([
            'user_id' => $userId,
            'device_id' => $deviceId,
            'action' => $action,
            'payload' => $payload,
            'result' => $result,
            'ip_address' => $request?->ip(),
            'created_at' => now(),
        ]);
    }
}
