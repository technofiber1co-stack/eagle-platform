import { registerAmiraOfflinePhotos } from "./amira-offline-photos.ts";
import { registerAmiraAlign } from "./amira-align.ts";
import { registerAmiraPush } from "./amira-push.ts";
import { registerAmiraTicketPush } from "./amira-ticket-push.ts";
import { registerAmiraFollowup } from "./amira-followup-v29.ts";
import express from "express";
import { registerAmiraFaultMonitoring } from "./amira-fault-monitor.ts";
import { Pool } from "pg";
import { PostgresD1 } from "./postgres-d1.js";
import { onRequest } from "../../pages-worker/api.ts";

const port = Number(process.env.PORT || 3001);
const allowedOrigins = new Set((process.env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean));
// Cloudflare Pages gives each preview deployment its own subdomain.  Only
// allow previews belonging to this specific Pages project, never arbitrary
// origins.
const isAllowedOrigin = (origin: string) =>
  allowedOrigins.has(origin) ||
  origin === "https://amira-sys.pages.dev" ||
  /^https:\/\/[a-z0-9-]+\.amira-sys\.pages\.dev$/i.test(origin) ||
  /^https:\/\/[a-z0-9-]+\.technofiber-nest-preview\.pages\.dev$/i.test(origin);
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.set("trust proxy", 1);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.status(204).end();
  }
  next();
});
app.use(express.raw({ type: "application/json", limit: "10mb" }));

app.get("/health", async (_req, res) => {
  try { await db.query("SELECT 1"); res.json({ ok: true, service: "techno-fiber-ubuntu-api" }); }
  catch { res.status(503).json({ ok: false, error: "قاعدة البيانات غير متاحة" }); }
});

registerAmiraFaultMonitoring(app, db);
registerAmiraPush(app, db);
registerAmiraTicketPush(db);
registerAmiraFollowup(app, db);
registerAmiraAlign(app, db);
registerAmiraOfflinePhotos(app, db);


// AMIRA LIVE V37: anonymous, branch-scoped change hints; no ticket fields are streamed.
type AmiraLiveScope = { all: boolean; branches: Set<number> };
type AmiraLiveClient = { scope: AmiraLiveScope; write: (message: string) => void };
const amiraLiveClients = new Set<AmiraLiveClient>();
const amiraLiveBranchRevision = new Map<number, number>();
let amiraLiveGlobalRevision = 0;
let amiraLiveSequence = 0;

const amiraLiveSignature = (scope: AmiraLiveScope): string => {
  const relevant = scope.all
    ? [...amiraLiveBranchRevision.entries()]
    : [...scope.branches].map((branch) => [branch, amiraLiveBranchRevision.get(branch) || 0] as [number, number]);
  return JSON.stringify([amiraLiveGlobalRevision, relevant.sort((a, b) => a[0] - b[0])]);
};

async function amiraLiveAuthenticate(cookieHeader: string): Promise<AmiraLiveScope | null> {
  if (!cookieHeader.includes('tf_session=')) return null;
  const request = new Request('http://localhost/api/auth/me', { headers: { cookie: cookieHeader }, method: 'GET' });
  const response = await onRequest({ request, env: { DB: new PostgresD1(db) }, params: { path: 'auth/me' } });
  if (!response.ok) return null;
  const user = (await response.json() as { user?: { id?: number; role?: string } }).user;
  if (!Number.isSafeInteger(user?.id) || !user?.role) return null;
  if (user.role === 'admin' || user.role === 'manager') return { all: true, branches: new Set<number>() };
  const rows = await db.query<{ branch_id: number }>(
    `SELECT branch_id FROM user_branch_access WHERE user_id=$1
      UNION SELECT branch_id FROM users WHERE id=$1 AND branch_id IS NOT NULL`, [user.id]);
  return { all: false, branches: new Set(rows.rows.map((row) => Number(row.branch_id)).filter(Number.isSafeInteger)) };
}

function amiraLivePublish(branchId: number | null): void {
  if (branchId !== null && Number.isSafeInteger(branchId) && branchId > 0) {
    amiraLiveBranchRevision.set(branchId, (amiraLiveBranchRevision.get(branchId) || 0) + 1);
  } else {
    amiraLiveGlobalRevision += 1;
  }
  amiraLiveSequence += 1;
  // Only an opaque revision marker, never the request/ticket/personal data.
  const message = `event: amira-change\ndata: {"v":${amiraLiveSequence}}\n\n`;
  for (const client of amiraLiveClients) {
    if (branchId === null || client.scope.all || client.scope.branches.has(branchId)) {
      try { client.write(message); } catch { amiraLiveClients.delete(client); }
    }
  }
}

function amiraLiveMutation(method: string, path: string): boolean {
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) return false;
  // Never notify on view locks, reads, subscriptions, or alert acknowledgements.
  return path === 'tickets' || /^tickets\/TF-\d+(?:\/reopen)?$/.test(path)
    || path === 'daily-installations' || /^daily-installations\/IN-\d+$/.test(path)
    || path === 'deletion-requests' || /^deletion-requests\/\d+$/.test(path)
    || path === 'branches' || /^branches\/\d+$/.test(path)
    || path === 'users' || /^users\/\d+$/.test(path)
    || path === 'settings' || /^navigation-items(?:\/\d+)?$/.test(path);
}

app.get('/api/live/stream', async (req, res) => {
  try {
    const scope = await amiraLiveAuthenticate(req.headers.cookie || '');
    if (!scope) return res.status(401).json({ error: 'Login required' });
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-cache, no-store, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const client: AmiraLiveClient = { scope, write: (message) => res.write(message) };
    amiraLiveClients.add(client);
    res.write('retry: 2500\nevent: amira-ready\ndata: {}\n\n');
    const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
    // Periodic reconnect revalidates sessions and branch permissions.
    const expire = setTimeout(() => res.end(), 90000);
    const cleanup = () => { clearInterval(heartbeat); clearTimeout(expire); amiraLiveClients.delete(client); };
    res.on('close', cleanup);
  } catch (error) {
    console.error('AMIRA live stream failed', error);
    if (!res.headersSent) res.status(503).json({ error: 'Live stream unavailable' });
    else res.end();
  }
});

app.get('/api/live/version', async (req, res) => {
  try {
    const scope = await amiraLiveAuthenticate(req.headers.cookie || '');
    if (!scope) return res.status(401).json({ error: 'Login required' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ revision: amiraLiveSignature(scope) });
  } catch (error) {
    console.error('AMIRA live version failed', error);
    res.status(503).json({ error: 'Live version unavailable' });
  }
});
// END AMIRA LIVE V37

// AMIRA WhatsApp admin proxy: use existing tf_session validation, never trust frontend role.
// Must be routed to this Ubuntu backend; Cloudflare-only worker cannot call localhost.
app.use('/api/amira-whatsapp', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const allowed = new Map([
    ['GET /status', '/admin/status'], ['GET /qr', '/admin/qr'], ['GET /groups', '/admin/groups'],
    ['POST /group', '/admin/group'], ['POST /enabled', '/admin/enabled'],
    ['POST /field-group', '/admin/field-group'],
    ['POST /field-enabled', '/admin/field-enabled'],
    ['POST /logout', '/admin/logout']
  ]);
  const target = allowed.get(`${req.method} ${req.path}`);
  if (!target) return res.status(404).json({error:'not_found'});
  // Mutating actions require a trusted site Origin, in addition to session and role.
  if (req.method === 'POST') {
    const origin = req.get('origin');
    if (!origin || !isAllowedOrigin(origin)) return res.status(403).json({error:'invalid_origin'});
    if (!String(req.get('content-type') || '').includes('application/json')) return res.status(415).json({error:'json_required'});
  }
  try {
    const cookieHeader = req.headers.cookie || '';
    if (!cookieHeader.includes('tf_session=')) return res.status(401).json({error:'login_required'});
    const sessionRequest = new Request('http://localhost/api/auth/me', {method:'GET',headers:{cookie:cookieHeader}});
    const sessionResponse = await onRequest({request:sessionRequest, env:{DB:new PostgresD1(db)}, params:{path:'auth/me'}});
    if (!sessionResponse.ok) return res.status(401).json({error:'login_required'});
    const profile = await sessionResponse.json() as {user?:{role?:string}};
    if (profile.user?.role !== 'admin') return res.status(403).json({error:'admin_only'});
    const secret = process.env.AMIRA_WA_TOKEN;
    if (!secret || secret.length < 40) return res.status(503).json({error:'whatsapp_not_configured'});
    // localhost-only bridge must never be accessed directly from browsers.
    const upstream = await fetch(`http://127.0.0.1:18788${target}`, {
      method:req.method,
      headers:{authorization:`Bearer ${secret}`, ...(req.method === 'POST' ? {'content-type':'application/json'} : {})},
      body:req.method === 'POST' ? (req.body?.length ? req.body.toString('utf8') : '{}') : undefined,
      signal:AbortSignal.timeout(12000)
    });
    const responseText = await upstream.text();
    res.status(upstream.status).type('application/json').send(responseText);
  } catch (error) {
    console.error('AMIRA WhatsApp control unavailable', error);
    res.status(503).json({error:'خدمة واتساب غير متاحة حالياً'});
  }
});

app.use("/api", async (req, res) => {
  const path = req.path.replace(/^\/api\/?/, "");

  // AMIRA LIVE V37: resolve the old branch BEFORE any edit/delete, in case the row disappears.
  const amiraLiveShouldPublish = amiraLiveMutation(req.method, path);
  let amiraLiveBranch: number | null = null;
  if (amiraLiveShouldPublish) {
    try {
      const match = path.match(/^(?:tickets\/(TF-\d+)(?:\/reopen)?|daily-installations\/(IN-\d+))$/);
      if (match) {
        const table = match[1] ? 'tickets' : 'daily_installations';
        const row = await db.query<{ branch_id: number | null }>(`SELECT branch_id FROM ${table} WHERE id=$1`, [match[1] || match[2]]);
        amiraLiveBranch = row.rows[0]?.branch_id ?? null;
      }
    } catch (error) { console.error('AMIRA live scope lookup failed', error); }
  }

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
  }
  const body = ["GET", "HEAD"].includes(req.method) ? undefined : (req.body?.length ? req.body : undefined);
  const request = new Request(`${req.protocol}://${req.get("host")}${req.originalUrl}`, { method: req.method, headers, body });
  try {
    // AMIRA WA TRUSTED SERVER MODE V1
    const amiraWaOutboxMode =
      (process.env.AMIRA_WA_LIVE_ENABLED === "1" && Boolean(req.get("origin")) && isAllowedOrigin(req.get("origin")!))
        ? "live" : "off";

    const runtimeEnv = {
      DB: new PostgresD1(db),
      AMIRA_WA_OUTBOX_MODE: amiraWaOutboxMode
    };

    const response = await onRequest({
      request,
      env: runtimeEnv,
      params: { path }
    });
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === "set-cookie") {
        res.append("Set-Cookie", value.replace(/SameSite=Strict/gi, "SameSite=None"));
      } else if (key.toLowerCase() !== "content-length") res.setHeader(key, value);
    });

    // AMIRA LIVE V37: publish only after the authorized existing API mutation succeeded.
    const amiraResponseBytes = Buffer.from(await response.arrayBuffer());
    res.status(response.status).send(amiraResponseBytes);
    if (amiraLiveShouldPublish && response.ok) {
      try {
        let branch = amiraLiveBranch;
        if (branch === null && (path === 'tickets' || path === 'daily-installations') && req.method === 'POST') {
          const created = JSON.parse(amiraResponseBytes.toString('utf8')) as { ticket?: { id?: string }; installation?: { id?: string } };
          const id = path === 'tickets' ? created.ticket?.id : created.installation?.id;
          const table = path === 'tickets' ? 'tickets' : 'daily_installations';
          if (id) {
            const row = await db.query<{ branch_id: number | null }>(`SELECT branch_id FROM ${table} WHERE id=$1`, [id]);
            branch = row.rows[0]?.branch_id ?? null;
          }
        }
        amiraLivePublish(branch === null ? null : Number(branch));
      } catch (error) { console.error('AMIRA live notification failed (business action already succeeded)', error); }
    }

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "تعذر تنفيذ الطلب" });
  }
});

app.listen(port, "127.0.0.1", () => console.log(`Techno Fiber API listening on ${port}`));
