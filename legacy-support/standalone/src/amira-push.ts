import webpush from 'web-push';
import type { Express, Request, Response } from 'express';
import type { Pool } from 'pg';

// Independent opt-in push infrastructure. NEVER writes maintenance tickets.
// Requires HTTPS, VAPID keys, and PUSH_ENABLED=true to send.
const pushReady = () => process.env.PUSH_ENABLED === 'true' &&
  Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
const validEndpoint = (value: unknown) => typeof value === 'string' && value.length < 2048 &&
  /^https:\/\//.test(value) && !/^https:\/\/(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(value);

async function userFor(req: Request, pool: Pool): Promise<{id:number; role:string; branch_id:number|null}|null> {
  const cookie = req.headers.cookie || '';
  const match = cookie.split(';').map(x => x.trim()).find(x => x.startsWith('tf_session='));
  const token = match?.slice('tf_session='.length) || '';
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const {rows} = await pool.query(`SELECT u.id,u.role,u.branch_id FROM public.sessions s
    JOIN public.users u ON u.id=s.user_id
    WHERE s.id=$1 AND s.expires_at > now() AND u.active=1 LIMIT 1`, [token]);
  return rows[0] || null;
}
async function canPush(pool: Pool, user: {id:number;role:string}) {
  if (user.role === 'admin') return true;
  const {rowCount} = await pool.query(`SELECT 1 FROM public.amira_fault_access
    WHERE can_push=true AND can_view=true AND (user_id=$1 OR (user_id IS NULL AND role=$2)) LIMIT 1`, [user.id,user.role]);
  return Boolean(rowCount);
}
function input(req: Request): any {
  try {return JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '{}');}
  catch {return null;}
}
function sameOrigin(req: Request): boolean {
  // Reject cross-site subscription changes. Reverse proxy must pass Host / X-Forwarded-Proto correctly.
  const origin = req.get('origin');
  if (!origin) return false;
  try {return new URL(origin).host === req.get('host') && new URL(origin).protocol === (req.secure ? 'https:' : 'http:');}
  catch {return false;}
}
// AMIRA-PUSH-V27 origin bridge:
// On Pages, HTTPS ends at Cloudflare. VPC -> local Nginx -> Express uses HTTP.
// Restrict the exception to this Pages project AND the local Nginx -> Express hop.
function trustedPushOrigin(req: Request): boolean {
  if (req.secure && sameOrigin(req)) return true;
  const origin = req.get('origin');
  const publicOrigin = process.env.AMIRA_PUBLIC_ORIGIN;
  if (!origin || !publicOrigin) return false;
  try {
    const supplied = new URL(origin);
    const configured = new URL(publicOrigin);
    if (supplied.protocol !== 'https:' || configured.protocol !== 'https:') return false;
    const isOfficial = supplied.host === configured.host;
    const prefix = supplied.hostname.endsWith('.' + configured.hostname) ?
      supplied.hostname.slice(0, -(configured.hostname.length + 1)) : '';
    const isPreview = /^[a-z0-9-]+$/i.test(prefix) && supplied.port === '';
    if (!(isOfficial || isPreview)) return false;
    return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '');
  } catch { return false; }
}

export function registerAmiraPush(app: Express, pool: Pool) {
  const router = '/api/amira-push';
  app.get(`${router}/status`, async (req:Request,res:Response) => {
    const u=await userFor(req,pool); if(!u) return res.status(401).json({error:'يلزم تسجيل الدخول'});
    const allowed=true; // v28: active staff can opt in to ticket Push; fault alerts still require canPush().
    res.set('Cache-Control','no-store').json({enabled:pushReady(),allowed,
      secureRequired:true, publicKey:pushReady() && allowed ? process.env.VAPID_PUBLIC_KEY : null});
  });
  app.post(`${router}/subscribe`, async (req:Request,res:Response) => {
    if(!trustedPushOrigin(req)) return res.status(403).json({error:'HTTPS ونفس المصدر مطلوبان'});
    const u=await userFor(req,pool); if(!u) return res.status(401).json({error:'يلزم تسجيل الدخول'});
    if(!pushReady()) return res.status(403).json({error:'الإشعارات غير مفعلة أو غير مسموحة'});
    const b=input(req), endpoint=b?.endpoint, keys=b?.keys;
    if(!validEndpoint(endpoint) || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string' ||
      keys.p256dh.length > 256 || keys.auth.length > 256 || !keys.p256dh || !keys.auth) return res.status(400).json({error:'اشتراك غير صالح'});
    // Prevent a subscription endpoint silently being re-assigned to another user.
    const r=await pool.query(`INSERT INTO public.amira_push_subscriptions(user_id,endpoint,p256dh,auth)
      VALUES($1,$2,$3,$4)
      ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth,updated_at=now()
      WHERE amira_push_subscriptions.user_id=excluded.user_id RETURNING id`,[u.id,endpoint,keys.p256dh,keys.auth]);
    if(!r.rowCount) return res.status(409).json({error:'هذا الاشتراك مربوط بحساب آخر'});
    res.set('Cache-Control','no-store').json({ok:true});
  });
  app.post(`${router}/unsubscribe`, async (req:Request,res:Response) => {
    if(!trustedPushOrigin(req)) return res.status(403).json({error:'HTTPS ونفس المصدر مطلوبان'});
    const u=await userFor(req,pool); if(!u) return res.status(401).json({error:'يلزم تسجيل الدخول'});
    const b=input(req);
    if(!validEndpoint(b?.endpoint)) return res.status(400).json({error:'اشتراك غير صالح'});
    await pool.query('DELETE FROM public.amira_push_subscriptions WHERE user_id=$1 AND endpoint=$2',[u.id,b.endpoint]);
    res.json({ok:true});
  });
  // AMIRA-PUSH-V27 opt-in test: sends only to CURRENT user's own subscriptions.
  // It does not create/modify tickets or fault alerts. Rate-limited per process.
  const lastTestByUser = new Map<number, number>();
  app.post(`${router}/test`, async (req:Request,res:Response) => {
    res.set('Cache-Control', 'no-store');
    if (!trustedPushOrigin(req)) return res.status(403).json({error:'المصدر الآمن مطلوب'});
    const u=await userFor(req,pool);
    if (!u) return res.status(401).json({error:'يلزم تسجيل الدخول'});
    if(!pushReady()) return res.status(403).json({error:'الإشعارات غير مفعلة أو غير مسموحة'});
    const now=Date.now();
    if (now-(lastTestByUser.get(u.id)||0)<60000) return res.status(429).json({error:'انتظر دقيقة قبل إعادة الاختبار'});
    const {rows}=await pool.query(`SELECT endpoint,p256dh,auth FROM public.amira_push_subscriptions WHERE user_id=$1 LIMIT 10`,[u.id]);
    if (!rows.length) return res.status(409).json({error:'فعّل إشعارات هذا الجهاز أولاً'});
    lastTestByUser.set(u.id,now);
    let sent=0,failed=0;
    for (const sub of rows) {
      try {
        await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},JSON.stringify({
          title:'AMIRA-SYS | اختبار الإشعارات',body:'هذا إشعار تجريبي للتأكد من عمل التنبيهات على جهازك.',
          tag:'amira-push-test',url:'/'
        }),{TTL:120});
        sent++;
      } catch (e:any) {
        failed++;
        if(e?.statusCode===404 || e?.statusCode===410)
          await pool.query('DELETE FROM public.amira_push_subscriptions WHERE user_id=$1 AND endpoint=$2',[u.id,sub.endpoint]);
        console.error('AMIRA push test delivery failed',e?.statusCode || e?.message);
      }
    }
    return res.status(sent?200:502).json({ok:sent>0,sent,failed,...(!sent?{error:'فشل إرسال إشعار الاختبار. راجع سجل الخدمة.'}:{})});
  });

  // Intentional: sender disabled until operator opts in with secure domain, VAPID, and user subscribes.
  if (!pushReady()) {console.log('AMIRA push: STAGED (disabled; needs HTTPS/VAPID/opt-in)');return;}
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!,process.env.VAPID_PUBLIC_KEY!,process.env.VAPID_PRIVATE_KEY!);
  let working=false;
  async function sendPending() {
    if(working) return; working=true;
    try {
      // Alert observations are committed by the existing monitor; never alter its lifecycle.
      const {rows} = await pool.query(`SELECT s.id AS subscription_id,s.endpoint,s.p256dh,s.auth,
        a.id AS alert_id,a.category,a.tower,a.category_label,a.notice_count,a.last_notified_at
        FROM public.amira_push_subscriptions s
        JOIN public.users u ON u.id=s.user_id AND u.active=1
        JOIN public.amira_fault_alerts a ON a.active=true
          AND a.last_notified_at >= s.created_at
          AND a.last_notified_at >= now()-interval '35 minutes'
          AND (u.role='admin' OR a.branch_id=u.branch_id OR EXISTS (
            SELECT 1 FROM public.user_branch_access ba WHERE ba.user_id=u.id AND ba.branch_id=a.branch_id))
        WHERE (u.role='admin' OR EXISTS (
          SELECT 1 FROM public.amira_fault_access fa
          WHERE fa.can_push=true AND fa.can_view=true AND
            (fa.user_id=u.id OR (fa.user_id IS NULL AND fa.role=u.role))))
        AND NOT EXISTS (SELECT 1 FROM public.amira_push_deliveries d WHERE d.subscription_id=s.id
          AND d.alert_id=a.id AND d.notice_count=a.notice_count AND (d.status='sent' OR d.status='sending' OR d.attempt_count>=5 OR d.next_attempt_at>now()))
        ORDER BY a.last_notified_at DESC LIMIT 60`);
      for(const r of rows) {
        const claim=await pool.query(`INSERT INTO public.amira_push_deliveries(subscription_id,alert_id,notice_count,status,attempt_count,next_attempt_at)
          VALUES($1,$2,$3,'sending',1,now()+interval '2 minutes')
          ON CONFLICT (subscription_id,alert_id,notice_count) DO UPDATE
          SET status='sending',attempt_count=amira_push_deliveries.attempt_count+1,
              next_attempt_at=now()+interval '2 minutes'
          WHERE amira_push_deliveries.status IN ('pending','sending')
            AND amira_push_deliveries.next_attempt_at<=now()
            AND amira_push_deliveries.attempt_count<5
          RETURNING subscription_id`,[r.subscription_id,r.alert_id,r.notice_count]);
        if(!claim.rowCount) continue;
        const advice=r.category==='outage'?'يرجى التأكد من أن المرسل يعمل.':
          r.category==='speed'?'يرجى التأكد من كبل المرسل والتردد.':'';
        try {
          await webpush.sendNotification({endpoint:r.endpoint,keys:{p256dh:r.p256dh,auth:r.auth}}, JSON.stringify({
            title:'AMIRA-SYS | مراقبة الأعطال',
            body:`${r.category_label} — ${r.tower}${advice ? '\n'+advice : ''}`,
            tag:`amira-fault-${r.alert_id}-${r.notice_count}`,url:'/'
          }),{TTL:300});
          await pool.query(`UPDATE public.amira_push_deliveries SET status='sent',sent_at=now() WHERE subscription_id=$1 AND alert_id=$2 AND notice_count=$3`,[r.subscription_id,r.alert_id,r.notice_count]);
        } catch(e:any) {
          if(e?.statusCode===404 || e?.statusCode===410) {
            await pool.query('DELETE FROM public.amira_push_subscriptions WHERE id=$1',[r.subscription_id]);
          } else {
            console.error('AMIRA push send failed',e?.statusCode||e?.message);
            await pool.query(`UPDATE public.amira_push_deliveries SET status='pending',
              next_attempt_at=now()+make_interval(mins=>LEAST(30, GREATEST(2,attempt_count*3)))
              WHERE subscription_id=$1 AND alert_id=$2 AND notice_count=$3`,[r.subscription_id,r.alert_id,r.notice_count]);
          }
        }
      }
    } catch(e) {console.error('AMIRA push scan failed',e);} finally {working=false;}
  }
  setTimeout(()=>void sendPending(),15000);
  setInterval(()=>void sendPending(),30000);
}
