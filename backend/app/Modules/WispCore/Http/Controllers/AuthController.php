<?php

namespace App\Modules\WispCore\Http\Controllers;

use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Hash;

class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'username' => ['required', 'string', 'max:128'],
            'password' => ['required', 'string'],
            'device_name' => ['nullable', 'string', 'max:64'],
        ]);

        /** @var User|null $user */
        $user = User::query()
            ->where('username', $validated['username'])
            ->where('enabled', 1)
            ->first();

        if (! $user || ! $user->password || ! Hash::check($validated['password'], $user->password)) {
            return response()->json([
                'message' => 'Invalid credentials or disabled account.',
            ], 401);
        }

        $tokenName = $validated['device_name'] ?? 'wisp-web-pwa';
        $token = $user->createToken($tokenName)->plainTextToken;

        return response()->json([
            'token' => $token,
            'token_type' => 'Bearer',
            'user' => $this->formatUser($user),
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        return response()->json([
            'user' => $this->formatUser($user),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $token = $request->user()?->currentAccessToken();
        if ($token && method_exists($token, 'delete')) {
            $token->delete();
        }

        return response()->json(['message' => 'Logged out']);
    }

    private function formatUser(User $user): array
    {
        $roles = $user->getRoleNames()->values()->all();
        $primaryRole = $this->resolvePrimaryRole($roles);

        return [
            'id' => $user->user_id,
            'username' => $user->username,
            'realname' => $user->realname ?: $user->username,
            'email' => $user->email,
            'roles' => $roles,
            'primary_role' => $primaryRole,
            'permissions' => $user->getAllPermissions()->pluck('name')->values()->all(),
        ];
    }

    /**
     * Map both WISP roles and legacy LibreNMS roles to a primary UI persona.
     *
     * @param  array<int, string>  $roles
     */
    private function resolvePrimaryRole(array $roles): string
    {
        foreach (['wisp-admin', 'admin', 'wisp-noc', 'wisp-support', 'wisp-field-tech'] as $candidate) {
            if (in_array($candidate, $roles, true)) {
                return match ($candidate) {
                    'admin' => 'wisp-admin',
                    default => $candidate,
                };
            }
        }

        if (in_array('global-read', $roles, true)) {
            return 'wisp-noc';
        }

        return 'wisp-field-tech';
    }
}
