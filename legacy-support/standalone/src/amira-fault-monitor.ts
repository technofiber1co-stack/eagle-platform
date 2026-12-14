import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { Pool, PoolClient } from 'pg';

// AMIRA-SYS: advisory-only alerts. Existing tickets are NEVER updated.
const MIN_COUNT = 3;
const WINDOW_MINS = 30;
const COOLDOWN_MINS = 30;
const LOCK_ID = 8731049;
const toKey = (value: unknown) => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');

export function classify(value: unknown): string | null {
  const s = toKey(value).replace(/[\u064b-\u065f]/g, '');
  const patterns = {
    outage: /انقطاع|مقطوع|لا\s*يوجد\s*(?:انترنت|إنترنت)|انترنت غير موجود|فصل الانترنت|بدون انترنت|no internet|offline|disconnect/,
    signal: /ضعف اشارة|ضعف إشارة|اشارة ضعيفة|إشارة ضعيفة|signal|rssi/,
    speed: /ضعف\s*(?:ال)?(?:انترنت|إنترنت|الإنترنت|الانترنت|سرعة)|بطء|بطيء|سرعة ضعيفة|slow speed|slow internet/,
    intermittent: /تقطع|تقطّع|متقطع|unstable|intermittent/,
  };
  const matched = Object.entries(patterns).filter(([, pattern]) => pattern.test(s));
  // Do not assume one root cause for a complaint that matches multiple categories.
  return matched.length === 1 ? matched[0][0] : null;
}

const names: Record<string, string> = {
  outage: 'احتمال انقطاع إنترنت مشترك', signal: 'احتمال مشكلة إشارة',
  speed: 'احتمال ضعف سرعة مشترك', intermittent: 'احتمال تقطّع مشترك',
};

function subscriber(row: any): string | null {
  // Prefer the same stable identifier across forms where national ID is optional.
  // Never include raw identifiers in alert records.
  const phone = digits(row.phone);
  if (phone.length >= 7 && !/^(\d)\1+$/.test(phone)) return `p:${phone}`;
  const nid = digits(row.national_id);
  return nid.length >= 8 && !/^(\d)\1+$/.test(nid) ? `n:${nid}` : null;
}

// AMIRA-FAULT-EXACT-TICKETS-V6: each stored ticket counts once; no subscriber ID checks.
// Matching key = branch + exact selected subject (normalized spacing/case) + tower.
// A separate branch prevents disclosures between branches.
async function scan(pool: Pool): Promise<void> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    const lock = await client.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [LOCK_ID]);
    if (!lock.rows[0].locked) { await client.query('ROLLBACK'); return; }
    const { rows } = await client.query(`
      SELECT id, branch_id, tower, subject, created_at
      FROM public.tickets
      WHERE created_at >= now() - interval '30 minutes'
        AND created_at <= now()
        AND nullif(btrim(tower),'') IS NOT NULL
        AND nullif(btrim(subject),'') IS NOT NULL
        
    `);
    const groups = new Map<string, {branch:number|null,tower:string,subject:string,type:string,dates:number[],tickets:Set<string>}>();
    for (const row of rows) {
      const towerKey = toKey(row.tower);
      const subjectKey = toKey(row.subject);
      if (!towerKey || !subjectKey) continue;
      const branch = row.branch_id == null ? null : Number(row.branch_id);
      const key = crypto.createHash('sha256').update(JSON.stringify([branch,towerKey,subjectKey])).digest('hex');
      const type = classify(row.subject) || 'other';
      const group = groups.get(key) || {
        branch, tower:String(row.tower).trim(), subject:String(row.subject).trim(),
        type, dates:[], tickets:new Set<string>()
      };
      const ticketId = String(row.id);
      if (!group.tickets.has(ticketId)) {
        group.tickets.add(ticketId);
        const timestamp = new Date(row.created_at).getTime();
        if (Number.isFinite(timestamp)) group.dates.push(timestamp);
      }
      groups.set(key,group);
    }
    const qualifying = new Set<string>();
    for (const [key, group] of groups) {
      const total = group.tickets.size;
      if (total < MIN_COUNT) continue;
      qualifying.add(key);
      // Any 3 requests inside a five-minute sliding interval: rapid cluster.
      const times=group.dates.sort((x,y)=>x-y);
      let rapid=false;
      for (let i=2;i<times.length;i++) {
        if (times[i]-times[i-2] <= 5*60*1000) { rapid=true; break; }
      }
      const labelBase = names[group.type] || 'احتمال شكاوى متطابقة';
      const label = `${rapid ? 'تزايد سريع للشكاوى — ' : ''}${labelBase} — ${group.subject}`;
      const found = await client.query('SELECT id,last_notified_at FROM amira_fault_alerts WHERE alert_key=$1 AND active=true FOR UPDATE', [key]);
      if (!found.rowCount) {
        await client.query(`INSERT INTO amira_fault_alerts(alert_key,branch_id,tower,category,category_label,complaints,last_notified_at)
          VALUES($1,$2,$3,$4,$5,$6,now())`, [key,group.branch,group.tower,group.type,label,total]);
      } else {
        await client.query(`UPDATE amira_fault_alerts
          SET complaints=$2, category_label=$3, last_seen_at=now(), last_notified_at=CASE
            WHEN last_notified_at <= now()-interval '30 minutes' THEN now() ELSE last_notified_at END,
            notice_count=notice_count + CASE WHEN last_notified_at <= now()-interval '30 minutes' THEN 1 ELSE 0 END
          WHERE id=$1`, [found.rows[0].id,total,label]);
      }
    }
    const existing = await client.query('SELECT id,alert_key FROM amira_fault_alerts WHERE active=true FOR UPDATE');
    for (const item of existing.rows) {
      if (!qualifying.has(item.alert_key)) {
        await client.query('UPDATE amira_fault_alerts SET active=false,archived_at=now() WHERE id=$1', [item.id]);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

function session(req: Request): string | null {
  const cookie = req.headers.cookie || '';
  const part = cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith('tf_session='));
  return part ? part.slice('tf_session='.length) : null;
}
async function authorized(req: Request, pool: Pool): Promise<{id:number,role:string,branch_id:number|null,isAdmin:boolean}|null> {
  const token = session(req);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const { rows } = await pool.query(`SELECT u.id,u.role,u.branch_id
    FROM public.sessions s JOIN public.users u ON u.id=s.user_id
    WHERE s.id=$1 AND s.expires_at > now() AND u.active=1 LIMIT 1`,[token]);
  if (!rows.length) return null;
  const u = rows[0];
  const isAdmin = u.role === 'admin';
  if (isAdmin) return {id:u.id,role:u.role,branch_id:u.branch_id,isAdmin};
  const { rows:grants } = await pool.query(`SELECT 1 FROM amira_fault_access
    WHERE can_view=true AND ((user_id=$1) OR (user_id IS NULL AND role=$2)) LIMIT 1`, [u.id,u.role]);
  return grants.length ? {id:u.id,role:u.role,branch_id:u.branch_id,isAdmin:false} : null;
}
export function registerAmiraFaultMonitoring(app: Express, pool: Pool) {
  app.get('/api/amira-faults', async (req:Request,res:Response) => {
    try {
      const user=await authorized(req,pool);
      if (!user) {res.status(403).json({error:'غير مصرح بمشاهدة تنبيهات الأعطال'});return;}
      const args:any[]=[];
      let restriction='';
      if (!user.isAdmin) {
        args.push(user.id, user.branch_id);
        restriction=`AND (a.branch_id = $2 OR a.branch_id IN (SELECT branch_id FROM public.user_branch_access WHERE user_id=$1))`;
      }
      const { rows } = await pool.query(`SELECT a.id,a.tower,a.category,a.category_label,a.complaints,a.active,a.first_seen_at,a.last_seen_at,a.archived_at,
        a.last_notified_at,a.notice_count,a.branch_id
        FROM amira_fault_alerts a WHERE 1=1 ${restriction}
        ORDER BY a.active DESC, a.last_seen_at DESC LIMIT 100`, args);
      res.setHeader('Cache-Control','no-store');
      res.json({alerts: rows, threshold:MIN_COUNT, window_minutes:WINDOW_MINS,cooldown_minutes:COOLDOWN_MINS,
        push_status: (process.env.PUSH_ENABLED === 'true' && Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT)) ? 'configured' : 'not_configured'});
    } catch(e){console.error('faults API',e);res.status(500).json({error:'تعذر قراءة التنبيهات'});}
  });
  app.get('/api/amira-faults/access', async (req:Request,res:Response) => {
    try {
      const user=await authorized(req,pool);
      if (!user?.isAdmin) {res.status(403).json({error:'للمدير فقط'});return;}
      const {rows}=await pool.query('SELECT role,user_id,can_view,can_push FROM amira_fault_access ORDER BY role,user_id NULLS FIRST');
      res.setHeader('Cache-Control','no-store');res.json({access:rows});
    }catch(e){console.error(e);res.status(500).json({error:'تعذر القراءة'});}
  });
  app.put('/api/amira-faults/access', async (req:Request,res:Response) => {
    try {
      const user=await authorized(req,pool);
      if (!user?.isAdmin) {res.status(403).json({error:'للمدير فقط'});return;}
      const data=JSON.parse(Buffer.isBuffer(req.body)?req.body.toString('utf8'):'{}');
      const role=typeof data.role==='string'?data.role.trim():'';
      if (!/^[a-z_]{2,50}$/.test(role) || role==='admin') {res.status(400).json({error:'الدور غير صالح أو مدير النظام'});return;}
      const roleExists=await pool.query('SELECT 1 FROM users WHERE role=$1 LIMIT 1',[role]);
      if(!roleExists.rowCount){res.status(400).json({error:'الدور غير موجود'});return;}
      const view=data.can_view===true;const push=view&&data.can_push===true;
      await pool.query(`INSERT INTO amira_fault_access(role,can_view,can_push) VALUES($1,$2,$3)
        ON CONFLICT(role) WHERE user_id IS NULL DO UPDATE SET can_view=excluded.can_view,can_push=excluded.can_push`,[role,view,push]);
      res.json({ok:true});
    }catch(e){console.error(e);res.status(500).json({error:'تعذر الحفظ'});}
  });
  let scanning=false;
  const perform=async()=>{if(scanning)return;scanning=true;try {await scan(pool);}catch(e){console.error('AMIRA fault monitoring scan failed:',e);}finally{scanning=false;}};
  if (process.env.AMIRA_FAULT_MONITOR_ENABLED === 'true') {
    setTimeout(()=>void perform(),5000);
    setInterval(()=>void perform(),60000);
  } else {
    console.log('AMIRA fault monitor background scan disabled');
  }
}
