'use strict';
// AMIRA WhatsApp bridge: local-only, authenticated control plane.
// Not connected to AMIRA ticket events until server-side admin proxy is integrated.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client, LocalAuth } = require('whatsapp-web.js');
const QRCode = require('qrcode');

const ROOT = '/opt/amira-whatsapp';
const STORE = path.join(ROOT, 'state');
const CONFIG = path.join(STORE, 'settings.json');
const HOST = '127.0.0.1';
const PORT = Number(process.env.AMIRA_WA_PORT || 18788);
const TOKEN = process.env.AMIRA_WA_TOKEN;
const CHROME = '/opt/google/chrome/chrome';
if (!TOKEN || TOKEN.length < 40) throw new Error('AMIRA_WA_TOKEN missing/too short');
fs.mkdirSync(STORE, {recursive:true, mode:0o700});
function load() { try { return JSON.parse(fs.readFileSync(CONFIG,'utf8')); } catch(e) { if(e.code==='ENOENT')return {groupId:null, enabled:false}; throw e; } }
let config=load();
function save() { const temp=CONFIG+'.tmp'; fs.writeFileSync(temp, JSON.stringify(config,null,2), {mode:0o600}); fs.renameSync(temp,CONFIG); }
let client=null, status='starting', qr=null, lastError=null, phone=null, busy=false;
let qrTimestamp=null;
function makeClient(){
  const c = new Client({
    authStrategy: new LocalAuth({clientId:'amira',dataPath:path.join(ROOT,'sessions')}),
    webVersionCache: { type: 'none' },
    puppeteer:{executablePath:CHROME,headless:true,args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage']},
    qrMaxRetries:0
  });
  c.on('qr', value=> { qr=value; qrTimestamp=Date.now(); status='qr'; phone=null; });
  c.on('authenticated',()=>{status='authenticating';qr=null;qrTimestamp=null;});
  c.on('ready',()=>{status='connected';qr=null;qrTimestamp=null;phone=c.info?.wid?.user||null;lastError=null;});
  c.on('auth_failure',()=>{status='auth_failure';qr=null;lastError='Authentication failed';});
  c.on('disconnected',()=>{status='disconnected';qr=null;phone=null;});

  c.on('loading_screen', (percent) => {
    console.log('[WA DEBUG] Loading:', percent);
  });
  c.on('change_state', (state) => {
    console.log('[WA DEBUG] State:', state);
  });
  c.on('ready', () => {
    console.log('[WA DEBUG] READY EVENT RECEIVED');
  });
  c.on('auth_failure', () => {
    console.log('[WA DEBUG] AUTH FAILURE EVENT');
  });
  return c;
}
async function initialize(){
  if(busy)return;
  busy=true;
  try { client=makeClient(); status='starting'; await client.initialize(); }
  catch(e){ status='error';lastError=String(e.message||e).slice(0,180); }
  finally{busy=false;}
}

// AMIRA SELF-HEAL V1: read-only capability probe. This is NOT a delivery guarantee.
let waProbeInFlight = null;
async function waReadiness() {
  if (status !== 'connected' || !client?.info) {
    return {ready:false, reason:'session_not_connected', status};
  }
  if (!client.pupPage || client.pupPage.isClosed()) {
    return {ready:false, reason:'browser_page_closed', status};
  }
  if (waProbeInFlight) return waProbeInFlight;
  waProbeInFlight = (async () => {
    try {
      const state = await Promise.race([
        client.getState(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('state_timeout')), 12000))
      ]);
      if (state !== 'CONNECTED') return {ready:false, reason:'socket_not_connected', status};
      const check = await Promise.race([
        client.pupPage.evaluate(() => {
          try {
            const w = window.WWebJS;
            const req = window.require;
            const coll = typeof req === 'function' && req('WAWebCollections');
            const wid = typeof req === 'function' && req('WAWebWidFactory');
            const find = typeof req === 'function' && req('WAWebFindChatAction');
            const socket = typeof req === 'function' && req('WAWebSocketModel')?.Socket;
            return {
              ok: typeof w?.getChat === 'function' &&
                  typeof w?.sendMessage === 'function' &&
                  typeof w?.sendSeen === 'function' &&
                  typeof coll?.Chat?.get === 'function' &&
                  typeof wid?.createWid === 'function' &&
                  typeof find?.findOrCreateLatestChat === 'function' &&
                  socket?.state === 'CONNECTED',
              reason: 'internal_send_dependencies_missing'
            };
          } catch (_) { return {ok:false, reason:'internal_probe_exception'}; }
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('page_probe_timeout')), 12000))
      ]);
      return {ready:check.ok === true, reason:check.ok ? null : check.reason, status};
    } catch (e) {
      return {ready:false, reason:String(e?.message || e).slice(0,100), status};
    }
  })();
  try { return await waProbeInFlight; }
  finally { waProbeInFlight = null; }
}

const allowedOrigins = new Set(); // No CORS: only an authenticated server-side proxy may call API.
function reply(res,code,payload){const body=JSON.stringify(payload);res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Length':Buffer.byteLength(body)});res.end(body);}
function tokenOK(v){if(typeof v!=='string')return false; const a=Buffer.from(v);const b=Buffer.from('Bearer '+TOKEN);return a.length===b.length&&crypto.timingSafeEqual(a,b);}
async function bodyJSON(req){return new Promise((resolve,reject)=>{let raw='';req.on('data',chunk=>{raw+=chunk;if(raw.length>8192){reject(new Error('too large'));req.destroy();}});req.on('end',()=>{try{resolve(raw?JSON.parse(raw):{});}catch(e){reject(e);}});req.on('error',reject);});}

// Read group IDs and names without serializing all messages/chats.
async function readWhatsAppGroups() {
  if (!client?.pupPage || client.pupPage.isClosed()) {
    throw new Error('browser_not_ready');
  }

  const groups = await client.pupPage.evaluate(() => {
    const collection =
      window.require('WAWebCollections').Chat;

    const chats = collection.getModelsArray();

    return chats
      .map(chat => {
        const id = chat.id?._serialized || chat.id?.$1;
        if (typeof id !== 'string' || !id.endsWith('@g.us')) {
          return null;
        }

        return {
          id,
          name: String(
            chat.name ||
            chat.formattedTitle ||
            chat.contact?.name ||
            id
          )
        };
      })
      .filter(Boolean);
  });

  console.log('[WA GROUPS] Groups loaded:', groups.length);

  return groups.sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

const server=http.createServer(async(req,res)=>{
  if(req.url==='/health' && req.method==='GET')return reply(res,200,{service:'amira-whatsapp',running:true});
  if(!tokenOK(req.headers.authorization))return reply(res,401,{error:'unauthorized'});
  try{
    if(req.url==='/internal/readiness' && req.method==='GET'){
      const check=await waReadiness();
      return reply(res,check.ready ? 200 : 503,check);
    }
    if(req.url==='/admin/status'&&req.method==='GET'){
      if(client && status==='authenticating'){
        try{
          const actualState=await client.getState();
          const detectedPhone=client.info?.wid?.user || null;

          if(actualState==='CONNECTED' && detectedPhone){
            status='connected';
            phone=detectedPhone;
            qr=null;
            qrTimestamp=null;
            lastError=null;
            console.log('[WA FIX] Connection confirmed');
          }else{
            console.log('[WA FIX] Browser:',actualState,
              'Account ready:',Boolean(detectedPhone));
          }
        }catch(e){
          console.log('[WA FIX] Status probe:',e.message);
        }
      }
      return reply(res,200,{
        status,
        number:phone,
        groupId:config.groupId,
        enabled:config.enabled,
        fieldGroupId:config.fieldGroupId || null,
        fieldEnabled:config.fieldEnabled === true,
        lastError
      });
    }
    if(req.url==='/admin/qr'&&req.method==='GET'){
      if(!qr||status!=='qr')return reply(res,200,{available:false,status});
      // QR tokens are ephemeral and sensitive; return only to admin-authenticated backend.
      const image=await QRCode.toDataURL(qr,{errorCorrectionLevel:'M',margin:2,width:300});
      return reply(res,200,{available:true,image,generatedAt:qrTimestamp});
    }
    if(req.url==='/admin/groups'&&req.method==='GET'){
      if(status!=='connected')
        return reply(res,409,{error:'not_connected'});

      const groups=await readWhatsAppGroups();
      return reply(res,200,{groups});
    }
    if(req.url==='/admin/group'&&req.method==='POST'){
      if(status!=='connected')return reply(res,409,{error:'not_connected'});
      const data=await bodyJSON(req);
      if(typeof data.groupId!=='string'||!data.groupId.endsWith('@g.us'))return reply(res,400,{error:'invalid_group'});
      const groups=await readWhatsAppGroups();
      if(!groups.some(g=>g.id===data.groupId))return reply(res,400,{error:'not_a_member'});
      config={...config,groupId:data.groupId,enabled:false};save();
      return reply(res,200,{ok:true,enabled:false});
    }
    // AMIRA: independent field maintenance group settings.
    if(req.url==='/admin/field-group'&&req.method==='POST'){
      if(status!=='connected')
        return reply(res,409,{error:'not_connected'});

      const data=await bodyJSON(req);
      if(typeof data.groupId!=='string' ||
         !data.groupId.endsWith('@g.us'))
        return reply(res,400,{error:'invalid_group'});

      if(data.groupId===config.groupId)
        return reply(res,409,{error:'groups_must_be_different'});

      const groups=await readWhatsAppGroups();
      if(!groups.some(g=>g.id===data.groupId))
        return reply(res,400,{error:'not_a_member'});

      config={...config,
        fieldGroupId:data.groupId,
        fieldEnabled:false
      };
      save();
      return reply(res,200,{ok:true,fieldEnabled:false});
    }

    if(req.url==='/admin/field-enabled'&&req.method==='POST'){
      const data=await bodyJSON(req);
      if(typeof data.enabled!=='boolean')
        return reply(res,400,{error:'invalid_enabled'});

      if(data.enabled &&
         (status!=='connected' ||
          !config.fieldGroupId ||
          config.fieldGroupId===config.groupId))
        return reply(res,409,{error:'not_ready'});

      config={...config,fieldEnabled:data.enabled};
      save();
      return reply(res,200,{
        ok:true,
        fieldEnabled:config.fieldEnabled
      });
    }

    if(req.url==='/admin/enabled'&&req.method==='POST'){
      const data=await bodyJSON(req);
      if(typeof data.enabled!=='boolean')return reply(res,400,{error:'invalid_enabled'});
      if(data.enabled&&(!config.groupId||status!=='connected'))return reply(res,409,{error:'not_ready'});
      config={...config,enabled:data.enabled};save();return reply(res,200,{ok:true,enabled:config.enabled});
    }

    // AMIRA WA INTERNAL SEND V1
    // Localhost-only, authenticated, disabled by default.
    if(req.url==='/internal/send'&&req.method==='POST'){
      if(status!=='connected' || !client?.info)
        return reply(res,409,{error:'not_ready'});

      const data=await bodyJSON(req);

      if(
        typeof data.eventKey!=='string' ||
        !/^[a-zA-Z0-9:_-]{1,200}$/.test(data.eventKey) ||
        typeof data.message!=='string' ||
        !data.message.trim() ||
        data.message.length>4000
      ){
        return reply(res,400,{error:'invalid_message'});
      }

      // Explicit destination, defaulting to the existing primary group.
      const targetGroup = data.targetGroup === undefined
        ? 'primary' : data.targetGroup;

      if(!['primary','field'].includes(targetGroup))
        return reply(res,400,{error:'invalid_target_group'});

      if(targetGroup === 'primary' &&
         (config.enabled !== true ||
          !config.groupId ||
          !config.groupId.endsWith('@g.us')))
        return reply(res,409,{error:'primary_group_not_ready'});

      if(targetGroup === 'field' &&
         (config.fieldEnabled !== true ||
          !config.fieldGroupId ||
          config.fieldGroupId === config.groupId))
        return reply(res,409,{error:'field_group_not_ready'});

      const destination = targetGroup === 'field'
        ? config.fieldGroupId : config.groupId;

      if(!destination || !destination.endsWith('@g.us'))
        return reply(res,409,{error:'destination_not_ready'});

      try{
        const readiness=await waReadiness();
        if(!readiness.ready) {
          console.warn('[WA PREFLIGHT] Blocked safely:', readiness.reason);
          return reply(res,409,{error:'preflight_not_ready', attempted:false});
        }
        const sent=await client.sendMessage(
          destination,
          data.message,
          { waitUntilMsgSent: true }
        );

        const sentId = sent?.id?._serialized || sent?.id?.$1;
        if(!sentId){
          console.error('[WA SEND] Unconfirmed send result', {
            returned: sent != null,
            hasId: Boolean(sent?.id),
            idType: typeof sent?.id,
            hasSerializedId: typeof sent?.id?._serialized === 'string'
          });
          return reply(res,503,{error:'send_unconfirmed'});
        }

        console.log('[WA SEND] Message acknowledged');

        return reply(res,200,{
          ok:true,
          messageId:sentId
        });
      }catch(error){
        console.error(
          '[WA SEND] Failed:',
          String(error?.message||error).slice(0,300)
        );
        return reply(res,503,{error:'send_unconfirmed'});
      }
    }

    if(req.url==='/admin/logout'&&req.method==='POST'){
      if(busy)return reply(res,409,{error:'busy'});
      busy=true;config={groupId:null,enabled:false};save();qr=null;phone=null;status='reconnecting';
      reply(res,202,{ok:true,message:'logging_out'});
      const prev=client;client=null;
      let resetOK=false;
      try {
        if(prev){
          try { await prev.logout(); }
          catch(e){ console.error('[WA RESET] Logout:',e.message); }
          try { await prev.destroy(); }
          catch(e){ console.error('[WA RESET] Destroy:',e.message); }
        }
        const dir=path.join(ROOT,'sessions','session-amira');
        if(fs.existsSync(dir)){
          fs.renameSync(dir,dir+'.before-relink-'+Date.now());
        }
        resetOK=true;
      }catch(e){
        status='error';
        lastError='Session reset failed: '+String(e.message||e).slice(0,120);
      }finally{
        busy=false;
      }
      if(resetOK) void initialize();
      return;
    }
    return reply(res,404,{error:'not_found'});
  }catch(e){return reply(res,500,{error:'operation_failed'});}
});
server.listen(PORT,HOST,()=>console.log(`AMIRA-WA localhost API ${HOST}:${PORT}`));

initialize();
setTimeout(async () => {
  try {
    const state = await client?.getState();
    console.log('[WA DEBUG] State after startup:', state);
    
console.log('[WA DEBUG] Browser page closed:', client?.pupPage?.isClosed());

const diag = await client.pupPage.evaluate(() => ({
  wwebjs: typeof window.WWebJS !== 'undefined',
  store: typeof window.Store !== 'undefined',
  hasStoreChat: !!window.Store?.Chat,
  hasStoreConn: !!window.Store?.Conn
}));

console.log('[WA DIAG] WWebJS:', diag.wwebjs);
console.log('[WA DIAG] Store:', diag.store);
console.log('[WA DIAG] Store.Chat:', diag.hasStoreChat);
console.log('[WA DIAG] Store.Conn:', diag.hasStoreConn);

console.log('[WA DIAG] Client info:', Boolean(client.info));

const syncDiag = await client.pupPage.evaluate(() => {
  try {
    const socket = window.require?.('WAWebSocketModel')?.Socket;

    return {
      socketAvailable: Boolean(socket),
      state: socket?.state ?? 'unknown',
      hasSynced: socket?.hasSynced ?? null,
      syncType: typeof socket?.hasSynced,
      callbackAvailable:
        typeof window.onAppStateHasSyncedEvent === 'function',
      authStoreAvailable: Boolean(window.AuthStore)
    };
  } catch (e) {
    return { error: String(e?.message || e) };
  }
});

console.log('[WA SYNC DIAG]', JSON.stringify(syncDiag));


  } catch (e) {
    console.log('[WA DEBUG] State probe failed:', e.message);
  }
}, 35000);
async function shutdown(){server.close();try{await client?.destroy();}catch(e){}process.exit(0);}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
