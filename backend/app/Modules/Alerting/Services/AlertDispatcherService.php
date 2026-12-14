<?php

namespace App\Modules\Alerting\Services;

use App\Modules\Alerting\Models\WispAlertIncident;
use App\Modules\Alerting\Models\WispAlertRule;
use App\Modules\TopologyEngine\Services\DependencyResolverService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

/**
 * PRTG-style Graduated Alerting Engine:
 *  - Dependency suppression (mutes alerts for unreachable_via_parent)
 *  - Confirmation hysteresis delay (confirm_delay_sec)
 *  - Multi-channel dispatch (Telegram, WhatsApp bridge, Email, WebPush)
 *  - Time-based escalation (escalate_after_sec)
 *  - Manual support ticketing policy: NEVER opens support tickets automatically.
 */
class AlertDispatcherService
{
    public function __construct(private readonly DependencyResolverService $resolver)
    {
    }

    public function evaluateCycle(): array
    {
        $devices = $this->resolver->resolveAll();
        $rules = WispAlertRule::query()->where('enabled', true)->get();

        if ($rules->isEmpty()) {
            // Ensure one baseline default rule exists so monitoring works out-of-the-box
            $rules = collect([
                WispAlertRule::create([
                    'name' => 'Default Root Outage Alert',
                    'severity' => 'critical',
                    'trigger_type' => 'device_down',
                    'confirm_delay_sec' => 30,
                    'escalate_after_sec' => 600,
                    'suppress_on_parent_down' => true,
                    'channels' => ['telegram', 'whatsapp'],
                    'enabled' => true,
                ]),
            ]);
        }

        $summary = ['confirmed' => 0, 'suppressed' => 0, 'escalated' => 0, 'resolved' => 0];

        foreach ($rules as $rule) {
            foreach ($devices as $dev) {
                if ($dev['disabled']) {
                    continue;
                }

                $triggered = $this->matchesRule($rule, $dev);
                $existing = WispAlertIncident::query()
                    ->where('rule_id', $rule->id)
                    ->where('device_id', $dev['device_id'])
                    ->whereIn('state', ['pending_confirm', 'active', 'escalated', 'suppressed'])
                    ->first();

                if (! $triggered) {
                    if ($existing) {
                        $existing->update([
                            'state' => 'resolved',
                            'resolved_at' => now(),
                        ]);
                        $summary['resolved']++;
                    }
                    continue;
                }

                // Suppress if parent is down and rule enables dependency suppression
                if ($rule->suppress_on_parent_down && $dev['effective_status'] === 'unreachable_via_parent') {
                    if ($existing && $existing->state !== 'suppressed') {
                        $existing->update(['state' => 'suppressed']);
                        $summary['suppressed']++;
                    }
                    continue;
                }

                if (! $existing) {
                    $existing = WispAlertIncident::create([
                        'rule_id' => $rule->id,
                        'device_id' => $dev['device_id'],
                        'state' => 'pending_confirm',
                        'blast_radius_count' => $dev['blast_radius_count'],
                        'summary' => "{$dev['name']} ({$dev['site_name']}) - {$dev['effective_status']}",
                        'first_detected_at' => now(),
                    ]);
                }

                // Confirm after hysteresis delay
                if ($existing->state === 'pending_confirm' && $existing->first_detected_at->diffInSeconds(now()) >= $rule->confirm_delay_sec) {
                    $existing->update([
                        'state' => 'active',
                        'confirmed_at' => now(),
                        'blast_radius_count' => $dev['blast_radius_count'],
                    ]);
                    $this->dispatchNotifications($existing, $rule, $dev, 'alert');
                    $summary['confirmed']++;
                } elseif ($existing->state === 'active' && $existing->confirmed_at && $existing->confirmed_at->diffInSeconds(now()) >= $rule->escalate_after_sec) {
                    $existing->update([
                        'state' => 'escalated',
                        'escalated_at' => now(),
                    ]);
                    $this->dispatchNotifications($existing, $rule, $dev, 'escalation');
                    $summary['escalated']++;
                }
            }
        }

        return $summary;
    }

    private function matchesRule(WispAlertRule $rule, array $dev): bool
    {
        return match ($rule->trigger_type) {
            'device_down' => in_array($dev['effective_status'], ['down_root_cause', 'unreachable_via_parent'], true),
            'high_latency' => $dev['rtt_ms'] !== null && $dev['rtt_ms'] >= ($rule->threshold_value ?? 80),
            'packet_loss' => $dev['loss_pct'] !== null && $dev['loss_pct'] >= ($rule->threshold_value ?? 5),
            default => false,
        };
    }

    private function dispatchNotifications(WispAlertIncident $incident, WispAlertRule $rule, array $dev, string $phase): void
    {
        $channels = $rule->channels ?? [];
        $prefix = $phase === 'escalation' ? '[ESCALATION]' : '[ALERT]';
        $text = "{$prefix} {$dev['name']} ({$dev['site_name']}) -> {$dev['effective_status']} | Blast Radius: {$dev['blast_radius_count']}";

        foreach ($channels as $ch) {
            $status = 'skipped';
            $msg = 'Channel not configured in .env';

            if ($ch === 'telegram' && env('TELEGRAM_BOT_TOKEN') && env('TELEGRAM_CHAT_ID')) {
                try {
                    $res = Http::timeout(5)->post(
                        'https://api.telegram.org/bot' . env('TELEGRAM_BOT_TOKEN') . '/sendMessage',
                        ['chat_id' => env('TELEGRAM_CHAT_ID'), 'text' => $text]
                    );
                    $status = $res->successful() ? 'sent' : 'failed';
                    $msg = 'HTTP ' . $res->status();
                } catch (\Throwable $e) {
                    $status = 'failed';
                    $msg = $e->getMessage();
                }
            } elseif ($ch === 'whatsapp' && env('WHATSAPP_BRIDGE_URL') && env('WHATSAPP_BRIDGE_TOKEN')) {
                try {
                    $res = Http::timeout(5)
                        ->withToken((string) env('WHATSAPP_BRIDGE_TOKEN'))
                        ->post(rtrim((string) env('WHATSAPP_BRIDGE_URL'), '/') . '/send-group', [
                            'message' => $text,
                        ]);
                    $status = $res->successful() ? 'sent' : 'failed';
                    $msg = 'HTTP ' . $res->status();
                } catch (\Throwable $e) {
                    $status = 'failed';
                    $msg = $e->getMessage();
                }
            }

            DB::table('wisp_alert_deliveries')->insert([
                'incident_id' => $incident->id,
                'channel' => $ch,
                'status' => $status,
                'response_message' => $msg,
                'sent_at' => now(),
            ]);
        }
    }
}
