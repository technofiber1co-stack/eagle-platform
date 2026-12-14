<?php

namespace App\Modules\Support\Http\Controllers;

use App\Modules\Support\Models\SupportTicket;
use App\Modules\Support\Models\SupportTicketComment;
use App\Modules\Support\Models\SupportWorkEvent;
use App\Modules\Support\Models\SupportWorkItem;
use App\Modules\Support\Services\RadiusApiService;
use App\Modules\WispCore\Models\WispAuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

class TicketController extends Controller
{
    public function __construct(private readonly RadiusApiService $radius)
    {
    }

    public function index(Request $request): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $query = SupportTicket::query()->orderByDesc('id');

        if ($stage = $request->query('stage')) {
            $query->where('stage', $stage);
        }
        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }
        if ($branchId = $request->query('branch_id')) {
            $query->where('branch_id', (int) $branchId);
        }
        if ($subscriber = $request->query('subscriber_username')) {
            $query->where('subscriber_username', $subscriber);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $like = '%' . $search . '%';
            $query->where(function ($q) use ($like): void {
                $q->where('ticket_number', 'like', $like)
                    ->orWhere('subject', 'like', $like)
                    ->orWhere('customer_name', 'like', $like)
                    ->orWhere('phone', 'like', $like)
                    ->orWhere('subscriber_username', 'like', $like)
                    ->orWhere('tower', 'like', $like);
            });
        }

        $tickets = $query->limit(150)->get();
        $workItems = SupportWorkItem::query()
            ->whereIn('item_code', $tickets->pluck('ticket_number'))
            ->get()
            ->keyBy('item_code');

        $enriched = $tickets->map(function (SupportTicket $t) use ($workItems): array {
            $arr = $t->toArray();
            $arr['work_item'] = $workItems->get($t->ticket_number);

            return $arr;
        });

        return response()->json([
            'tickets' => $enriched,
            'stages' => SupportTicket::STAGES,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'subject' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'priority' => ['sometimes', 'in:low,medium,high,critical'],
            'category' => ['nullable', 'string', 'max:80'],
            'subscriber_username' => ['nullable', 'string', 'max:128'],
            'customer_name' => ['nullable', 'string', 'max:150'],
            'phone' => ['nullable', 'string', 'max:40'],
            'national_id' => ['nullable', 'string', 'max:64'],
            'package_name' => ['nullable', 'string', 'max:80'],
            'speed' => ['nullable', 'string', 'max:40'],
            'tower' => ['nullable', 'string', 'max:120'],
            'location' => ['nullable', 'string', 'max:180'],
            'received_from' => ['nullable', 'string', 'max:80'],
            'technician' => ['nullable', 'string', 'max:120'],
            'device_id' => ['nullable', 'integer', 'exists:devices,device_id'],
            'site_id' => ['nullable', 'integer', 'exists:wisp_sites,id'],
            'branch_id' => ['nullable', 'integer', 'exists:support_branches,id'],
            'stage' => ['sometimes', 'in:programming,customer,installation_manager,field,review,archived'],
        ]);

        $user = $request->user();
        $nextId = ((int) DB::table('support_tickets')->max('id')) + 1;
        $ticketNumber = 'TF-' . str_pad((string) $nextId, 4, '0', STR_PAD_LEFT);

        $ticket = SupportTicket::create([
            ...$validated,
            'ticket_number' => $ticketNumber,
            'status' => 'open',
            'stage' => $validated['stage'] ?? 'programming',
            'created_by' => $user?->user_id,
        ]);

        SupportWorkItem::create([
            'item_code' => $ticket->ticket_number,
            'branch_id' => $ticket->branch_id,
            'stage' => $ticket->stage,
            'recipient_role' => $this->stageToRole($ticket->stage),
            'cycle' => 1,
            'state' => 'pending',
        ]);

        WispAuditLog::record($user?->user_id, $ticket->device_id, 'support.ticket.created', [
            'ticket_number' => $ticket->ticket_number,
            'subscriber_username' => $ticket->subscriber_username,
        ], 'success', $request);

        return response()->json(['ticket' => $ticket], 201);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $ticket = SupportTicket::query()->with('comments')->findOrFail($id);
        $workItem = SupportWorkItem::query()->where('item_code', $ticket->ticket_number)->first();
        $workEvents = SupportWorkEvent::query()
            ->where('item_code', $ticket->ticket_number)
            ->orderByDesc('id')
            ->limit(30)
            ->get();

        $radiusSessions = $ticket->subscriber_username
            ? $this->radius->getSessionDiagnostics($ticket->subscriber_username)
            : null;

        return response()->json([
            'ticket' => $ticket,
            'work_item' => $workItem,
            'work_events' => $workEvents,
            'radius_sessions' => $radiusSessions,
        ]);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $ticket = SupportTicket::query()->findOrFail($id);
        $user = $request->user();

        $activeLock = DB::table('support_ticket_locks')
            ->where('ticket_id', $id)
            ->where('expires_at', '>', now())
            ->first();

        if ($activeLock && (int) $activeLock->user_id !== (int) $user?->user_id) {
            return response()->json([
                'message' => "Ticket is currently locked by {$activeLock->user_name}.",
            ], 409);
        }

        $validated = $request->validate([
            'status' => ['sometimes', 'in:open,in_progress,waiting_customer,resolved,closed'],
            'stage' => ['sometimes', 'in:programming,customer,installation_manager,field,review,archived'],
            'priority' => ['sometimes', 'in:low,medium,high,critical'],
            'result' => ['sometimes', 'string', 'max:120'],
            'diagnosis' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
            'technician' => ['nullable', 'string', 'max:120'],
            'subscriber_username' => ['nullable', 'string', 'max:128'],
            'device_id' => ['nullable', 'integer', 'exists:devices,device_id'],
            'dish_photo' => ['nullable', 'string'],
            'speed_photo' => ['nullable', 'string'],
        ]);

        $stageChanged = isset($validated['stage']) && $validated['stage'] !== $ticket->stage;

        if (($validated['status'] ?? null) === 'resolved' && ! $ticket->resolved_at) {
            $validated['resolved_at'] = now();
        }

        $ticket->update($validated);

        if ($stageChanged) {
            $work = SupportWorkItem::query()->where('item_code', $ticket->ticket_number)->first();
            if ($work) {
                $work->update([
                    'stage' => $ticket->stage,
                    'recipient_role' => $this->stageToRole($ticket->stage),
                    'cycle' => $work->cycle + 1,
                    'state' => 'pending',
                    'received_at' => null,
                    'started_at' => null,
                    'completed_at' => null,
                ]);
            }
        }

        return response()->json(['ticket' => $ticket->fresh()]);
    }

    public function addComment(Request $request, int $id): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        SupportTicket::query()->findOrFail($id);
        $validated = $request->validate([
            'body' => ['required', 'string'],
            'is_internal' => ['sometimes', 'boolean'],
        ]);

        $comment = SupportTicketComment::create([
            'ticket_id' => $id,
            'user_id' => $request->user()?->user_id,
            'is_internal' => (bool) ($validated['is_internal'] ?? false),
            'body' => $validated['body'],
        ]);

        return response()->json(['comment' => $comment], 201);
    }

    public function lock(Request $request, int $id): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $user = $request->user();
        DB::table('support_ticket_locks')->updateOrInsert(
            ['ticket_id' => $id],
            [
                'user_id' => $user?->user_id,
                'user_name' => $user?->realname ?: $user?->username,
                'expires_at' => now()->addMinutes(5),
            ]
        );

        return response()->json(['locked' => true]);
    }

    public function unlock(Request $request, int $id): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        DB::table('support_ticket_locks')
            ->where('ticket_id', $id)
            ->where('user_id', $request->user()?->user_id)
            ->delete();

        return response()->json(['locked' => false]);
    }

    public function acknowledgeWork(Request $request, string $itemCode): JsonResponse
    {
        if (! $this->canAccess($request)) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $validated = $request->validate([
            'event_type' => ['required', 'in:received,started,completed'],
            'detail' => ['nullable', 'string', 'max:500'],
        ]);

        $work = SupportWorkItem::query()->where('item_code', $itemCode)->first();
        if (! $work) {
            if (str_starts_with($itemCode, 'TF-')) {
                $ticket = SupportTicket::query()->where('ticket_number', $itemCode)->firstOrFail();
                $work = SupportWorkItem::create([
                    'item_code' => $ticket->ticket_number,
                    'branch_id' => $ticket->branch_id,
                    'stage' => $ticket->stage ?: 'programming',
                    'recipient_role' => $this->stageToRole($ticket->stage ?: 'programming'),
                    'cycle' => 1,
                    'state' => 'pending',
                ]);
            } elseif (str_starts_with($itemCode, 'IN-')) {
                $install = \App\Modules\Support\Models\SupportInstallation::query()->where('install_number', $itemCode)->firstOrFail();
                $work = SupportWorkItem::create([
                    'item_code' => $install->install_number,
                    'branch_id' => $install->branch_id,
                    'stage' => $install->stage ?: 'programming',
                    'recipient_role' => $this->stageToRole($install->stage ?: 'programming'),
                    'cycle' => 1,
                    'state' => 'pending',
                ]);
            } else {
                abort(404, 'Work item not found.');
            }
        }
        $user = $request->user();

        $nextState = match ($validated['event_type']) {
            'received' => 'received',
            'started' => 'working',
            'completed' => 'completed',
        };

        $work->update([
            'state' => $nextState,
            'assigned_user_id' => $user?->user_id,
            'assigned_name' => $user?->realname ?: $user?->username,
            ...($validated['event_type'] === 'received' ? ['received_at' => now()] : []),
            ...($validated['event_type'] === 'started' ? ['started_at' => now()] : []),
            ...($validated['event_type'] === 'completed' ? ['completed_at' => now()] : []),
        ]);

        $event = SupportWorkEvent::create([
            'item_code' => $itemCode,
            'cycle' => $work->cycle,
            'event_type' => $validated['event_type'],
            'stage' => $work->stage,
            'actor_user_id' => $user?->user_id,
            'actor_name' => $user?->realname ?: ($user?->username ?? 'system'),
            'detail' => $validated['detail'] ?? '',
            'created_at' => now(),
        ]);

        return response()->json(['work_item' => $work->fresh(), 'event' => $event]);
    }

    private function stageToRole(string $stage): string
    {
        return match ($stage) {
            'programming' => 'wisp-noc',
            'field' => 'wisp-field-tech',
            default => 'wisp-support',
        };
    }

    private function canAccess(Request $request): bool
    {
        $user = $request->user();

        return $user && ($user->can('wisp.support.tickets.manage') || $user->hasAnyRole(['admin', 'wisp-admin', 'wisp-noc', 'wisp-support']));
    }
}
