<?php

namespace App\Modules\WispCore\Database\Seeders;

use Illuminate\Database\Seeder;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

class WispRolesSeeder extends Seeder
{
    public const ROLES = [
        'wisp-admin' => [
            'wisp.dashboard.view',
            'wisp.devices.view',
            'wisp.devices.manage',
            'wisp.devices.diagnose',
            'wisp.devices.action',
            'wisp.tech.tree.view',
            'wisp.support.tickets.manage',
            'wisp.users.manage',
        ],
        'wisp-noc' => [
            'wisp.dashboard.view',
            'wisp.devices.view',
            'wisp.devices.manage',
            'wisp.devices.diagnose',
            'wisp.devices.action',
            'wisp.tech.tree.view',
            'wisp.support.tickets.manage',
        ],
        'wisp-support' => [
            'wisp.dashboard.view',
            'wisp.devices.view',
            'wisp.devices.diagnose',
            'wisp.tech.tree.view',
            'wisp.support.tickets.manage',
        ],
        'wisp-field-tech' => [
            'wisp.tech.tree.view',
        ],
    ];

    public function run(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        $allPermissions = collect(self::ROLES)->flatten()->unique();
        foreach ($allPermissions as $perm) {
            Permission::findOrCreate($perm, 'web');
        }

        foreach (self::ROLES as $roleName => $permissions) {
            $role = Role::findOrCreate($roleName, 'web');
            $role->syncPermissions($permissions);
        }
    }
};
