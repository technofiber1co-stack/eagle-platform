/**
 * AMIRA-SYS v28: opt-in staff notifications for EXISTING notification rows.
 * Does not mutate tickets, workflow stages, branch access or fault alerts.
 * Runs only if VAPID / PUSH_ENABLED=true are configured by v27.
 */
import webpush from 'web-push';
import type { Pool } from 'pg';

const ready = () => process.env.PUSH_ENABLED === 'true' &&
  Boolean(process.env.VAPID_SUBJECT && process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

// Mirror /api/notifications visibility exactly. The server, not the browser, decides recipients.
// Do not filter by ticket prefix or a short role allowlist; those excluded valid user notices.
const PICK = `
  SELECT n.id AS notification_id, n.recipient_role, n.ticket_id, n.title, n.body,
    s.id AS subscription_id, s.endpoint, s.p256dh, s.auth
  FROM public.notifications n
  JOIN public.users u ON u.active=1
    AND (
      (
        ((n.recipient_role=u.role OR n.recipient_role='all') AND n.recipient_user_id IS NULL)
        OR n.recipient_user_id=u.id
      )
      AND (u.role='admin' OR EXISTS (
        SELECT 1 FROM public.user_branch_access ba
        WHERE ba.user_id=u.id AND ba.branch_id=n.branch_id
      ))
    )
  JOIN public.amira_push_subscriptions s ON s.user_id=u.id AND s.created_at<=n.created_at
  JOIN public.amira_ticket_push_state state ON state.id=1
  LEFT JOIN public.amira_ticket_push_deliveries d
    ON d.notification_id=n.id AND d.subscription_id=s.id
  WHERE n.id>state.start_notification_id
    AND n.created_at >= now()-interval '24 hours'  -- avoid replaying years of previously excluded notices on first upgrade
    AND (d.notification_id IS NULL OR
      (d.status IN ('retry','sending') AND d.next_attempt_at<=now() AND d.attempts<5))
  ORDER BY n.id ASC,s.id ASC LIMIT 50
`;

export function registerAmiraTicketPush(pool:Pool): void {
  if (!ready()) {
    console.log('AMIRA staff push: inactive (enable VAPID / PUSH_ENABLED first)');
    return;
  }
  // v27 fault sender uses the same VAPID pair; safe to configure both.
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  let running=false;
  async function scan():Promise<void> {
    if (running) return;
    running=true;
    try {
      const {rows}=await pool.query(PICK);
      for (const row of rows) {
        // Claim atomically. A process restart can safely retry after the lease.
        const claim=await pool.query(`
          INSERT INTO public.amira_ticket_push_deliveries
            (subscription_id,notification_id,status,attempts,next_attempt_at)
          VALUES($1,$2,'sending',1,now()+interval '2 minutes')
          ON CONFLICT(subscription_id,notification_id) DO UPDATE SET
            status='sending',attempts=amira_ticket_push_deliveries.attempts+1,
            next_attempt_at=now()+interval '2 minutes'
          WHERE amira_ticket_push_deliveries.status IN ('retry','sending')
            AND amira_ticket_push_deliveries.next_attempt_at<=now()
            AND amira_ticket_push_deliveries.attempts<5
          RETURNING attempts`,[row.subscription_id,row.notification_id]);
        if (!claim.rowCount) continue;
        const tries=Number(claim.rows[0].attempts);
        // Keep lock-screen messages free of private customer names and complaint text.
        const ticket = typeof row.ticket_id === 'string' && /^(TF|IN)-\d{1,12}$/.test(row.ticket_id)
          ? row.ticket_id : null;
        const payload=JSON.stringify({
          title: 'AMIRA-SYS | إشعار جديد',
          body: ticket ? `يوجد إشعار جديد بخصوص الطلب ${ticket}` : 'لديك إشعار جديد يتطلب المتابعة',
          tag: `amira-notification-${row.notification_id}`,
          url: ticket ? `/?ticket=${encodeURIComponent(ticket)}` : '/'
        });
        try {
          await webpush.sendNotification({
            endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}
          },payload,{TTL:3600});
          await pool.query(`UPDATE public.amira_ticket_push_deliveries
            SET status='sent',sent_at=now(),next_attempt_at=NULL,last_error_code=NULL
            WHERE subscription_id=$1 AND notification_id=$2`,[row.subscription_id,row.notification_id]);
        } catch(error:any) {
          const code=Number(error?.statusCode)||0;
          if (code===404 || code===410) {
            await pool.query('DELETE FROM public.amira_push_subscriptions WHERE id=$1',[row.subscription_id]);
          } else {
            const final=tries>=5 || (code>=400 && code<500 && code!==408 && code!==429);
            const pause=Math.min(900,60*Math.pow(2,tries-1));
            await pool.query(`UPDATE public.amira_ticket_push_deliveries
              SET status=$3,next_attempt_at=CASE WHEN $3='retry' THEN now()+($4::text || ' seconds')::interval ELSE NULL END,
                last_error_code=$5
              WHERE subscription_id=$1 AND notification_id=$2`,
              [row.subscription_id,row.notification_id,final?'failed':'retry',pause,code||null]);
            console.error('AMIRA staff push failed:',code || 'network','attempt:',tries);
          }
        }
      }
    } catch(e:any) {
      console.error('AMIRA staff push scan failed:',e?.code || e?.message || 'unknown');
    } finally {running=false;}
  }
  setTimeout(()=>void scan(),12000);
  setInterval(()=>void scan(),20000);
}
