import type { Express, Request, Response } from 'express';
import type { Pool, PoolClient } from 'pg';

// An isolated module: it never reads/writes maintenance tickets or installation records.
type Identity={id:number; role:string; active:number};
async function identity(req:Request,pool:Pool):Promise<Identity|null>{
 const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('tf_session='))?.slice(11);
 if(!token || !/^[0-9a-f]{64}$/i.test(token))return null;
 const r=await pool.query(`SELECT u.id,u.role,u.active FROM public.sessions s JOIN public.users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at>now() AND u.active=1 LIMIT 1`,[token]);
 return r.rows[0]||null;
}
async function permissions(pool:Pool,u:Identity){
 if(u.role==='admin')return {can_view:true,can_add:true,can_edit:true,can_archive:true,admin:true};
 const q=await pool.query('SELECT can_view,can_add,can_edit,can_archive FROM public.amira_align_permissions WHERE user_id=$1',[u.id]);
 return {...{can_view:false,can_add:false,can_edit:false,can_archive:false},...q.rows[0],admin:false};
}
const issue=(res:Response,status:number,error:string)=>res.status(status).json({error});
const fail=(res:Response,e:any)=>{
 if(e?.code==='23505')return issue(res,409,'اسم البرج مستخدم مسبقاً أو رقم السيكتور مكرر');
 if(e?.code==='23514'||e?.code==='22P02')return issue(res,400,'البيانات غير صالحة');
 console.error('AMIRA ALIGN API:',e?.message||e);return issue(res,500,'تعذر تنفيذ العملية');
};
// AMIRA-ALIGN-V30: allow the configured HTTPS Pages origin only over the local proxy hop.
function originOk(req:Request){
 const origin=req.get('origin');if(!origin)return false;
 try{
  const supplied=new URL(origin);
  const actualScheme=req.secure?'https:':'http:';
  if(supplied.host===req.get('host') && supplied.protocol===actualScheme)return true;
  const publicUrl=new URL(process.env.AMIRA_PUBLIC_ORIGIN||'');
  if(supplied.protocol!=='https:' || publicUrl.protocol!=='https:')return false;
  const exact=supplied.host===publicUrl.host;
  const prefix=supplied.hostname.endsWith('.'+publicUrl.hostname)?
    supplied.hostname.slice(0,-(publicUrl.hostname.length+1)):'';
  if(!(exact||(/^[a-z0-9-]+$/i.test(prefix)&&!supplied.port)))return false;
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress||'');
 }catch{return false;}
}
function body(req:Request):any{
 try {return JSON.parse(Buffer.isBuffer(req.body)?req.body.toString('utf8'):'{}');}catch{return null;}
}
function validate(x:any){
 if(!x||typeof x!=='object')return null;
 const name=typeof x.name==='string'?x.name.trim():'';
 const lat=Number(x.latitude),lng=Number(x.longitude),count=Number(x.sector_count);
 const height=x.antenna_height_m===''||x.antenna_height_m==null?null:Number(x.antenna_height_m);
 const notes=typeof x.notes==='string'?x.notes.trim():'';
 const accuracy=x.location_accuracy==='verified'?'verified':'approximate';
 if(!name||name.length>120||!Number.isFinite(lat)||lat < -90||lat >90||!Number.isFinite(lng)||lng < -180||lng>180||!Number.isInteger(count)||count<1||count>64||height!==null&&(!Number.isFinite(height)||height<0||height>500)||notes.length>1000)return null;
 return {name,lat,lng,count,height,notes,accuracy};
}
async function audit(c:PoolClient,userId:number,action:string,towerId:number|null,details:any={}){
 await c.query('INSERT INTO public.amira_align_audit(user_id,action,tower_id,details) VALUES($1,$2,$3,$4)',[userId,action,towerId,JSON.stringify(details)]);
}
async function syncSectors(c:PoolClient,towerId:number,count:number){
 // Never overwrite optional azimuths or edited sector names; just insert/remove numbered placeholders.
 await c.query('DELETE FROM public.amira_align_sectors WHERE tower_id=$1 AND sector_number>$2',[towerId,count]);
 await c.query(`INSERT INTO public.amira_align_sectors(tower_id,sector_number,name)
 SELECT $1,n,'سيكتور '||n FROM generate_series(1,$2::integer) AS n
 ON CONFLICT(tower_id,sector_number) DO NOTHING`,[towerId,count]);
}
export function registerAmiraAlign(app:Express,pool:Pool){
 const base='/api/amira-align';
 app.use(base,async(req:Request,res:Response,next)=>{
  res.setHeader('Cache-Control','no-store');
  try{
   const u=await identity(req,pool);if(!u)return issue(res,401,'يجب تسجيل الدخول');
   const p=await permissions(pool,u);
   if(req.method!=='GET'&&!originOk(req))return issue(res,403,'نفس المصدر مطلوب');
   res.locals.alignUser=u;res.locals.alignPerms=p;next();
  }catch(e){fail(res,e);}
 });
 app.get(`${base}/me`,(req,res)=>res.json({permissions:res.locals.alignPerms}));
 app.get(`${base}/towers`,async(req,res)=>{
  if(!res.locals.alignPerms.can_view)return issue(res,403,'لا تملك صلاحية مشاهدة الأبراج');
  try {const {rows}=await pool.query(`SELECT t.id,t.name,t.latitude,t.longitude,t.sector_count,t.antenna_height_m,t.notes,t.location_accuracy,t.updated_at,
    COALESCE((SELECT json_agg(json_build_object('id',s.id,'name',s.name,'number',s.sector_number,'azimuth_deg',s.azimuth_deg) ORDER BY s.sector_number)
      FROM public.amira_align_sectors s WHERE s.tower_id=t.id),'[]'::json) AS sectors
    FROM public.amira_align_towers t WHERE t.archived_at IS NULL ORDER BY t.name,t.id`);
    res.json({towers:rows});}catch(e){fail(res,e);}
 });
 app.post(`${base}/towers`,async(req,res)=>{
  if(!res.locals.alignPerms.can_add)return issue(res,403,'إضافة الأبراج غير مسموحة');
  const b=validate(body(req));if(!b)return issue(res,400,'المدخلات غير صالحة');
  const c=await pool.connect();try{
   await c.query('BEGIN');const r=await c.query(`INSERT INTO public.amira_align_towers(name,latitude,longitude,sector_count,antenna_height_m,notes,location_accuracy,created_by,updated_by)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING id`,[b.name,b.lat,b.lng,b.count,b.height,b.notes,b.accuracy,res.locals.alignUser.id]);
   const id=Number(r.rows[0].id);await syncSectors(c,id,b.count);await audit(c,res.locals.alignUser.id,'create',id,{name:b.name,sector_count:b.count});await c.query('COMMIT');res.status(201).json({id});
  }catch(e){await c.query('ROLLBACK');fail(res,e);}finally{c.release();}
 });
 app.put(`${base}/towers/:id`,async(req,res)=>{
  if(!res.locals.alignPerms.can_edit)return issue(res,403,'تعديل الأبراج غير مسموح');
  const id=Number(req.params.id),b=validate(body(req));if(!Number.isSafeInteger(id)||id<1||!b)return issue(res,400,'المدخلات غير صالحة');
  const c=await pool.connect();try{
   await c.query('BEGIN');const r=await c.query(`UPDATE public.amira_align_towers SET name=$2,latitude=$3,longitude=$4,sector_count=$5,
   antenna_height_m=$6,notes=$7,location_accuracy=$8,updated_by=$9,updated_at=now()
   WHERE id=$1 AND archived_at IS NULL RETURNING id`,[id,b.name,b.lat,b.lng,b.count,b.height,b.notes,b.accuracy,res.locals.alignUser.id]);
   if(!r.rowCount){await c.query('ROLLBACK');return issue(res,404,'البرج غير موجود');}
   await syncSectors(c,id,b.count);await audit(c,res.locals.alignUser.id,'update',id,{name:b.name,sector_count:b.count});await c.query('COMMIT');res.json({ok:true});
  }catch(e){await c.query('ROLLBACK');fail(res,e);}finally{c.release();}
 });
 app.delete(`${base}/towers/:id`,async(req,res)=>{
  if(!res.locals.alignPerms.can_archive)return issue(res,403,'أرشفة الأبراج غير مسموحة');
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return issue(res,400,'رقم البرج غير صالح');
  const c=await pool.connect();try{
   await c.query('BEGIN');const r=await c.query('UPDATE public.amira_align_towers SET archived_at=now(),updated_at=now(),updated_by=$2 WHERE id=$1 AND archived_at IS NULL RETURNING id',[id,res.locals.alignUser.id]);
   if(!r.rowCount){await c.query('ROLLBACK');return issue(res,404,'البرج غير موجود');}
   await audit(c,res.locals.alignUser.id,'archive',id);await c.query('COMMIT');res.json({ok:true});
  }catch(e){await c.query('ROLLBACK');fail(res,e);}finally{c.release();}
 });
 app.get(`${base}/users`,async(req,res)=>{
  if(!res.locals.alignPerms.admin)return issue(res,403,'للمدير فقط');
  try{const {rows}=await pool.query(`SELECT u.id,u.name,u.username,u.role,coalesce(p.can_view,false) AS can_view,
   coalesce(p.can_add,false) AS can_add,coalesce(p.can_edit,false) AS can_edit,coalesce(p.can_archive,false) AS can_archive
   FROM public.users u LEFT JOIN public.amira_align_permissions p ON p.user_id=u.id WHERE u.active=1 ORDER BY u.name,u.id`);res.json({users:rows});}catch(e){fail(res,e);}
 });
 app.put(`${base}/users/:id`,async(req,res)=>{
  if(!res.locals.alignPerms.admin)return issue(res,403,'للمدير فقط');
  const id=Number(req.params.id),b=body(req);
  if(!Number.isSafeInteger(id)||id<1||!b||['can_view','can_add','can_edit','can_archive'].some(k=>typeof b[k]!=='boolean'))return issue(res,400,'صلاحيات غير صالحة');
  if((b.can_add||b.can_edit||b.can_archive)&&!b.can_view)return issue(res,400,'صلاحية الإدارة تحتاج صلاحية مشاهدة');
  try{const t=await pool.query('SELECT id,role FROM public.users WHERE id=$1 AND active=1',[id]);if(!t.rowCount)return issue(res,404,'المستخدم غير موجود');
   if(t.rows[0].role==='admin')return issue(res,403,'صلاحيات المدير أساسية ولا تُعدَّل');
   await pool.query(`INSERT INTO public.amira_align_permissions(user_id,can_view,can_add,can_edit,can_archive,granted_by)
   VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id) DO UPDATE SET can_view=excluded.can_view,can_add=excluded.can_add,
   can_edit=excluded.can_edit,can_archive=excluded.can_archive,granted_by=excluded.granted_by,updated_at=now()`,
   [id,b.can_view,b.can_add,b.can_edit,b.can_archive,res.locals.alignUser.id]);res.json({ok:true});
  }catch(e){fail(res,e);}
 });
}
