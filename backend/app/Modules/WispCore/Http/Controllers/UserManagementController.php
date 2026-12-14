<?php

namespace App\Modules\WispCore\Http\Controllers;

use App\Models\User;
use App\Modules\WispCore\Models\WispAuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class UserManagementController extends Controller
{
    public const WISP_ROLES = [
        'wisp-admin',
        'wisp-noc',
        'wisp-support',
        'wisp-field-tech',
    ];

    public function index(Request $request): JsonResponse
    {
        if (! $this->canManageUsers($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $users = User::query()
            ->with('roles')
            ->orderBy('user_id')
            ->get()
            ->map(function (User $u): array {
                $roles = $u->getRoleNames()->values()->all();

                return [
                    'user_id' => $u->user_id,
                    'username' => $u->username,
                    'realname' => $u->realname,
                    'email' => $u->email,
                    'enabled' => (bool) $u->enabled,
                    'roles' => $roles,
                    'primary_role' => $this->resolvePrimaryRole($roles),
                    'created_at' => $u->created_at?->toIso8601String(),
                ];
            });

        return response()->json([
            'users' => $users,
            'available_roles' => self::WISP_ROLES,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->canManageUsers($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'username' => ['required', 'string', 'max:64', 'unique:users,username'],
            'realname' => ['required', 'string', 'max:64'],
            'email' => ['nullable', 'email', 'max:64'],
            'password' => ['required', 'string', 'min:6', 'max:128'],
            'role' => ['required', 'in:' . implode(',', self::WISP_ROLES)],
            'enabled' => ['sometimes', 'boolean'],
        ]);

        $user = new User([
            'username' => trim($validated['username']),
            'realname' => trim($validated['realname']),
            'email' => $validated['email'] ?? '',
            'descr' => 'VortexOps user',
            'auth_type' => 'mysql',
            'can_modify_passwd' => 1,
            'enabled' => (bool) ($validated['enabled'] ?? true),
        ]);
        $user->setPassword($validated['password']);
        $user->save();
        $user->syncRoles([$validated['role']]);

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: null,
            action: 'users.created',
            payload: ['created_user_id' => $user->user_id, 'username' => $user->username, 'role' => $validated['role']],
            result: 'success',
            request: $request,
        );

        return response()->json([
            'user' => [
                'user_id' => $user->user_id,
                'username' => $user->username,
                'realname' => $user->realname,
                'email' => $user->email,
                'enabled' => (bool) $user->enabled,
                'roles' => [$validated['role']],
                'primary_role' => $validated['role'],
            ],
        ], 201);
    }

    public function update(Request $request, int $userId): JsonResponse
    {
        if (! $this->canManageUsers($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $target = User::query()->findOrFail($userId);

        $validated = $request->validate([
            'realname' => ['sometimes', 'string', 'max:64'],
            'email' => ['nullable', 'email', 'max:64'],
            'password' => ['nullable', 'string', 'min:6', 'max:128'],
            'role' => ['sometimes', 'in:' . implode(',', self::WISP_ROLES)],
            'enabled' => ['sometimes', 'boolean'],
        ]);

        if ((int) $request->user()?->user_id === $userId && isset($validated['enabled']) && ! $validated['enabled']) {
            return response()->json(['message' => 'Cannot disable your own active account.'], 422);
        }

        if (isset($validated['realname'])) {
            $target->realname = trim($validated['realname']);
        }
        if (array_key_exists('email', $validated)) {
            $target->email = (string) ($validated['email'] ?? '');
        }
        if (isset($validated['enabled'])) {
            $target->enabled = (bool) $validated['enabled'];
        }
        if (! empty($validated['password'])) {
            $target->setPassword($validated['password']);
        }
        $target->save();

        if (isset($validated['role'])) {
            $target->syncRoles([$validated['role']]);
        }

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: null,
            action: 'users.updated',
            payload: ['target_user_id' => $userId, 'fields' => array_keys($validated)],
            result: 'success',
            request: $request,
        );

        $roles = $target->getRoleNames()->values()->all();

        return response()->json([
            'user' => [
                'user_id' => $target->user_id,
                'username' => $target->username,
                'realname' => $target->realname,
                'email' => $target->email,
                'enabled' => (bool) $target->enabled,
                'roles' => $roles,
                'primary_role' => $this->resolvePrimaryRole($roles),
            ],
        ]);
    }

    public function destroy(Request $request, int $userId): JsonResponse
    {
        if (! $this->canManageUsers($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        if ((int) $request->user()?->user_id === $userId) {
            return response()->json(['message' => 'Cannot delete your own active account.'], 422);
        }

        $target = User::query()->findOrFail($userId);
        $username = $target->username;
        $target->tokens()->delete();
        $target->delete();

        WispAuditLog::record(
            userId: $request->user()?->user_id,
            deviceId: null,
            action: 'users.deleted',
            payload: ['deleted_user_id' => $userId, 'username' => $username],
            result: 'success',
            request: $request,
        );

        return response()->json(['deleted' => true]);
    }

    private function canManageUsers(Request $request): bool
    {
        $user = $request->user();

        return $user && $user->hasAnyRole(['admin', 'wisp-admin']);
    }

    /**
     * @param  array<int, string>  $roles
     */
    private function resolvePrimaryRole(array $roles): string
    {
        foreach (self::WISP_ROLES as $role) {
            if (in_array($role, $roles, true)) {
                return $role;
            }
        }

        return $roles[0] ?? 'wisp-field-tech';
    }
}
