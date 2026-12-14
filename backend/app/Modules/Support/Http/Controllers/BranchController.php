<?php

namespace App\Modules\Support\Http\Controllers;

use App\Modules\Support\Models\SupportBranch;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class BranchController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'branches' => SupportBranch::query()->where('active', true)->orderBy('name')->get(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        if (! $user || ! $user->hasAnyRole(['admin', 'wisp-admin'])) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120', 'unique:support_branches,name'],
        ]);

        $branch = SupportBranch::create(['name' => $validated['name'], 'active' => true]);

        return response()->json(['branch' => $branch], 201);
    }
}
