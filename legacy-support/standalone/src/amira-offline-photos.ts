import type {Express,Request,Response} from 'express';
import type {Pool} from 'pg';

// Standalone, opt-in field photo outbox. Never changes ticket stage/status or installer assignment.
function rawBody(req:Request):any {
  try { return JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '{}'); }
  catch { return null; }
}
function sameOrigin(req:Request):boolean {
  const origin=req.get('origin'); if(!origin)return false;
  try { const o=new URL(origin);return o.host===req.get('host') && o.protocol===(req.secure?'https:':'http:'); }
  catch {return false;}
}
function validPhoto(value:unknown):value is string {
  if(typeof value!=='string'||value.length>2_800_000)return false;
  const m=/^data:image\/(jpeg|png|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(value);
  return Boolean(m && m[2].length%4===0 && Buffer.from(m[2],'base64').length<=2_000_000);
}
async function currentUser(req:Request,pool:Pool) {
  const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('tf_session='))?.slice(11)||'';
  if(!/^[a-f0-9]{64}$/i.test(token))return null;
  const r=await pool.query(`SELECT u.id,u.name,u.role,u.branch_id,u.permissions FROM public.sessions s JOIN public.users u ON u.id=s.user_id WHERE s.id=$1 AND s.expires_at>now() AND u.active=1 LIMIT 1`,[token]);
  return r.rows[0]||null;
}
function canEdit(u:any) {
  if(u.role==='admin'||u.role==='installation_manager'||u.role==='field_technician')return true;
  if(u.role!=='custom')return false;
  try {return JSON.parse(u.permissions||'{}').tickets==='write';}catch{return false;}
}
export function registerAmiraOfflinePhotos(app:Express,pool:Pool){
  const base='/api/amira-offline-photos';
  app.get(`${base}/whoami`,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try { const u=await currentUser(req,pool); if(!u)return res.status(401).json({error:'يجب تسجيل الدخول'});
      return res.json({user_id:u.id,username:u.name,allowed:canEdit(u)});
    }catch{ return res.status(500).json({error:'تعذر التحقق من الحساب'}); }
  });
  app.get(`${base}/ticket/:id`,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try {
      const u=await currentUser(req,pool);if(!u)return res.status(401).json({error:'يجب تسجيل الدخول'});
      if(!canEdit(u))return res.status(403).json({error:'ليس لديك صلاحية رفع الصور'});
      if(!/^TF-\d+$/.test(req.params.id))return res.status(400).json({error:'رقم الطلب غير صالح'});
      const q=await pool.query(`SELECT id,branch_id,technician,stage,updated_at,dish_photo IS NOT NULL AND dish_photo<>'' AS has_dish,speed_photo IS NOT NULL AND speed_photo<>'' AS has_speed FROM public.tickets WHERE id=$1`,[req.params.id]);
      if(!q.rowCount)return res.status(404).json({error:'الطلب غير موجود'});
      const t=q.rows[0];
      if(u.role!=='admin'){
        const b=await pool.query('SELECT 1 FROM public.user_branch_access WHERE user_id=$1 AND branch_id=$2',[u.id,t.branch_id]);
        if(!b.rowCount || (u.role==='field_technician'&&t.technician!==u.name))return res.status(403).json({error:'لا تملك صلاحية هذا الطلب'});
      }
      if(t.stage!=='field')return res.status(409).json({error:'الطلب ليس في مرحلة الفني الميداني'});
      return res.json({ticket_id:t.id,updated_at:new Date(t.updated_at).toISOString(),has_dish:t.has_dish,has_speed:t.has_speed});
    }catch(e){console.error('Offline photos ticket',e);return res.status(500).json({error:'تعذر قراءة الطلب'});}
  });
  app.post(`${base}/sync`,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!sameOrigin(req))return res.status(403).json({error:'مصدر الطلب غير مطابق'});
    const b=rawBody(req);
    if(!b||typeof b!=='object'||!/^TF-\d+$/.test(b.ticket_id||'')||
       !/^[0-9a-f-]{36}$/i.test(b.upload_id||'')||typeof b.expected_updated_at!=='string'||
       isNaN(Date.parse(b.expected_updated_at))||
       (b.dish_photo!=null&&!validPhoto(b.dish_photo))||
       (b.speed_photo!=null&&!validPhoto(b.speed_photo))||
       (!b.dish_photo&&!b.speed_photo))return res.status(400).json({error:'صور أو بيانات غير صالحة'});
    const c=await pool.connect();
    try {
      await c.query('BEGIN');
      const u=await currentUser(req,pool);
      if(!u){await c.query('ROLLBACK');return res.status(401).json({error:'يرجى تسجيل الدخول مجدداً'});}
      if(!canEdit(u)){await c.query('ROLLBACK');return res.status(403).json({error:'ليست لديك صلاحية رفع الصور'});}
      const existing=await c.query('SELECT user_id,ticket_id FROM public.amira_offline_photo_receipts WHERE upload_id=$1',[b.upload_id]);
      if(existing.rowCount){await c.query('ROLLBACK');return existing.rows[0].user_id===u.id&&existing.rows[0].ticket_id===b.ticket_id?res.json({ok:true,already_uploaded:true}):res.status(409).json({error:'معرف الرفع سبق استخدامه'});}
      const {rows}=await c.query(`SELECT id,branch_id,technician,stage,updated_at,dish_photo,speed_photo FROM public.tickets WHERE id=$1 FOR UPDATE`,[b.ticket_id]);
      if(!rows.length){await c.query('ROLLBACK');return res.status(404).json({error:'الطلب لم يعد موجوداً'});}
      const t=rows[0];
      if(u.role!=='admin'){
        const check=await c.query('SELECT 1 FROM public.user_branch_access WHERE user_id=$1 AND branch_id=$2',[u.id,t.branch_id]);
        if(!check.rowCount||(u.role==='field_technician'&&t.technician!==u.name)){
          await c.query('ROLLBACK');return res.status(403).json({error:'تغيّرت صلاحيات الطلب'});
        }
      }
      const editLock=await c.query('SELECT user_id FROM public.ticket_edit_locks WHERE ticket_id=$1 AND expires_at>now() LIMIT 1',[b.ticket_id]);
      if(editLock.rowCount && Number(editLock.rows[0].user_id)!==u.id){
        await c.query('ROLLBACK');return res.status(409).json({error:'الطلب مفتوح للتعديل لدى مستخدم آخر؛ ستبقى الصور محفوظة'});
      }
      if(t.stage!=='field'||new Date(t.updated_at).getTime()!==new Date(b.expected_updated_at).getTime()){
        await c.query('ROLLBACK');return res.status(409).json({error:'تغيّر الطلب منذ التقاط الصور؛ احتفظ بالصور وراجع الطلب قبل إعادة الرفع'});
      }
      if((b.dish_photo&&t.dish_photo)||(b.speed_photo&&t.speed_photo)){
        await c.query('ROLLBACK');return res.status(409).json({error:'يوجد صورة إثبات محفوظة مسبقاً؛ لن يتم استبدالها تلقائياً'});
      }
      await c.query(`UPDATE public.tickets SET dish_photo=COALESCE($2,dish_photo),speed_photo=COALESCE($3,speed_photo),updated_at=now() WHERE id=$1`,[b.ticket_id,b.dish_photo||null,b.speed_photo||null]);
      await c.query('INSERT INTO public.amira_offline_photo_receipts(upload_id,user_id,ticket_id) VALUES($1,$2,$3)',[b.upload_id,u.id,b.ticket_id]);
      await c.query('INSERT INTO public.audit_log(user_id,user_name,action,ticket_id) VALUES($1,$2,$3,$4)',[u.id,u.name,'رفع صور إثبات محفوظة دون إنترنت',b.ticket_id]);
      await c.query('COMMIT');return res.json({ok:true});
    }catch(e){await c.query('ROLLBACK').catch(()=>{});console.error('Offline photo sync',e);return res.status(500).json({error:'تعذّر رفع الصور؛ بقيت محفوظة على الجهاز'});}finally{c.release();}
  });
}
