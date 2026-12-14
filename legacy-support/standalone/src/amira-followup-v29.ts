/** AMIRA-SYS v29: append-only work acknowledgements, ownership and manager oversight.
 * Existing ticket lifecycle is untouched; a staff click records a declaration of work,
 * not independent proof of physical activity or an automatic stage transition.
 */
import { Router, type Request, type Response } from 'express';
import type { Pool, PoolClient } from 'pg';

type Staff = {id:number;name:string;role:string;branch_id:number|null};
type Work = {item_id:string;branch_id:number|null;stage:string;recipient_role:string;
  assigned_user_id:number|null;assigned_name:string|null;cycle:number;state:string;initial_snapshot:boolean};
const STAGES: Record<string,string> = {
  programming:'الدعم الفني',customer:'خدمة العملاء',installation_manager:'مدير المركبين',
  field:'فني التركيب',review:'المراجعة',archived:'الأرشيف'
};
const EVENTS:Record<string,string>={received:'استلم الطلب',started:'بدأ العمل',completed:'أنهى عمل المرحلة'};
const busyLimits={pending:15,received:30,working:60};
const isManager=(u:Staff)=>u.role==='admin'||u.role==='manager';
const noCache=(res:Response)=>res.set('Cache-Control','private, no-store');
function parseBody(req:Request):Record<string,unknown>{
  if (!req.is('application/json')) throw new Error('يجب إرسال JSON');
  const obj=Buffer.isBuffer(req.body)?JSON.parse(req.body.toString('utf8')):req.body;
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw new Error('صيغة الطلب غير صحيحة');
  return obj;
}
async function auth(req:Request,pool:Pool):Promise<Staff|null>{
  const match=/(?:^|;\s*)tf_session=([a-f0-9]{64})(?:;|$)/i.exec(req.headers.cookie||'');
  if(!match)return null;
  const {rows}=await pool.query<Staff>(`SELECT u.id,u.name,u.role,u.branch_id FROM public.sessions s
    JOIN public.users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at>now() AND u.active=1`,[match[1]]);
  return rows[0]||null;
}
async function branchAccess(db:Pool|PoolClient,u:Staff,branch:number|null):Promise<boolean>{
  if(u.role==='admin')return true;
  if(branch===null)return false;
  const {rowCount}=await db.query('SELECT 1 FROM public.user_branch_access WHERE user_id=$1 AND branch_id=$2',[u.id,branch]);
  return Boolean(rowCount);
}
function csrfOrigin(req:Request):boolean{
  const origin=req.get('origin');
  if(!origin)return false;
  try{
    const u=new URL(origin);
    return u.protocol==='https:' && u.port==='' &&
      (u.hostname==='amira-sys.pages.dev' || /^[a-z0-9-]+\.amira-sys\.pages\.dev$/.test(u.hostname));
  } catch{return false;}
}
async function liveStage(db:Pool|PoolClient,id:string):Promise<string|null>{
  const table=id.startsWith('TF-')?'tickets':id.startsWith('IN-')?'daily_installations':null;
  if(!table)return null;
  const {rows}=await db.query<{stage:string}>(`SELECT stage FROM public.${table} WHERE id=$1`,[id]);
  return rows[0]?.stage || null;
}
function sendError(res:Response,e:unknown){
  console.error('AMIRA followup request:',e instanceof Error?e.message:'unknown');
  if(!res.headersSent)res.status(500).json({error:'تعذر إكمال العملية، لم تتغير مراحل الطلبات'});
}
async function logEvent(db:PoolClient,item:Work,kind:string,actor:Staff,detail:string){
  await db.query(`INSERT INTO public.amira_work_events
    (item_id,cycle,event_type,stage,actor_user_id,actor_name,assignee_user_id,assignee_name,detail)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  [item.item_id,item.cycle,kind,item.stage,actor.id,actor.name,item.assigned_user_id,item.assigned_name,detail]);
}
async function managerNotices(db:PoolClient,item:Work,actor:Staff,kind:string){
  const msg=`${actor.name} ${EVENTS[kind]||kind} — ${item.item_id} — ${STAGES[item.stage]||item.stage}`;
  for(const role of ['admin','manager']){
    await db.query(`INSERT INTO public.notifications(recipient_role,title,body,ticket_id,branch_id)
      VALUES($1,'متابعة الموظف',$2,$3,$4)`,[role,msg,item.item_id,item.branch_id]);
  }
}
async function canAct(db:Pool|PoolClient,u:Staff,item:Work){
  if(!(await branchAccess(db,u,item.branch_id)))return false;
  if(item.assigned_user_id!==null)return item.assigned_user_id===u.id;
  if(item.recipient_role!==u.role)return false;
  if(item.stage==='field'){
    const table=item.item_id.startsWith('TF-')?'tickets':'daily_installations';
    const {rows}=await db.query<{technician:string}>(`SELECT technician FROM public.${table} WHERE id=$1`,[item.item_id]);
    return !!rows[0] && String(rows[0].technician||'').trim()===u.name.trim();
  }
  return true;
}

export function registerAmiraFollowup(app:import('express').Express,pool:Pool):void{
  const router=Router();
  router.use(async(req,res,next)=>{
    noCache(res);
    try{
      const user=await auth(req,pool);
      if(!user)return res.status(401).json({error:'يجب تسجيل الدخول'});
      if(!['GET','HEAD'].includes(req.method)&&!csrfOrigin(req))
        return res.status(403).json({error:'مصدر الطلب غير موثوق'});
      res.locals.staff=user;
      next();
    }catch(e){sendError(res,e);}
  });
  router.get('/items',async(req,res)=>{
    try{
      const u=res.locals.staff as Staff;const manager=isManager(u);
      const {rows}=await pool.query(`SELECT w.*,b.name AS branch_name,
        COALESCE(x.stage,y.stage) AS live_stage
        FROM public.amira_work_items w
        LEFT JOIN public.branches b ON b.id=w.branch_id
        LEFT JOIN public.tickets x ON x.id=w.item_id
        LEFT JOIN public.daily_installations y ON y.id=w.item_id
        WHERE (x.id IS NOT NULL OR y.id IS NOT NULL) AND
        ($1::boolean AND ($2::text='admin' OR EXISTS (
          SELECT 1 FROM public.user_branch_access ba WHERE ba.user_id=$3 AND ba.branch_id=w.branch_id))
         OR NOT $1::boolean AND
          EXISTS(SELECT 1 FROM public.user_branch_access ba WHERE ba.user_id=$3 AND ba.branch_id=w.branch_id)
          AND (w.assigned_user_id=$3 OR (w.assigned_user_id IS NULL AND w.recipient_role=$2)))
        ORDER BY w.updated_at DESC LIMIT 250`,[manager,u.role,u.id]);
      res.json({items:rows,role:u.role,is_manager:manager,limits:busyLimits,server_time:new Date().toISOString(),limit:250});
    }catch(e){sendError(res,e);}
  });
  router.get('/team',async(req,res)=>{
    try{
      const u=res.locals.staff as Staff;if(!isManager(u))return res.status(403).json({error:'للمدير فقط'});
      const itemId=String(req.query.item_id||'');
      if(!/^(TF|IN)-\d+$/.test(itemId))return res.status(400).json({error:'رقم الطلب غير صحيح'});
      const {rows:items}=await pool.query<Work>('SELECT * FROM public.amira_work_items WHERE item_id=$1',[itemId]);
      const item=items[0];if(!item)return res.status(404).json({error:'الطلب غير موجود'});
      if(!(await branchAccess(pool,u,item.branch_id)))return res.status(403).json({error:'لا تملك صلاحية الفرع'});
      const {rows}=await pool.query(`SELECT u.id,u.name,u.role FROM public.users u
        WHERE u.active=1 AND u.role=$1 AND (u.role='admin' OR EXISTS(
        SELECT 1 FROM public.user_branch_access ba WHERE ba.user_id=u.id AND ba.branch_id=$2))
        ORDER BY u.name LIMIT 100`,[item.recipient_role,item.branch_id]);
      res.json({staff:rows});
    }catch(e){sendError(res,e);}
  });
  router.get('/events/:id',async(req,res)=>{
    try{
      const u=res.locals.staff as Staff,id=req.params.id;
      if(!/^(TF|IN)-\d+$/.test(id))return res.status(400).json({error:'رقم الطلب غير صحيح'});
      const {rows:items}=await pool.query<Work>('SELECT * FROM public.amira_work_items WHERE item_id=$1',[id]);
      const item=items[0];if(!item)return res.status(404).json({error:'الطلب غير موجود'});
      if(!(isManager(u)?await branchAccess(pool,u,item.branch_id):await canAct(pool,u,item)))
        return res.status(403).json({error:'لا تملك صلاحية هذا الطلب'});
      const {rows}=await pool.query(`SELECT event_type,stage,actor_name,assignee_name,detail,created_at,cycle
        FROM public.amira_work_events WHERE item_id=$1 ORDER BY id DESC LIMIT 100`,[id]);
      res.json({events:rows,initial_snapshot:item.initial_snapshot});
    }catch(e){sendError(res,e);}
  });
  router.post('/assign',async(req,res)=>{
    let client:PoolClient|null=null;
    try{
      const u=res.locals.staff as Staff;if(!isManager(u))return res.status(403).json({error:'للمدير فقط'});
      const body=parseBody(req),id=String(body.item_id||''),to=Number(body.user_id);
      if(!/^(TF|IN)-\d+$/.test(id)||!Number.isSafeInteger(to)||to<1)
        return res.status(400).json({error:'معلومات التعيين غير صحيحة'});
      client=await pool.connect();await client.query('BEGIN');
      const {rows}=await client.query<Work>('SELECT * FROM public.amira_work_items WHERE item_id=$1 FOR UPDATE',[id]);
      const item=rows[0];if(!item){await client.query('ROLLBACK');return res.status(404).json({error:'الطلب غير موجود'});}
      if(!(await branchAccess(client,u,item.branch_id))){await client.query('ROLLBACK');return res.status(403).json({error:'لا تملك صلاحية الفرع'});}
      if((await liveStage(client,id))!==item.stage || item.stage==='archived'){
        await client.query('ROLLBACK');return res.status(409).json({error:'مرحلة الطلب تغيرت، حدّث الصفحة'});
      }
      const {rows:people}=await client.query<Staff>(`SELECT u.id,u.name,u.role,u.branch_id FROM public.users u WHERE u.id=$1 AND u.active=1
        AND u.role=$2 AND (u.role='admin' OR EXISTS(
          SELECT 1 FROM public.user_branch_access ba WHERE ba.user_id=u.id AND ba.branch_id=$3))`,
        [to,item.recipient_role,item.branch_id]);
      const assignee=people[0];if(!assignee){await client.query('ROLLBACK');return res.status(400).json({error:'الموظف غير نشط أو خارج القسم/الفرع'});}
      // The field-technician assignment must come from the EXISTING workflow. Do not create a contradictory owner.
      if(item.stage==='field'){
        const table=id.startsWith('TF-')?'tickets':'daily_installations';
        const {rows:source}=await client.query<{technician:string}>(`SELECT technician FROM public.${table} WHERE id=$1`,[id]);
        if(String(source[0]?.technician||'').trim()!==assignee.name.trim()){
          await client.query('ROLLBACK');return res.status(409).json({error:'اختَر الفني من شاشة تعيين الفني الأصلية أولاً'});
        }
      }
      if(item.assigned_user_id===to){await client.query('COMMIT');return res.json({ok:true,unchanged:true});}
      if(item.state==='completed'){await client.query('ROLLBACK');return res.status(409).json({error:'انتهى العمل في هذه المرحلة؛ حوّل الطلب من الشاشة الأصلية أولاً'});}
      const {rows:updated}=await client.query<Work>(`UPDATE public.amira_work_items SET assigned_user_id=$2,assigned_name=$3,
        cycle=cycle+1,state='pending',assigned_at=now(),received_at=NULL,started_at=NULL,
        completed_at=NULL,initial_snapshot=false,updated_at=now()
        WHERE item_id=$1 RETURNING *`,[id,to,assignee.name]);
      await logEvent(client,updated[0],'assigned',u,'حدّد المدير الموظف المسؤول');
      await client.query(`INSERT INTO public.notifications(recipient_role,title,body,ticket_id,branch_id,recipient_user_id)
        VALUES($1,'طلب تم تعيينه إليك',$2,$3,$4,$5)`,
        [assignee.role,`${id} — ${STAGES[item.stage]||item.stage}`,id,item.branch_id,to]);
      await client.query('COMMIT');res.json({ok:true,assigned:assignee.name});
    }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});sendError(res,e);}
    finally{client?.release();}
  });
  router.post('/action',async(req,res)=>{
    let client:PoolClient|null=null;
    try{
      const u=res.locals.staff as Staff,body=parseBody(req),id=String(body.item_id||''),
        action=String(body.action||'');
      if(!/^(TF|IN)-\d+$/.test(id)||!['received','started','completed'].includes(action))
        return res.status(400).json({error:'العملية غير صالحة'});
      client=await pool.connect();await client.query('BEGIN');
      const {rows}=await client.query<Work>('SELECT * FROM public.amira_work_items WHERE item_id=$1 FOR UPDATE',[id]);
      const item=rows[0];if(!item){await client.query('ROLLBACK');return res.status(404).json({error:'الطلب غير موجود'});}
      if((await liveStage(client,id))!==item.stage || item.stage==='archived'){
        await client.query('ROLLBACK');return res.status(409).json({error:'مرحلة الطلب تغيرت، حدّث الصفحة'});
      }
      if(!(await canAct(client,u,item))){await client.query('ROLLBACK');return res.status(403).json({error:'ليس هذا الطلب ضمن مسؤوليتك'});}
      const required:Record<string,string>={received:'pending',started:'received',completed:'working'};
      if(item.state!==required[action]){await client.query('ROLLBACK');return res.status(409).json({error:'هذه المرحلة مسجلة سابقاً أو لم يحن دورها'});}
      const updates:Record<string,string>={received:'received_at',started:'started_at',completed:'completed_at'};
      const col=updates[action];
      const {rows:updated}=await client.query<Work>(`UPDATE public.amira_work_items SET
         state=$2,assigned_user_id=COALESCE(assigned_user_id,$3),
         assigned_name=COALESCE(assigned_name,$4),${col}=now(),
         initial_snapshot=false,updated_at=now() WHERE item_id=$1 RETURNING *`,[id,action==='completed'?'completed':action==='started'?'working':'received',u.id,u.name]);
      await logEvent(client,updated[0],action,u,'إقرار الموظف عبر حسابه');
      await managerNotices(client,updated[0],u,action);
      await client.query('COMMIT');res.json({ok:true,state:updated[0].state});
    }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});sendError(res,e);}
    finally{client?.release();}
  });
  app.use('/api/amira-followup',router);
  // Optional one-time escalations. Never re-notify a manager repeatedly for the same stage cycle.
  let scanning=false;
  async function scan(){
    if(scanning)return;scanning=true;
    try{
      const {rows}=await pool.query<{item_id:string;cycle:number;branch_id:number|null;stage:string;alert_kind:string}>(`
        SELECT item_id,cycle,branch_id,stage,
          CASE WHEN state='pending' AND assigned_at<now()-interval '15 minutes' THEN 'unreceived'
               WHEN state='received' AND received_at<now()-interval '30 minutes' THEN 'unstarted'
               WHEN state='working' AND started_at<now()-interval '60 minutes' THEN 'long_work'
          END AS alert_kind
        FROM public.amira_work_items WHERE stage<>'archived' AND
         ((state='pending' AND assigned_at<now()-interval '15 minutes') OR
          (state='received' AND received_at<now()-interval '30 minutes') OR
          (state='working' AND started_at<now()-interval '60 minutes'))
        ORDER BY updated_at LIMIT 60`);
      for(const it of rows){
        if((await liveStage(pool,it.item_id))!==it.stage)continue;
        const cl=await pool.connect();
        try{
          await cl.query('BEGIN');
          const claim=await cl.query(`INSERT INTO public.amira_work_escalations(item_id,cycle,alert_kind)
            VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING item_id`,[it.item_id,it.cycle,it.alert_kind]);
          if(claim.rowCount){
            const label=it.alert_kind==='unreceived'?'لم يُستلم خلال 15 دقيقة':
              it.alert_kind==='unstarted'?'لم يبدأ العمل بعد 30 دقيقة':'استمر العمل أكثر من 60 دقيقة';
            for(const role of ['admin','manager'])await cl.query(`INSERT INTO public.notifications
              (recipient_role,title,body,ticket_id,branch_id) VALUES($1,'متابعة الموظف',$2,$3,$4)`,
              [role,`${it.item_id} — ${label}`,it.item_id,it.branch_id]);
            await cl.query(`INSERT INTO public.amira_work_events(item_id,cycle,event_type,stage,actor_name,detail)
              VALUES($1,$2,'escalated',$3,'النظام',$4)`,[it.item_id,it.cycle,it.stage,label]);
          }
          await cl.query('COMMIT');
        }catch(e){await cl.query('ROLLBACK').catch(()=>{});throw e;}
        finally{cl.release();}
      }
    }catch(e){console.error('AMIRA followup escalation error',e);}
    finally{scanning=false;}
  }
  if (process.env.AMIRA_FOLLOWUP_ESCALATION_ENABLED === 'true') {
    setTimeout(()=>void scan(),35000);
    setInterval(()=>void scan(),60000);
  } else {
    console.log('AMIRA followup escalation background scan disabled');
  }
}
