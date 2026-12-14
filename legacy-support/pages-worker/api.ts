interface Env { DB: D1Database }
interface User { id: number; username: string; name: string; role: string; active: number; permissions?: string; branch_id?: number | null; branch_name?: string | null; branch_logo_url?: string | null; branch_primary_color?: string | null; phone?: string | null; avatar_url?: string | null }

const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

const bytesToHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const hexToBytes = (hex: string) => new Uint8Array(hex.match(/.{1,2}/g)?.map((b) => parseInt(b, 16)) || []);
const randomHex = (length = 32) => { const bytes = new Uint8Array(length); crypto.getRandomValues(bytes); return bytesToHex(bytes); };

async function passwordHash(password: string, saltHex: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex), iterations: 100000 }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}

function cookie(request: Request, key: string) {
  const raw = request.headers.get("cookie") || "";
  return raw.split(";").map((v) => v.trim()).find((v) => v.startsWith(`${key}=`))?.slice(key.length + 1) || null;
}
const clientIp = (request: Request) => request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

async function currentUser(request: Request, env: Env): Promise<User | null> {
  const token = cookie(request, "tf_session");
  if (!token) return null;
  return env.DB.prepare(`SELECT u.id,u.username,u.name,u.role,u.active,u.permissions,u.branch_id,u.phone,u.avatar_url,b.name AS branch_name,b.logo_url AS branch_logo_url,b.primary_color AS branch_primary_color FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN branches b ON b.id=u.branch_id WHERE s.id=? AND s.expires_at > datetime('now') AND u.active=1`).bind(token).first<User>();
}

const isSystemManager = (user: User) => user.role === "admin" || user.role === "manager";
function can(user: User, section: string, level: "read" | "write") {
  if (isSystemManager(user)) return true;
  if (user.role !== "custom") return true;
  try {
    const permissions = JSON.parse(user.permissions || "{}") as Record<string, string>;
    const value = permissions[section] || "none";
    return level === "read" ? ["read", "write"].includes(value) : value === "write";
  } catch { return false; }
}
const roleForStage = (stage: string) => ({ programming: "programming_technician", customer: "customer_service_maintenance", installation_manager: "installation_manager", field: "field_technician", review: "installation_manager", archived: "admin" }[stage] || "admin");
const stageSourceLabel = (stage: string) => ({ programming: "الفني البرمجي", customer: "خدمة العملاء", installation_manager: "مدير المركبين", field: "فني التركيب", review: "مدير المركبين", archived: "مدير النظام" }[stage] || "النظام");
async function addNotification(env: Env, role: string, title: string, body: string, ticketId?: string, branchId?: number | null, recipientUserId?: number | null) { await env.DB.prepare("INSERT INTO notifications(recipient_role,title,body,ticket_id,branch_id,recipient_user_id) VALUES(?,?,?,?,?,?)").bind(role,title,body,ticketId || null,branchId || null,recipientUserId || null).run(); }
// Install into pages-worker/api.ts, immediately after addNotification declaration.
async function amiraRecordRoute(env: Env, id: string, stage: string,
  branchId: number | null | undefined, actor: User, event: 'created' | 'routed',
  technician?: string | null, selfHandled = false) {
  try {
    const role = stage === 'review' && selfHandled ? 'admin' : roleForStage(stage);
    const name = stage === 'field' ? String(technician || '').trim() : '';
    const assignee = name && branchId ? await env.DB.prepare(
      "SELECT u.id FROM users u JOIN user_branch_access a ON a.user_id=u.id AND a.branch_id=? WHERE u.name=? AND u.active=1 AND u.role='field_technician' ORDER BY u.id LIMIT 1"
    ).bind(branchId,name).first<{id:number}>() : null;
    // Increment cycle only for a new route; never mark work as received automatically.
    const row = await env.DB.prepare(`INSERT INTO amira_work_items
      (item_id,branch_id,stage,recipient_role,assigned_user_id,assigned_name,initial_snapshot)
      VALUES(?,?,?,?,?,?,false)
      ON CONFLICT(item_id) DO UPDATE SET
        branch_id=EXCLUDED.branch_id,stage=EXCLUDED.stage,recipient_role=EXCLUDED.recipient_role,
        assigned_user_id=EXCLUDED.assigned_user_id,assigned_name=EXCLUDED.assigned_name,
        cycle=amira_work_items.cycle+1,state='pending',assigned_at=now(),
        received_at=NULL,started_at=NULL,completed_at=NULL,
        initial_snapshot=false,updated_at=now()
      RETURNING cycle`).bind(id,branchId ?? null,stage,role,assignee?.id ?? null,name || null).first<{cycle:number}>();
    await env.DB.prepare(`INSERT INTO amira_work_events
      (item_id,cycle,event_type,stage,actor_user_id,actor_name,assignee_user_id,assignee_name,detail)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .bind(id,row?.cycle ?? 1,event,stage,actor.id,actor.name,assignee?.id ?? null,name || null,
        event === 'created' ? 'طلب جديد' : 'تحويل إلى مرحلة جديدة').run();
  } catch (error) {
    // Existing business workflow must not be made unavailable by monitoring.
    console.error('AMIRA followup route recording failed',id,error);
  }
}


const ticketFromRow = (r: Record<string, unknown>) => ({
  id: r.id, name: r.name, phone: r.phone, nationalId: r.national_id, package: r.package_name,
  speed: r.speed, subject: r.subject, notes: r.notes, result: r.result, diagnosis: r.diagnosis, tower: r.tower,
  status: r.status, stage: r.stage, technician: r.technician, location: r.location,
  receivedFrom: r.received_from,
  dishPhoto: r.dish_photo, speedPhoto: r.speed_photo, selfHandled: Number(r.self_handled || 0),
  branch: r.branch_name, createdBy: r.created_by, reopenCount: Number(r.reopen_count || 0), created: r.created_at, updated: r.updated_at,
});

const installationFromRow = (r: Record<string, unknown>) => ({
  id: r.id, name: r.name, phone: r.phone, package: r.package_name,
  location: r.location, technician: r.technician, status: r.status,
  stage: r.stage || "installation_manager", notes: r.notes, branch: r.branch_name, date: r.installation_date, created: r.created_at, updated: r.updated_at,
  createdBy: r.created_by,
});

async function ensureAdmin(env: Env) {
  const found = await env.DB.prepare("SELECT id FROM users LIMIT 1").first();
  if (found) return;
  const salt = randomHex(16);
  const hash = await passwordHash("technofiber", salt);
  await env.DB.prepare("INSERT INTO users(username,name,role,password_hash,password_salt) VALUES(?,?,?,?,?)")
    .bind("admin", "مدير النظام", "admin", hash, salt).run();
}

export async function onRequest({ request, env, params }: { request: Request; env: Env; params: { path?: string[] | string } }) {
  const method = request.method;
  const rawPath = Array.isArray(params.path) ? params.path.join("/") : (params.path || "");
  const path = rawPath.replace(/^\/+|\/+$/g, "");

  try {
    await ensureAdmin(env);

    if (path === "health") return json({ ok: true, service: "techno-fiber-api" });

    if (path === "auth/login" && method === "POST") {
      const body = await request.json<{ username?: string; password?: string; remember?: boolean }>();
      const ip = clientIp(request); const username = String(body.username || "");
      const failures = await env.DB.prepare("SELECT COUNT(*) AS count FROM login_attempts WHERE ip_address=? AND success=0 AND created_at > datetime('now','-15 minutes')").bind(ip).first<{count:number}>();
      if (Number(failures?.count || 0) >= 5) return json({ error: "تم إيقاف تسجيل الدخول مؤقتاً لمدة 15 دقيقة بسبب كثرة المحاولات الخاطئة" }, 429);
      const user = await env.DB.prepare("SELECT u.*,b.name AS branch_name FROM users u LEFT JOIN branches b ON b.id=u.branch_id WHERE u.username=? AND u.active=1").bind(body.username || "").first<Record<string, unknown>>();
      if (!user || await passwordHash(body.password || "", String(user.password_salt)) !== user.password_hash) { await env.DB.prepare("INSERT INTO login_attempts(username,ip_address,success) VALUES(?,?,0)").bind(username,ip).run(); return json({ error: "اسم المستخدم أو كلمة المرور غير صحيحة" }, 401); }
      await env.DB.prepare("DELETE FROM login_attempts WHERE ip_address=? AND success=0").bind(ip).run();
      await env.DB.prepare("INSERT INTO login_attempts(username,ip_address,success) VALUES(?,?,1)").bind(username,ip).run();
      const token = randomHex(32);
      const days = body.remember ? 30 : 1;
      await env.DB.prepare("INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,datetime('now',?))").bind(token, user.id, `+${days} days`).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id, user.name, "سجّل الدخول إلى النظام").run();
      const maxAge = body.remember ? `; Max-Age=${30 * 86400}` : "";
      return json({ user: { id: user.id, username: user.username, name: user.name, role: user.role, branch_name: user.branch_name, phone: user.phone, avatar_url: user.avatar_url } }, 200, { "set-cookie": `tf_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict${maxAge}` });
    }

    if (path === "auth/logout" && method === "POST") {
      const token = cookie(request, "tf_session");
      if (token) await env.DB.prepare("DELETE FROM sessions WHERE id=?").bind(token).run();
      return json({ ok: true }, 200, { "set-cookie": "tf_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" });
    }

    const user = await currentUser(request, env);
    if (!user) return json({ error: "يجب تسجيل الدخول" }, 401);
    if (path === "auth/me") return json({ user });
    if (path === "admin-password" && method === "POST") {
      if (user.role !== "admin") return json({ error: "هذا الإجراء مخصص لمدير النظام" }, 403);
      const body = await request.json<{ password?: string; security_phrase?: string }>();
      if (body.security_phrase !== "Abdullah Halabi") return json({ error: "عبارة الأمان غير صحيحة" }, 403);
      const password = String(body.password || ""); if (password.length < 8) return json({ error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" }, 400);
      const salt = randomHex(16); const hash = await passwordHash(password, salt);
      await env.DB.prepare("UPDATE users SET password_hash=?,password_salt=? WHERE id=?").bind(hash,salt,user.id).run();
      // A password change invalidates every previous login, including the
      // current browser session, so the new password is immediately required.
      await env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(user.id).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,"غيّر كلمة مرور مدير النظام باستخدام عبارة الأمان").run();
      return json({ ok: true });
    }
    if (path === "password-change-requests" && method === "POST") {
      const body = await request.json<{ password?: string }>();
      const password = String(body.password || "");
      if (password.length < 8) return json({ error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل" }, 400);
      const existing = await env.DB.prepare("SELECT id FROM password_change_requests WHERE user_id=? AND status='pending'").bind(user.id).first();
      if (existing) return json({ error: "لديك طلب تغيير كلمة مرور بانتظار موافقة المدير" }, 409);
      const salt = randomHex(16); const hash = await passwordHash(password, salt);
      await env.DB.prepare("INSERT INTO password_change_requests(user_id,password_hash,password_salt) VALUES(?,?,?)").bind(user.id,hash,salt).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,"طلب تغيير كلمة المرور").run();
      return json({ ok: true }, 201);
    }
    if (path === "password-change-requests" && method === "GET") {
      if (user.role !== "admin") return json({ error: "مراجعة الطلبات لمدير النظام فقط" }, 403);
      const rows = await env.DB.prepare("SELECT p.id,u.name,u.username,p.created_at FROM password_change_requests p JOIN users u ON u.id=p.user_id WHERE p.status='pending' ORDER BY p.id DESC").all();
      return json({ requests: rows.results });
    }
    const passwordRequest = path.match(/^password-change-requests\/(\d+)$/);
    if (passwordRequest && method === "PATCH") {
      if (user.role !== "admin") return json({ error: "مراجعة الطلبات لمدير النظام فقط" }, 403);
      const body = await request.json<{ approve?: boolean }>();
      const requestRow = await env.DB.prepare("SELECT user_id,password_hash,password_salt FROM password_change_requests WHERE id=? AND status='pending'").bind(Number(passwordRequest[1])).first<{user_id:number;password_hash:string;password_salt:string}>();
      if (!requestRow) return json({ error: "الطلب غير موجود أو تمت مراجعته" }, 404);
      if (body.approve) await env.DB.prepare("UPDATE users SET password_hash=?,password_salt=? WHERE id=?").bind(requestRow.password_hash,requestRow.password_salt,requestRow.user_id).run();
      await env.DB.prepare("UPDATE password_change_requests SET status=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?").bind(body.approve ? "approved" : "rejected",user.id,Number(passwordRequest[1])).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,body.approve ? "اعتمد طلب تغيير كلمة المرور" : "رفض طلب تغيير كلمة المرور").run();
      return json({ ok: true });
    }
    if (path === "settings" && method === "GET") { const rows = await env.DB.prepare("SELECT setting_key,setting_value FROM app_settings").all<{setting_key:string;setting_value:string}>(); return json({ settings: Object.fromEntries(rows.results.map((r) => [r.setting_key, r.setting_value])) }); }
    if (path === "settings" && method === "PUT") { if (user.role !== "admin") return json({ error: "إعدادات النظام لمدير النظام فقط" }, 403); const body = await request.json<Record<string,string>>(); await env.DB.batch(Object.entries(body).map(([key,value]) => env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP").bind(key,value))); return json({ ok: true }); }
    const navigationTargets = ["dashboard", "tickets", "installations", "new-ticket", "pending", "completed", "archive", "accounts", "audit", "settings"];
    if (path === "navigation-items" && method === "GET") { const rows = await env.DB.prepare("SELECT id,label,target,sort_order,allowed_roles FROM navigation_items ORDER BY sort_order,id").all<Record<string, unknown>>(); return json({ items: rows.results.map((row) => ({ ...row, allowed_roles: JSON.parse(String(row.allowed_roles || "[]")) })) }); }
    if (path === "navigation-items" && method === "POST") {
      if (user.role !== "admin") return json({ error: "تعديل القائمة لمدير النظام فقط" }, 403);
      const body = await request.json<{ label?: string; target?: string; allowed_roles?: string[] }>(); const label = String(body.label || "").trim(); const target = String(body.target || ""); const allowedRoles = Array.isArray(body.allowed_roles) ? [...new Set(body.allowed_roles)] : [];
      if (!label || label.length > 60 || !navigationTargets.includes(target) || allowedRoles.some((role) => !["admin", "customer_service_maintenance", "customer_service_installations", "programming_technician", "installation_manager", "field_technician", "custom"].includes(role))) return json({ error: "بيانات عنصر القائمة غير صالحة" }, 400);
      const sortOrder = Number((await env.DB.prepare("SELECT COALESCE(MAX(sort_order),0)+1 AS next_order FROM navigation_items").first<{ next_order: number }>())?.next_order || 1);
      const result = await env.DB.prepare("INSERT INTO navigation_items(label,target,sort_order,allowed_roles) VALUES(?,?,?,?)").bind(label,target,sortOrder,JSON.stringify(allowedRoles)).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`أضاف عنصراً للقائمة الجانبية: ${label}`).run();
      return json({ item: { id: result.meta.last_row_id, label, target, sort_order: sortOrder, allowed_roles: allowedRoles } }, 201);
    }
    const navigationItem = path.match(/^navigation-items\/(\d+)$/);
    if (navigationItem && method === "PATCH") {
      if (user.role !== "admin") return json({ error: "تعديل القائمة لمدير النظام فقط" }, 403);
      const body = await request.json<{ label?: string; target?: string; allowed_roles?: string[] }>(); const label = String(body.label || "").trim(); const target = String(body.target || ""); const allowedRoles = Array.isArray(body.allowed_roles) ? [...new Set(body.allowed_roles)] : [];
      if (!label || label.length > 60 || !navigationTargets.includes(target) || allowedRoles.some((role) => !["admin", "customer_service_maintenance", "customer_service_installations", "programming_technician", "installation_manager", "field_technician", "custom"].includes(role))) return json({ error: "بيانات عنصر القائمة غير صالحة" }, 400);
      await env.DB.prepare("UPDATE navigation_items SET label=?,target=?,allowed_roles=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(label,target,JSON.stringify(allowedRoles),Number(navigationItem[1])).run();
      return json({ ok: true });
    }
    if (navigationItem && method === "DELETE") {
      if (user.role !== "admin") return json({ error: "تعديل القائمة لمدير النظام فقط" }, 403);
      await env.DB.prepare("DELETE FROM navigation_items WHERE id=?").bind(Number(navigationItem[1])).run();
      return json({ ok: true });
    }
    const optionKeys = ["packages", "subjects", "statuses", "inspection_results", "technical_diagnoses", "postponement_reasons"];
    if (path === "option-lists" && method === "GET") {
      const key = new URL(request.url).searchParams.get("key");
      if (key && !optionKeys.includes(key)) return json({ error: "نوع القائمة غير صالح" }, 400);
      const query = key ? env.DB.prepare("SELECT id,label,sort_order FROM option_lists WHERE list_key=? AND active=1 ORDER BY sort_order,id").bind(key) : env.DB.prepare("SELECT id,list_key,label,sort_order FROM option_lists WHERE active=1 ORDER BY list_key,sort_order,id");
      const rows = await query.all();
      return json({ options: rows.results });
    }
    if (path === "option-lists" && method === "POST") {
      if (user.role !== "admin") return json({ error: "تعديل القوائم لمدير النظام فقط" }, 403);
      const body = await request.json<{ key?: string; label?: string }>();
      const key = String(body.key || ""); const label = String(body.label || "").trim();
      if (!optionKeys.includes(key) || !label || label.length > 100) return json({ error: "البيانات المدخلة غير صالحة" }, 400);
      const sortOrder = Number((await env.DB.prepare("SELECT COALESCE(MAX(sort_order),0)+1 AS next_order FROM option_lists WHERE list_key=?").bind(key).first<{ next_order: number }>())?.next_order || 1);
      const result = await env.DB.prepare("INSERT INTO option_lists(list_key,label,sort_order) VALUES(?,?,?)").bind(key,label,sortOrder).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`أضاف خياراً إلى قائمة ${key}`).run();
      return json({ option: { id: result.meta.last_row_id, label, sort_order: sortOrder } }, 201);
    }
    const optionDelete = path.match(/^option-lists\/(\d+)$/);
    if (optionDelete && method === "DELETE") {
      if (user.role !== "admin") return json({ error: "تعديل القوائم لمدير النظام فقط" }, 403);
      await env.DB.prepare("DELETE FROM option_lists WHERE id=?").bind(Number(optionDelete[1])).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,"حذف خياراً من القوائم التشغيلية").run();
      return json({ ok: true });
    }
    const customFieldScope = ["tickets", "installations", "both"];
    const customFieldTypes = ["text", "select"];
    const parseField = (row: Record<string, unknown>) => ({ ...row, required: Number(row.required || 0), active: Number(row.active || 0), options: (() => { try { const parsed = JSON.parse(String(row.options_json || "[]")); return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : []; } catch { return []; } })() });
    if (path === "custom-fields" && method === "GET") {
      const scope = new URL(request.url).searchParams.get("scope");
      if (scope && !["tickets", "installations"].includes(scope)) return json({ error: "مكان الظهور غير صالح" }, 400);
      const query = scope ? env.DB.prepare("SELECT * FROM custom_fields WHERE active=1 AND (scope=? OR scope='both') ORDER BY sort_order,id").bind(scope) : env.DB.prepare("SELECT * FROM custom_fields ORDER BY sort_order,id");
      const rows = await query.all<Record<string, unknown>>();
      return json({ fields: rows.results.map(parseField) });
    }
    if (path === "custom-fields" && method === "POST") {
      if (user.role !== "admin") return json({ error: "إدارة الحقول المخصصة لمدير النظام فقط" }, 403);
      const body = await request.json<{ label?: string; field_type?: string; scope?: string; required?: boolean; options?: string[]; sort_order?: number }>();
      const label = String(body.label || "").trim(); const fieldType = String(body.field_type || "text"); const scope = String(body.scope || "tickets");
      const options = Array.isArray(body.options) ? [...new Set(body.options.map((item) => String(item).trim()).filter(Boolean))] : [];
      if (!label || label.length > 80 || !customFieldTypes.includes(fieldType) || !customFieldScope.includes(scope) || (fieldType === "select" && !options.length)) return json({ error: "بيانات الحقل المخصص غير صالحة" }, 400);
      const sortOrder = Number.isInteger(body.sort_order) ? Number(body.sort_order) : Number((await env.DB.prepare("SELECT COALESCE(MAX(sort_order),0)+1 AS next_order FROM custom_fields").first<{ next_order: number }>())?.next_order || 1);
      const result = await env.DB.prepare("INSERT INTO custom_fields(label,field_type,scope,required,options_json,sort_order) VALUES(?,?,?,?,?,?)").bind(label,fieldType,scope,body.required ? 1 : 0,JSON.stringify(options),sortOrder).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`أضاف حقلاً مخصصاً: ${label}`).run();
      return json({ field: { id: result.meta.last_row_id, label, field_type: fieldType, scope, required: body.required ? 1 : 0, active: 1, options, sort_order: sortOrder } }, 201);
    }
    const customFieldMatch = path.match(/^custom-fields\/(\d+)$/);
    if (customFieldMatch && method === "PATCH") {
      if (user.role !== "admin") return json({ error: "إدارة الحقول المخصصة لمدير النظام فقط" }, 403);
      const body = await request.json<{ label?: string; field_type?: string; scope?: string; required?: boolean; options?: string[]; sort_order?: number; active?: boolean }>();
      const existing = await env.DB.prepare("SELECT * FROM custom_fields WHERE id=?").bind(Number(customFieldMatch[1])).first<Record<string, unknown>>();
      if (!existing) return json({ error: "الحقل غير موجود" }, 404);
      const label = body.label === undefined ? String(existing.label) : String(body.label).trim(); const fieldType = body.field_type === undefined ? String(existing.field_type) : String(body.field_type); const scope = body.scope === undefined ? String(existing.scope) : String(body.scope);
      const options = body.options === undefined ? parseField(existing).options : [...new Set(body.options.map((item) => String(item).trim()).filter(Boolean))];
      if (!label || label.length > 80 || !customFieldTypes.includes(fieldType) || !customFieldScope.includes(scope) || (fieldType === "select" && !options.length)) return json({ error: "بيانات الحقل المخصص غير صالحة" }, 400);
      await env.DB.prepare("UPDATE custom_fields SET label=?,field_type=?,scope=?,required=?,options_json=?,sort_order=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(label,fieldType,scope,body.required === undefined ? Number(existing.required || 0) : body.required ? 1 : 0,JSON.stringify(options),body.sort_order === undefined ? Number(existing.sort_order || 0) : Number(body.sort_order),body.active === undefined ? Number(existing.active || 0) : body.active ? 1 : 0,Number(customFieldMatch[1])).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`عدّل حقلاً مخصصاً: ${label}`).run();
      return json({ ok: true });
    }
    if (customFieldMatch && method === "DELETE") {
      if (user.role !== "admin") return json({ error: "إدارة الحقول المخصصة لمدير النظام فقط" }, 403);
      await env.DB.prepare("UPDATE custom_fields SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(Number(customFieldMatch[1])).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,"عطّل حقلاً مخصصاً مع الإبقاء على بياناته السابقة").run();
      return json({ ok: true });
    }
    if (path === "notifications" && method === "GET") { const scope = user.role === "admin" ? "((recipient_role=? OR recipient_role='all') AND recipient_user_id IS NULL OR recipient_user_id=?)" : "(((recipient_role=? OR recipient_role='all') AND recipient_user_id IS NULL) OR recipient_user_id=?) AND branch_id IN (SELECT branch_id FROM user_branch_access WHERE user_id=?)"; const rows = await env.DB.prepare(`SELECT id,title,body,ticket_id,is_read,created_at FROM notifications WHERE ${scope} ORDER BY id DESC LIMIT 50`).bind(...(user.role === "admin" ? [user.role,user.id] : [user.role,user.id,user.id])).all(); return json({ notifications: rows.results }); }
    if (path === "notifications/read-all" && method === "PATCH") { const scope = user.role === "admin" ? "(((recipient_role=? OR recipient_role='all') AND recipient_user_id IS NULL) OR recipient_user_id=?) AND is_read=0" : "(((recipient_role=? OR recipient_role='all') AND recipient_user_id IS NULL) OR recipient_user_id=?) AND branch_id IN (SELECT branch_id FROM user_branch_access WHERE user_id=?) AND is_read=0"; await env.DB.prepare(`UPDATE notifications SET is_read=1,read_at=CURRENT_TIMESTAMP WHERE ${scope}`).bind(...(user.role === "admin" ? [user.role,user.id] : [user.role,user.id,user.id])).run(); return json({ ok: true }); }

    if (path === "field-technicians" && method === "GET") {
      const rows = user.role === "admin" ? await env.DB.prepare("SELECT id,name,username FROM users WHERE role='field_technician' AND active=1 ORDER BY name").all() : await env.DB.prepare("SELECT id,name,username FROM users WHERE role='field_technician' AND active=1 AND branch_id IN (SELECT branch_id FROM user_branch_access WHERE user_id=?) ORDER BY name").bind(user.id).all();
      return json({ technicians: rows.results });
    }
    if (path === "login-attempts" && method === "GET") {
      if (user.role !== "admin") return json({ error: "سجل الدخول لمدير النظام فقط" }, 403);
      const rows = await env.DB.prepare("SELECT username,ip_address,success,created_at FROM login_attempts ORDER BY id DESC LIMIT 100").all();
      return json({ attempts: rows.results });
    }
    if (path === "branches" && method === "GET") {
      const rows = isSystemManager(user)
        ? await env.DB.prepare("SELECT id,name,active,logo_url,primary_color FROM branches ORDER BY active DESC,name").all()
        : await env.DB.prepare("SELECT id,name,active,logo_url,primary_color FROM branches WHERE active=1 AND id IN (SELECT branch_id FROM user_branch_access WHERE user_id=?) ORDER BY name").bind(user.id).all();
      return json({ branches: rows.results });
    }
    if (path === "branches" && method === "POST") {
      if (user.role !== "admin") return json({ error: "إدارة الفروع لمدير النظام فقط" }, 403);
      const body = await request.json<{ name?: string; logo_url?: string; primary_color?: string }>(); const name = String(body.name || "").trim();
      const color = /^#[0-9a-fA-F]{6}$/.test(String(body.primary_color || "")) ? String(body.primary_color) : "#e5292f";
      const logoUrl = String(body.logo_url || "").trim() || null;
      if (!name || name.length > 80) return json({ error: "اسم الفرع غير صالح" }, 400);
      const result = await env.DB.prepare("INSERT INTO branches(name,logo_url,primary_color) VALUES(?,?,?)").bind(name,logoUrl,color).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`أنشأ الفرع ${name}`).run();
      return json({ branch: { id: result.meta.last_row_id, name, active: 1, logo_url: logoUrl, primary_color: color } }, 201);
    }
    const branchMatch = path.match(/^branches\/(\d+)$/);
    if (branchMatch && method === "PATCH") {
      if (user.role !== "admin") return json({ error: "إدارة الفروع لمدير النظام فقط" }, 403);
      const body = await request.json<{ name?: string; logo_url?: string; primary_color?: string; active?: boolean }>();
      const existing = await env.DB.prepare("SELECT id,name FROM branches WHERE id=?").bind(Number(branchMatch[1])).first<{id:number;name:string}>();
      if (!existing) return json({ error: "الفرع غير موجود" }, 404);
      const name = body.name === undefined ? existing.name : String(body.name).trim();
      const color = body.primary_color === undefined ? undefined : /^#[0-9a-fA-F]{6}$/.test(body.primary_color) ? body.primary_color : null;
      if (!name || name.length > 80 || color === null) return json({ error: "بيانات الفرع غير صالحة" }, 400);
      const fields = ["name=?"]; const values: Array<string|number|null> = [name];
      if (body.logo_url !== undefined) { fields.push("logo_url=?"); values.push(String(body.logo_url).trim() || null); }
      if (color !== undefined) { fields.push("primary_color=?"); values.push(color); }
      if (body.active !== undefined) { fields.push("active=?"); values.push(body.active ? 1 : 0); }
      await env.DB.prepare(`UPDATE branches SET ${fields.join(",")} WHERE id=?`).bind(...values,Number(branchMatch[1])).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`${body.active === false ? "عطّل" : "عدّل"} الفرع ${name}`).run();
      return json({ ok: true });
    }
    if (branchMatch && method === "DELETE") {
      if (user.role !== "admin") return json({ error: "حذف الفروع لمدير النظام فقط" }, 403);
      const branchId = Number(branchMatch[1]);
      const branch = await env.DB.prepare("SELECT id,name FROM branches WHERE id=?").bind(branchId).first<{id:number;name:string}>();
      if (!branch) return json({ error: "الفرع غير موجود" }, 404);
      const usage = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM users WHERE branch_id=?) AS users_count,(SELECT COUNT(*) FROM tickets WHERE branch_id=?) AS tickets_count,(SELECT COUNT(*) FROM daily_installations WHERE branch_id=?) AS installations_count").bind(branchId,branchId,branchId).first<{users_count:number;tickets_count:number;installations_count:number}>();
      if (Number(usage?.users_count || 0) || Number(usage?.tickets_count || 0) || Number(usage?.installations_count || 0)) return json({ error: "لا يمكن حذف فرع مرتبط بحسابات أو طلبات. عطّله للحفاظ على البيانات." }, 409);
      await env.DB.prepare("DELETE FROM branches WHERE id=?").bind(branchId).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`حذف الفرع الفارغ ${branch.name}`).run();
      return json({ ok: true });
    }

    // Branch-wide read-only summary. NEVER reuse the role-stage filtered /tickets route for counters.
    // Existing navigation configuration still determines if this user may view the home page.
    if (path === "dashboard-summary" && method === "GET") {
      if (!can(user, "dashboard", "read")) return json({ error: "ليس لديك صلاحية رؤية الرئيسية" }, 403);
      const navSettings = await env.DB.prepare(
        "SELECT setting_key,setting_value FROM app_settings WHERE setting_key IN ('nav_visible_dashboard','nav_roles_dashboard')"
      ).all<{setting_key:string;setting_value:string}>();
      const navConfig = Object.fromEntries(navSettings.results.map((r) => [r.setting_key, r.setting_value]));
      if (navConfig.nav_visible_dashboard === "false") return json({ error: "الرئيسية مخفية من إعدادات النظام" }, 403);
      let allowedRoles: string[] = [];
      try {
        const roles = JSON.parse(navConfig.nav_roles_dashboard || "[]") as unknown;
        if (Array.isArray(roles)) allowedRoles = roles.filter((role): role is string => typeof role === "string");
      } catch { return json({ error: "إعدادات صلاحية الرئيسية غير صالحة" }, 403); }
      if (allowedRoles.length && !allowedRoles.includes(user.role)) return json({ error: "الرئيسية غير متاحة لهذا الدور" }, 403);

      const adminScope = isSystemManager(user);
      const rawBranchId = new URL(request.url).searchParams.get("branch_id");
      const branchId = adminScope && rawBranchId && /^[1-9]\d*$/.test(rawBranchId) ? Number(rawBranchId) : 0;
      // Includes the assigned primary branch plus explicit branch grants, but NO other branch.
      const clauses = [
        !adminScope ? "t.branch_id IN (SELECT branch_id FROM user_branch_access WHERE user_id=? UNION SELECT branch_id FROM users WHERE id=? AND branch_id IS NOT NULL)" : "",
        adminScope && branchId > 0 && Number.isSafeInteger(branchId) ? "t.branch_id=?" : "",
      ].filter(Boolean);
      const binds = [...(!adminScope ? [user.id, user.id] : []), ...(adminScope && branchId > 0 && Number.isSafeInteger(branchId) ? [branchId] : [])];
      const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
      const countQuery = env.DB.prepare(`SELECT
        COUNT(CASE WHEN t.stage <> 'archived' THEN 1 END) AS active,
        COUNT(CASE WHEN t.stage='programming' THEN 1 END) AS programming,
        COUNT(CASE WHEN t.stage='customer' THEN 1 END) AS customer,
        COUNT(CASE WHEN t.stage='review' THEN 1 END) AS review,
        COUNT(CASE WHEN t.stage='installation_manager' THEN 1 END) AS installation_manager,
        COUNT(CASE WHEN t.stage='field' THEN 1 END) AS field,
        COUNT(CASE WHEN t.stage='archived' THEN 1 END) AS archived
        FROM tickets t${where}`);
      const counts = binds.length ? await countQuery.bind(...binds).first<Record<string,number>>() : await countQuery.first<Record<string,number>>();
      const recentQuery = env.DB.prepare(`SELECT t.id,t.name,t.subject,t.status,t.stage,t.updated_at
        FROM tickets t${where}${where ? " AND" : " WHERE"} t.stage <> 'archived'
        ORDER BY t.updated_at DESC,t.id DESC LIMIT 4`);
      const recentRows = binds.length ? await recentQuery.bind(...binds).all<Record<string,unknown>>() : await recentQuery.all<Record<string,unknown>>();
      const dashboard = {
        active: Number(counts?.active || 0), programming: Number(counts?.programming || 0),
        customer: Number(counts?.customer || 0), review: Number(counts?.review || 0),
        installation_manager: Number(counts?.installation_manager || 0), field: Number(counts?.field || 0),
        archived: Number(counts?.archived || 0),
        recent: recentRows.results.map((t) => ({ id: t.id, name: t.name, subject: t.subject,
          status: t.status, stage: t.stage, updated: t.updated_at })),
      };
      return json({ dashboard }, 200, { "cache-control": "no-store" });
    }

    if (path === "tickets" && method === "GET") {
      if (!can(user, "tickets", "read") && !can(user, "archive", "read")) return json({ error: "لا تملك صلاحية قراءة الطلبات أو الأرشيف" }, 403);
      const scoped = !isSystemManager(user);
      const selectedBranchId = isSystemManager(user) ? Number(new URL(request.url).searchParams.get("branch_id") || 0) : 0;
      // كل دور يرى الطلبات غير المنجزة الخاصة بمرحلته، وليس فقط الطلبات التي أنشأها.
      // خدمة العملاء تحتفظ أيضاً برؤية طلباتها التي أنشأتها بعد تحويلها، للمتابعة فقط.
      // مدير المركبين يحتفظ برؤية طلبات الفنيين لكي يستطيع إعادة التعيين أو تنفيذ المهمة بنفسه.
      const roleStageClause: Record<string, string> = {
        programming_technician: "(t.stage='programming' OR t.stage='archived')",
        customer_service_maintenance: "(t.stage IN ('customer','review','archived') OR t.created_by=?)",
        customer_service_installations: "(t.stage IN ('customer','review','archived') OR t.created_by=?)",
        installation_manager: "t.stage IN ('installation_manager','field','review','archived')",
        field_technician: "t.stage IN ('field','archived')",
      };
      const clauses = [scoped ? "t.branch_id IN (SELECT branch_id FROM user_branch_access WHERE user_id=?)" : "", selectedBranchId > 0 ? "t.branch_id=?" : "", roleStageClause[user.role] || (!can(user, "tickets", "read") ? "t.stage='archived'" : ""), user.role === "field_technician" ? "(t.stage='archived' OR t.technician=?)" : ""].filter(Boolean);
      const query = env.DB.prepare(`SELECT t.*,b.name AS branch_name,(SELECT COUNT(*) FROM audit_log al WHERE al.ticket_id=t.id AND al.action LIKE 'إعادة فتح من الأرشيف%') AS reopen_count FROM tickets t LEFT JOIN branches b ON b.id=t.branch_id${clauses.length ? ` WHERE ${clauses.join(" AND ")}` : ""} ORDER BY t.updated_at DESC`);
      const customerTracking = ["customer_service_maintenance", "customer_service_installations"].includes(user.role);
      const bindings = [...(scoped ? [user.id] : []), ...(selectedBranchId > 0 ? [selectedBranchId] : []), ...(customerTracking ? [user.id] : []), ...(user.role === "field_technician" ? [user.name] : [])];
      const result = bindings.length ? await query.bind(...bindings).all<Record<string, unknown>>() : await query.all<Record<string, unknown>>();
      return json({ tickets: result.results.map(ticketFromRow) });
    }

    if (path === "tickets" && method === "POST") {
      if (!can(user, "new_ticket", "write")) return json({ error: "لا تملك صلاحية إنشاء الطلبات" }, 403);
      const b = await request.json<Record<string, string>>();
      const seq = Number((await env.DB.prepare(
        "SELECT nextval('public.amira_ticket_number_seq') AS seq"
      ).first<{seq:number|string}>())?.seq);
      const id = `TF-${String(seq).padStart(4, "0")}`;
      if (user.role !== "admin" && !user.branch_id) return json({ error: "الحساب غير مرتبط بفرع" }, 403);
      await env.DB.prepare(`INSERT INTO tickets(id,name,phone,national_id,package_name,speed,subject,notes,result,diagnosis,tower,status,stage,technician,location,received_from,created_by,branch_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id,b.name,b.phone,b.nationalId,b.package,b.speed,b.subject,b.notes||"","قيد الفحص","—",b.tower||"","مفتوح","programming",b.technician||null,b.location||null,"خدمة العملاء",user.id,user.branch_id || null).run();
      const amiraWaCreatedAudit = await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?) RETURNING id").bind(user.id,user.name,"أنشأ طلب صيانة جديد",id).first<{id:number}>();
      await addNotification(env, "programming_technician", "طلب صيانة جديد", `${id} — ${b.subject}`, id, user.branch_id);
      await amiraRecordRoute(env,id,'programming',user.branch_id,user,'created');
      const created = await env.DB.prepare("SELECT * FROM tickets WHERE id=?").bind(id).first<Record<string, unknown>>();

      // AMIRA WA PREVIEW OUTBOX V1
      // Queue only trusted preview-origin actions; never send here.
      if (
        amiraWaCreatedAudit?.id &&
        ["admin",
         "customer_service_maintenance",
         "customer_service_installations"].includes(user.role) &&
        (env as any).AMIRA_WA_OUTBOX_MODE === "live"
      ) {
        try {
          await env.DB.prepare(
            "INSERT INTO public.amira_wa_outbox(event_key,ticket_id,event_type,payload,delivery_mode) " +
            "VALUES(?,?,?,CAST(? AS jsonb),'live') ON CONFLICT(event_key) DO NOTHING"
          ).bind(
            "audit:" + amiraWaCreatedAudit.id,
            id,
            "created",
            // AMIRA WA PAYLOAD V1
            JSON.stringify({
              ticketId: id,
              name: created?.name,
              nationalId: created?.national_id,
              tower: created?.tower,
              speed: created?.speed,
              subject: created?.subject,
              notes: created?.notes,
              result: created?.result,
              diagnosis: created?.diagnosis,
              actorName: user.name,
              stage: created?.stage
            })
          ).run();
        } catch (error) {
          console.error("AMIRA WA outbox create failed", error);
        }
      }
      return json({ ticket: ticketFromRow(created!) }, 201);
    }

    if (path === "daily-installations" && method === "GET") {
      if (!can(user, "installations", "read")) return json({ error: "لا تملك صلاحية قراءة التركيبات" }, 403);
      const scoped = !isSystemManager(user);
      const selectedBranchId = isSystemManager(user) ? Number(new URL(request.url).searchParams.get("branch_id") || 0) : 0;
      const clauses = [scoped ? "d.branch_id IN (SELECT branch_id FROM user_branch_access WHERE user_id=?)" : "", selectedBranchId > 0 ? "d.branch_id=?" : "", user.role === "field_technician" ? "d.stage='field' AND d.technician=?" : ""].filter(Boolean);
      const query = env.DB.prepare(`SELECT d.*,b.name AS branch_name FROM daily_installations d LEFT JOIN branches b ON b.id=d.branch_id${clauses.length ? ` WHERE ${clauses.join(" AND ")}` : ""} ORDER BY d.installation_date DESC, d.updated_at DESC`);
      const bindings = [...(scoped ? [user.id] : []), ...(selectedBranchId > 0 ? [selectedBranchId] : []), ...(user.role === "field_technician" ? [user.name] : [])];
      const result = bindings.length ? await query.bind(...bindings).all<Record<string, unknown>>() : await query.all<Record<string, unknown>>();
      return json({ installations: result.results.map(installationFromRow) });
    }

    if (path === "daily-installations" && method === "POST") {
      if (!can(user, "installations", "write")) return json({ error: "لا تملك صلاحية إضافة تركيب" }, 403);
      const b = await request.json<Record<string, string>>();
      if (!b.name?.trim() || !b.phone?.trim() || !b.date) return json({ error: "الاسم والهاتف وتاريخ التركيب مطلوبة" }, 400);
      const seq = Number((await env.DB.prepare("SELECT COUNT(*) count FROM daily_installations").first<{count:number}>())?.count || 0) + 1;
      const id = `IN-${String(seq).padStart(4, "0")}`;
      if (user.role !== "admin" && !user.branch_id) return json({ error: "الحساب غير مرتبط بفرع" }, 403);
      // كل طلب تركيب جديد يمر أولاً بمدير المركبين؛ لا يُعيّن الفني عند الإنشاء.
      const stage = "installation_manager";
      const technician = "";
      await env.DB.prepare(`INSERT INTO daily_installations(id,name,phone,package_name,location,technician,status,stage,notes,installation_date,created_by,branch_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id,b.name.trim(),b.phone.trim(),b.package||"",b.location||"",technician,b.status||"قيد التنفيذ",stage,b.notes||"",b.date,user.id,user.branch_id || null).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?)").bind(user.id,user.name,"أضاف تركيباً يومياً",id).run();
      await addNotification(env, "installation_manager", "تركيب جديد بانتظار التعيين", `${id} — ${b.name.trim()}`, id, user.branch_id);
      await amiraRecordRoute(env,id,'installation_manager',user.branch_id,user,'created');
      const created = await env.DB.prepare("SELECT * FROM daily_installations WHERE id=?").bind(id).first<Record<string, unknown>>();
      return json({ installation: installationFromRow(created!) }, 201);
    }

    if (path === "deletion-requests" && method === "GET") {
      if (user.role !== "admin") return json({ error: "طلبات الحذف لمدير النظام فقط" }, 403);
      const rows = await env.DB.prepare("SELECT * FROM deletion_requests WHERE status='pending' ORDER BY created_at DESC").all();
      return json({ requests: rows.results });
    }
    if (path === "deletion-requests" && method === "POST") {
      const b = await request.json<{ itemType?: string; itemId?: string; reason?: string }>();
      const itemType = b.itemType === "installation" ? "installation" : b.itemType === "ticket" ? "ticket" : "";
      const itemId = String(b.itemId || "").trim();
      if (!itemType || !itemId) return json({ error: "بيانات طلب الحذف غير صالحة" }, 400);
      const source = itemType === "ticket" ? "tickets" : "daily_installations";
      const record = await env.DB.prepare(`SELECT created_by,branch_id FROM ${source} WHERE id=?`).bind(itemId).first<{created_by:number;branch_id:number}>();
      if (!record) return json({ error: "السجل غير موجود" }, 404);
      if (user.role !== "admin" && record.created_by !== user.id) return json({ error: "يمكنك طلب حذف السجل الذي أنشأته فقط" }, 403);
      const pending = await env.DB.prepare("SELECT id FROM deletion_requests WHERE item_type=? AND item_id=? AND status='pending'").bind(itemType,itemId).first();
      if (pending) return json({ error: "يوجد طلب حذف قيد المراجعة لهذا السجل" }, 409);
      await env.DB.prepare("INSERT INTO deletion_requests(item_type,item_id,requested_by,requested_by_name,reason) VALUES(?,?,?,?,?)").bind(itemType,itemId,user.id,user.name,String(b.reason || "").trim()).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?)").bind(user.id,user.name,`طلب حذف ${itemType === "ticket" ? "طلب صيانة" : "تركيب يومي"}`,itemId).run();
      await addNotification(env,"admin","طلب حذف بانتظار الموافقة",`${user.name} طلب حذف ${itemId}`,itemId,record.branch_id);
      return json({ ok: true }, 201);
    }
    const deletionRequestMatch = path.match(/^deletion-requests\/(\d+)$/);
    if (deletionRequestMatch && method === "PATCH") {
      if (user.role !== "admin") return json({ error: "اعتماد الحذف من صلاحية مدير النظام فقط" }, 403);
      const b = await request.json<{ decision?: string }>();
      if (!["approved", "rejected"].includes(String(b.decision))) return json({ error: "القرار غير صالح" }, 400);
      const requestRow = await env.DB.prepare("SELECT * FROM deletion_requests WHERE id=? AND status='pending'").bind(Number(deletionRequestMatch[1])).first<{id:number;item_type:string;item_id:string}>();
      if (!requestRow) return json({ error: "طلب الحذف غير موجود أو تمت مراجعته" }, 404);
      const approved = b.decision === "approved";
      if (approved) {
        if (requestRow.item_type === "ticket") { await env.DB.prepare("DELETE FROM ticket_edit_locks WHERE ticket_id=?").bind(requestRow.item_id).run(); await env.DB.prepare("DELETE FROM tickets WHERE id=?").bind(requestRow.item_id).run(); }
        else await env.DB.prepare("DELETE FROM daily_installations WHERE id=?").bind(requestRow.item_id).run();
      }
      await env.DB.prepare("UPDATE deletion_requests SET status=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?").bind(b.decision,user.id,requestRow.id).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?)").bind(user.id,user.name,`${approved ? "اعتمد" : "رفض"} طلب حذف`,requestRow.item_id).run();
      return json({ ok: true, deleted: approved });
    }

    // AMIRA ARCHIVE REOPEN V2: server-side authorization and atomic stage transition.
    const archiveReopenMatch = path.match(/^tickets\/(TF-\d+)\/reopen$/);
    if (archiveReopenMatch && method === "POST") {
      if (!can(user, "archive", "read")) return json({ error: "لا تملك صلاحية الدخول للأرشيف" }, 403);
      const navSetting = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='nav_visible_archive'").first<{setting_value:string}>();
      if (navSetting?.setting_value === "false") return json({ error: "قسم الأرشيف غير متاح" }, 403);
      const rolesSetting = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='nav_roles_archive'").first<{setting_value:string}>();
      let allowedRoles: string[] = [];
      try { allowedRoles = JSON.parse(rolesSetting?.setting_value || "[]"); } catch { return json({error:"إعدادات صلاحيات الأرشيف غير صالحة"},403); }
      if (allowedRoles.length && !allowedRoles.includes(user.role)) return json({error:"ليس لديك صلاحية الوصول للأرشيف"},403);
      const payload = await request.json<{reason?:unknown}>().catch(() => ({} as {reason?:unknown}));
      if (payload.reason !== undefined && typeof payload.reason !== "string") return json({error:"سبب إعادة الفتح غير صالح"},400);
      const reason = String(payload.reason || "").trim();
      if (reason.length > 1000) return json({error:"سبب إعادة الفتح طويل جداً"},400);
      const id = archiveReopenMatch[1];
      const existing = await env.DB.prepare("SELECT branch_id,stage FROM tickets WHERE id=?").bind(id).first<{branch_id:number|null;stage:string}>();
      if (!existing) return json({error:"الطلب غير موجود"},404);
      if (!isSystemManager(user)) {
        if (!existing.branch_id) return json({error:"الطلب غير مرتبط بفرع مصرح"},403);
        const branchAccess = await env.DB.prepare("SELECT 1 FROM user_branch_access WHERE user_id=? AND branch_id=? UNION SELECT 1 FROM users WHERE id=? AND branch_id=?").bind(user.id,existing.branch_id,user.id,existing.branch_id).first();
        if (!branchAccess) return json({error:"لا تملك صلاحية هذا الفرع"},403);
      }
      if (existing.stage !== "archived") return json({error:"هذا الطلب ليس مؤرشفاً أو تمت إعادة فتحه مسبقاً"},409);
      // Conditional update is safe when two authorized users click simultaneously.
      const updated = await env.DB.prepare("UPDATE tickets SET stage='programming',status='مفتوح',updated_at=CURRENT_TIMESTAMP WHERE id=? AND stage='archived' RETURNING *").bind(id).first<Record<string,unknown>>();
      if (!updated) return json({error:"تمت إعادة فتح الطلب مسبقاً"},409);
      // Auxiliary notifications must not roll back a successfully reopened ticket.
      let amiraWaReopenAudit: {id:number} | null = null;
      try {
        amiraWaReopenAudit = await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?) RETURNING id")
          .bind(user.id,user.name,`إعادة فتح من الأرشيف وتحويل للفني البرمجي${reason ? ' — '+reason : ''}`,id)
          .first<{id:number}>();
      } catch (error) { console.error('AMIRA archive reopen audit failed',error); }
      try { await addNotification(env,"programming_technician","طلب مُعاد فتحه من الأرشيف",`${id} — أعاده ${user.name}${reason ? ' — '+reason : ''}`,id,existing.branch_id); }
      catch (error) { console.error('AMIRA archive reopen notification failed',error); }
      await amiraRecordRoute(env,id,'programming',existing.branch_id,user,'routed');
      const full = await env.DB.prepare("SELECT t.*,b.name AS branch_name,(SELECT COUNT(*) FROM audit_log al WHERE al.ticket_id=t.id AND al.action LIKE 'إعادة فتح من الأرشيف%') AS reopen_count FROM tickets t LEFT JOIN branches b ON b.id=t.branch_id WHERE t.id=?").bind(id).first<Record<string,unknown>>();
      // AMIRA WA REOPEN OUTBOX V1: one event per successful reopen audit.
      // Failure to enqueue does not undo the already committed ticket transition.
      if (amiraWaReopenAudit?.id && (env as any).AMIRA_WA_OUTBOX_MODE === "live") {
        try {
          const reopened = full || updated;
          await env.DB.prepare(
            "INSERT INTO public.amira_wa_outbox " +
            "(event_key,ticket_id,event_type,payload,delivery_mode,target_group) " +
            "VALUES(?,?,?,CAST(? AS jsonb),'live','primary') " +
            "ON CONFLICT(event_key) DO NOTHING"
          ).bind(
            "audit:" + amiraWaReopenAudit.id,
            id,
            "reopened",
            JSON.stringify({
              ticketId: id,
              name: reopened.name,
              nationalId: reopened.national_id,
              actorName: user.name,
              reopenCount: Number(reopened.reopen_count || 0),
              reopenReason: reason
            })
          ).run();
        } catch (error) {
          console.error('AMIRA WA reopen outbox failed', error);
        }
      }
      return json({ticket:ticketFromRow(full || updated)});
    }

    const ticketLockMatch = path.match(/^tickets\/(TF-\d+)\/lock$/);
    if (ticketLockMatch && method === "POST") {
      const id = ticketLockMatch[1]; await env.DB.prepare("DELETE FROM ticket_edit_locks WHERE expires_at <= datetime('now')").run();
      const existing = await env.DB.prepare("SELECT user_id,user_name FROM ticket_edit_locks WHERE ticket_id=?").bind(id).first<{user_id:number;user_name:string}>();
      if (existing && existing.user_id !== user.id) return json({ error: `الطلب قيد التعديل من ${existing.user_name}`, locked_by: existing.user_name }, 423);
      await env.DB.prepare("INSERT INTO ticket_edit_locks(ticket_id,user_id,user_name,expires_at) VALUES(?,?,?,datetime('now','+10 minutes')) ON CONFLICT(ticket_id) DO UPDATE SET user_id=excluded.user_id,user_name=excluded.user_name,expires_at=excluded.expires_at").bind(id,user.id,user.name).run();
      return json({ ok: true });
    }
    if (ticketLockMatch && method === "DELETE") { await env.DB.prepare("DELETE FROM ticket_edit_locks WHERE ticket_id=? AND user_id=?").bind(ticketLockMatch[1],user.id).run(); return json({ ok: true }); }
    const ticketReminderMatch = path.match(/^tickets\/(TF-\d+)\/remind$/);
    if (ticketReminderMatch && method === "POST") {
      if (!can(user, "tickets", "read")) return json({ error: "لا تملك صلاحية تذكير المسؤول عن الطلب" }, 403);
      const record = await env.DB.prepare("SELECT branch_id,stage,technician,created_by FROM tickets WHERE id=?").bind(ticketReminderMatch[1]).first<{branch_id:number;stage:string;technician:string;created_by:number}>();
      if (!record) return json({ error: "الطلب غير موجود" }, 404);
      const allowedRequester = isSystemManager(user) || (["customer_service_maintenance", "customer_service_installations"].includes(user.role) && record.created_by === user.id);
      if (!allowedRequester) return json({ error: "زر التذكير متاح لصاحب طلب خدمة العملاء أو لمدير النظام" }, 403);
      const target = record.stage === "installation_manager" ? await env.DB.prepare("SELECT id,name FROM users WHERE role='installation_manager' AND active=1 AND branch_id=? LIMIT 1").bind(record.branch_id).first<{id:number;name:string}>() : record.stage === "field" && record.technician ? await env.DB.prepare("SELECT id,name FROM users WHERE role='field_technician' AND active=1 AND name=? AND branch_id=? LIMIT 1").bind(record.technician,record.branch_id).first<{id:number;name:string}>() : null;
      if (!target) return json({ error: "لا يوجد مدير مركبين أو فني تركيب معيّن لاستلام هذا التذكير" }, 409);
      const destination = record.stage === "installation_manager" ? "مدير المركبين" : "فني التركيب";
      await addNotification(env, "direct", "تذكير بمتابعة طلب", `${ticketReminderMatch[1]} يحتاج متابعتك — أرسله ${user.name}`, ticketReminderMatch[1], record.branch_id, target.id);
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?)").bind(user.id,user.name,`أرسل تذكيراً إلى ${destination}`,ticketReminderMatch[1]).run();
      return json({ ok: true, destination });
    }
    const ticketMatch = path.match(/^tickets\/(TF-\d+)$/);
    if (ticketMatch && method === "PATCH") {
      if (!can(user, "tickets", "write")) return json({ error: "لا تملك صلاحية تعديل طلبات الصيانة" }, 403);
      const lock = await env.DB.prepare("SELECT 1 FROM ticket_edit_locks WHERE ticket_id=? AND user_id=? AND expires_at > datetime('now')").bind(ticketMatch[1],user.id).first();
      if (!lock) return json({ error: "افتح الطلب أولاً للحصول على قفل التعديل" }, 423);
      const ticketRecord = await env.DB.prepare("SELECT branch_id,technician,created_by,stage FROM tickets WHERE id=?").bind(ticketMatch[1]).first<{ branch_id:number; technician:string; created_by:number; stage:string }>();
      if (!ticketRecord) return json({ error: "الطلب غير موجود" }, 404);
      if (!isSystemManager(user)) { const access = await env.DB.prepare("SELECT 1 FROM user_branch_access WHERE user_id=? AND branch_id=?").bind(user.id, ticketRecord.branch_id).first(); if (!access || (user.role === "field_technician" && ticketRecord.technician !== user.name)) return json({ error: "لا تملك صلاحية هذا الطلب" }, 403); }
      const b = await request.json<Record<string, string>>();
      // AMIRA ARCHIVE REVIEW V39: customer service may archive a review-stage ticket in its authorized branch.
      if (!isSystemManager(user) && ["customer_service_maintenance", "customer_service_installations"].includes(user.role) && ticketRecord.stage !== "customer" && !(ticketRecord.stage === "review" && b.stage === "archived")) return json({ error: "يمكنك متابعة الطلب للقراءة فقط بعد تحويله" }, 403);
      // V36: only customer-service staff (or system managers) may return a customer-stage ticket to programming.
      const isReturnToProgramming = b.stage === "programming";
      const isCustomerRole = ["customer_service_maintenance", "customer_service_installations"].includes(user.role);
      if (isReturnToProgramming && ticketRecord.stage !== "customer") return json({ error: "الإرجاع متاح فقط للطلبات الموجودة حالياً لدى خدمة العملاء" }, 409);
      if (isReturnToProgramming && !isSystemManager(user) && !isCustomerRole) return json({ error: "إرجاع الطلب للفني البرمجي من صلاحية خدمة العملاء" }, 403);
      // Also allow an optional note on the existing programming -> customer transition.
      const isProgrammingToCustomer = ticketRecord.stage === "programming" && b.stage === "customer";
      const isNoteTransition = isReturnToProgramming || isProgrammingToCustomer;
      if (b.transferNote !== undefined && (!isNoteTransition || typeof b.transferNote !== "string" || b.transferNote.length > 1000)) return json({ error: "ملاحظات التحويل غير صالحة" }, 400);
      // Reject arbitrary note edits: only the two named transitions may include transferNote.
      const transferNote = isNoteTransition ? String(b.transferNote || "").trim() : "";
      const stageRoles: Record<string, string[]> = {
        programming: ["customer_service_maintenance", "customer_service_installations"],
        customer: ["programming_technician"],
        installation_manager: ["customer_service_maintenance"],
        field: ["installation_manager"],
        review: ["field_technician", "installation_manager", "custom"],
        archived: ticketRecord.stage === "customer"
          ? ["customer_service_maintenance", "customer_service_installations"]
          : ticketRecord.stage === "review" ? ["installation_manager", "custom"] : [],
      };
      const amiraCanArchiveReview = ticketRecord.stage === "review" && b.stage === "archived" && (user.role === "installation_manager" || isCustomerRole);
      // The review-archive action only changes the stage and closing status; never edit customer or technical fields implicitly.
      if (amiraCanArchiveReview && (b.status !== "مغلق" || Object.keys(b).some((key) => key !== "stage" && key !== "status"))) return json({ error: "عملية الأرشفة تقبل الإغلاق فقط دون تعديل بيانات الطلب" }, 400);
      if (b.stage && !isSystemManager(user) && !amiraCanArchiveReview && !(stageRoles[b.stage] || []).includes(user.role)) return json({ error: "هذه المرحلة ليست من صلاحية دورك" }, 403);
      if (b.stage === "archived" && ticketRecord.stage === "review") {
        const reviewEvidence = await env.DB.prepare("SELECT dish_photo,speed_photo FROM tickets WHERE id=?").bind(ticketMatch[1]).first<{dish_photo?:string;speed_photo?:string}>();
        if (!reviewEvidence?.dish_photo || !reviewEvidence?.speed_photo) return json({ error: "لا يمكن أرشفة الصيانة قبل مراجعة وجود صورتي الإشارة والسرعة" }, 409);
      }
      const allowed = ["name","phone","nationalId","package","subject","status","stage","result","diagnosis","tower","technician","location","notes","dishPhoto","speedPhoto","selfHandled"];
      const fieldNames: Record<string, string> = { nationalId: "national_id", package: "package_name", dishPhoto: "dish_photo", speedPhoto: "speed_photo", selfHandled: "self_handled", receivedFrom: "received_from" };
      const fields = allowed.filter((key) => b[key] !== undefined);
      if (!fields.length) return json({ error: "لا توجد تعديلات" }, 400);
      if (fields.some((key) => key === "dishPhoto" || key === "speedPhoto") && !["field_technician", "installation_manager"].includes(user.role) && !isSystemManager(user)) return json({ error: "رفع صور الإثبات مخصص لفني التركيب أو مدير المركبين" }, 403);
      if (fields.includes("selfHandled") && user.role !== "installation_manager" && !isSystemManager(user)) return json({ error: "تنفيذ الطلب ذاتياً مخصص لمدير المركبين" }, 403);
      for (const photoKey of ["dishPhoto", "speedPhoto"]) if (b[photoKey] && (!String(b[photoKey]).startsWith("data:image/") || String(b[photoKey]).length > 2_800_000)) return json({ error: "صورة الإثبات يجب أن تكون صورة وبحجم أقل من 2 ميغابايت" }, 400);
      if (b.stage === "review" && b.status !== "بانتظار رد المشترك") { const evidence = await env.DB.prepare("SELECT dish_photo,speed_photo FROM tickets WHERE id=?").bind(ticketMatch[1]).first<{dish_photo?:string;speed_photo?:string}>(); if (!(b.dishPhoto || evidence?.dish_photo) || !(b.speedPhoto || evidence?.speed_photo)) return json({ error: "لا يمكن إرسال الطلب للمراجعة قبل رفع صورتي الإشارة والسرعة" }, 400); }
      const personalFields = ["name","phone","nationalId","package","subject","tower","location","notes"];
      if (!isSystemManager(user) && ["customer_service_maintenance", "customer_service_installations"].includes(user.role) && fields.some((key) => personalFields.includes(key)) && ticketRecord.created_by !== user.id) return json({ error: "يمكنك تعديل الطلب الذي أنشأته فقط" }, 403);
      const updateFields = [...fields, ...(b.stage ? ["receivedFrom"] : [])];
      const sql = updateFields.map((key) => `${fieldNames[key] || key}=?`).join(",");
      await env.DB.prepare(`UPDATE tickets SET ${sql},updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(...updateFields.map((k) => k === "receivedFrom" ? stageSourceLabel(ticketRecord.stage) : b[k]), ticketMatch[1]).run();
      if (transferNote) {
        // Append a new, attributed note for the actual transfer. Empty note leaves prior notes intact.
        const directionLabel = isReturnToProgramming ? "إرجاع إلى الفني البرمجي" : "تحويل إلى خدمة العملاء";
        const entry = `[${directionLabel} — ${user.name} — ${new Date().toISOString()}] ${transferNote}`;
        await env.DB.prepare("UPDATE tickets SET notes=CASE WHEN NULLIF(TRIM(COALESCE(notes,'')),'') IS NULL THEN ? ELSE notes || ? || ? END WHERE id=?")
          .bind(entry, "\n", entry, ticketMatch[1]).run();
      }
      if (b.stage) await env.DB.prepare("DELETE FROM ticket_edit_locks WHERE ticket_id=?").bind(ticketMatch[1]).run();
      // v36: Describe the submitted edit fields without inventing a decision or an actor.
      // Values remain in the existing ticket snapshot, not in audit action text.
      const auditFieldLabels: Record<string,string> = {
        name: "اسم الزبون", phone: "الهاتف", nationalId: "الرقم الوطني",
        package: "الباقة", subject: "الشكوى", status: "الحالة",
        result: "نتيجة الفحص", diagnosis: "التشخيص", tower: "البرج",
        technician: "الفني المسؤول", location: "الموقع", notes: "الملاحظات",
        dishPhoto: "صورة الصحن", speedPhoto: "صورة فحص السرعة",
        selfHandled: "التنفيذ الذاتي"
      };
      const editSummary = fields.filter((key) => key !== "stage")
        .map((key) => auditFieldLabels[key] || key).join("، ");
      const action = b.stage
        ? `حوّل طلب الصيانة إلى مرحلة ${b.stage}${b.technician ? ` وحدد الفني ${b.technician}` : ""}${editSummary ? `؛ وحدث: ${editSummary}` : ""}`
        : `عدّل بيانات طلب الصيانة${editSummary ? `: ${editSummary}` : ""}`;
      const amiraWaTransitionAudit = await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?) RETURNING id")
        .bind(user.id,user.name,isReturnToProgramming ? `أعاد الطلب إلى الفني البرمجي${transferNote ? `؛ ملاحظات الإرجاع: ${transferNote}` : "؛ بدون ملاحظات"}` : isProgrammingToCustomer && transferNote ? `${action}؛ ملاحظات التحويل: ${transferNote}` : action,ticketMatch[1]).first<{id:number}>();
      // v28: notify only on a real stage transition or a change of assigned field technician.
      const nextStage = b.stage || ticketRecord.stage;
      const transitioned = !!b.stage && b.stage !== ticketRecord.stage;
      const reassigned = nextStage === "field" && b.technician !== undefined &&
        String(b.technician || "").trim() !== String(ticketRecord.technician || "").trim();
      if (transitioned || reassigned) {
        const branch = await env.DB.prepare("SELECT branch_id,self_handled FROM tickets WHERE id=?").bind(ticketMatch[1]).first<{branch_id:number;self_handled:number}>();
        const recipient = nextStage === "review" && Number(branch?.self_handled || 0) === 1 ? "admin" : roleForStage(nextStage);
        let assignedUserId: number | null = null;
        if (recipient === "field_technician") {
          const assignee = String(b.technician ?? ticketRecord.technician ?? "").trim();
          if (assignee && branch?.branch_id != null) {
            const match = await env.DB.prepare("SELECT id FROM users WHERE role='field_technician' AND active=1 AND name=? AND id IN (SELECT user_id FROM user_branch_access WHERE branch_id=?) ORDER BY id LIMIT 1")
              .bind(assignee, branch.branch_id).first<{id:number}>();
            assignedUserId = match?.id ?? null;
          }
        }
        await addNotification(env, recipient, "طلب يحتاج متابعة", `${ticketMatch[1]} تم تحويله إلى مرحلتك`,
          ticketMatch[1], branch?.branch_id, assignedUserId);
        await amiraRecordRoute(env,ticketMatch[1],nextStage,branch?.branch_id,user,'routed',
          b.technician ?? ticketRecord.technician,Number(branch?.self_handled||0)===1);
      }
      const updated = await env.DB.prepare("SELECT * FROM tickets WHERE id=?").bind(ticketMatch[1]).first<Record<string, unknown>>();

      // AMIRA WA PREVIEW OUTBOX V1
      // AMIRA WhatsApp: route each stage to its designated group.
      const amiraFieldEvent = transitioned &&
        ["installation_manager", "field", "review"].includes(nextStage);

      const amiraWaEventType =
        amiraFieldEvent
          ? ({
              installation_manager: "to_installation_manager",
              field: "to_field",
              review: "to_review"
            } as Record<string,string>)[nextStage]
          : transitioned && nextStage === "archived"
            ? "archived"
            : isProgrammingToCustomer &&
              user.role === "programming_technician"
              ? "programming_to_customer"
              : isReturnToProgramming &&
                ["customer_service_maintenance",
                 "customer_service_installations"].includes(user.role)
                ? "customer_to_programming"
                : null;

      if (
        amiraWaEventType &&
        amiraWaTransitionAudit?.id &&
        (env as any).AMIRA_WA_OUTBOX_MODE === "live"
      ) {
        try {
          let targetGroup = amiraFieldEvent ? "field" : "primary";

          if (amiraWaEventType === "archived") {
            const fieldHistory = await env.DB.prepare(
              "SELECT 1 AS seen FROM amira_work_events " +
              "WHERE item_id=? AND stage='installation_manager' LIMIT 1"
            ).bind(ticketMatch[1]).first<{seen:number}>();

            targetGroup = fieldHistory ? "field" : "primary";
          }

          await env.DB.prepare(
            "INSERT INTO public.amira_wa_outbox " +
            "(event_key,ticket_id,event_type,payload,delivery_mode,target_group) " +
            "VALUES(?,?,?,CAST(? AS jsonb),'live',?) " +
            "ON CONFLICT(event_key) DO NOTHING"
          ).bind(
            "audit:" + amiraWaTransitionAudit.id,
            ticketMatch[1],
            amiraWaEventType,
            JSON.stringify({
              ticketId: ticketMatch[1],
              name: updated?.name,
              nationalId: updated?.national_id,
              tower: updated?.tower,
              speed: updated?.speed,
              subject: updated?.subject,
              result: updated?.result,
              diagnosis: updated?.diagnosis,
              notes: updated?.notes,
              technician: updated?.technician,
              actorName: user.name,
              transferNote: transferNote || ""
            }),
            targetGroup
          ).run();

        } catch (error) {
          console.error("AMIRA WA outbox transfer failed", error);
        }
      }
      return json({ ticket: ticketFromRow(updated!) });
    }

    if (ticketMatch && method === "DELETE") {
      return json({ error: "الحذف يتم عبر طلب موافقة مدير النظام" }, 409);
      // Deleting operational records is intentionally restricted to the one
      // system-admin role; custom permissions and managers never bypass this.
      if (user.role !== "admin") return json({ error: "حذف طلبات الصيانة من صلاحية مدير النظام فقط" }, 403);
      const record = await env.DB.prepare("SELECT branch_id,created_by,stage FROM tickets WHERE id=?").bind(ticketMatch[1]).first<{branch_id:number;created_by:number;stage:string}>();
      if (!record) return json({ error: "الطلب غير موجود" }, 404);
      await env.DB.prepare("DELETE FROM ticket_edit_locks WHERE ticket_id=?").bind(ticketMatch[1]).run();
      await env.DB.prepare("DELETE FROM tickets WHERE id=?").bind(ticketMatch[1]).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?)").bind(user.id,user.name,"حذف طلب صيانة إدارياً",ticketMatch[1]).run();
      return json({ ok: true });
    }

    const installationMatch = path.match(/^daily-installations\/(IN-\d+)$/);
    if (installationMatch && method === "PATCH") {
      if (!can(user, "installations", "write")) return json({ error: "لا تملك صلاحية تعديل التركيب" }, 403);
      if (user.role !== "admin") { const record = await env.DB.prepare("SELECT branch_id,technician FROM daily_installations WHERE id=?").bind(installationMatch[1]).first<{ branch_id:number; technician:string }>(); const access = record && await env.DB.prepare("SELECT 1 FROM user_branch_access WHERE user_id=? AND branch_id=?").bind(user.id, record.branch_id).first(); if (!record || !access || (user.role === "field_technician" && record.technician !== user.name)) return json({ error: "لا تملك صلاحية هذا التركيب" }, 403); }
      const b = await request.json<Record<string, string>>();
      const oldInstallation = await env.DB.prepare("SELECT stage,technician,branch_id FROM daily_installations WHERE id=?")
        .bind(installationMatch[1]).first<{stage:string;technician:string;branch_id:number|null}>();
      if (!oldInstallation) return json({ error: "التركيب غير موجود" }, 404);
      const assigningTechnician = b.technician !== undefined || b.stage !== undefined;
      if (assigningTechnician && !isSystemManager(user) && user.role !== "installation_manager") return json({ error: "تعيين فني التركيب من صلاحية مدير المركبين فقط" }, 403);
      if (b.technician !== undefined && (isSystemManager(user) || user.role === "installation_manager")) b.stage = b.technician.trim() ? "field" : "installation_manager";
      const allowed = ["name","phone","package_name","location","technician","status","stage","notes","installation_date"];
      const fields = allowed.filter((key) => b[key] !== undefined);
      if (!fields.length) return json({ error: "لا توجد تعديلات" }, 400);
      const sql = fields.map((key) => `${key}=?`).join(",");
      await env.DB.prepare(`UPDATE daily_installations SET ${sql},updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(...fields.map((key) => b[key]), installationMatch[1]).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?)").bind(user.id,user.name,"عدّل تركيباً يومياً",installationMatch[1]).run();
      if ((b.stage !== undefined && b.stage !== oldInstallation.stage) ||
          (b.technician !== undefined && b.technician !== oldInstallation.technician)) {
        await amiraRecordRoute(env,installationMatch[1],b.stage||oldInstallation.stage,
          oldInstallation.branch_id,user,'routed',b.technician ?? oldInstallation.technician);
      }
      if (b.stage === "field" && b.technician &&
          (oldInstallation.stage !== "field" || String(oldInstallation.technician || "").trim() !== String(b.technician).trim())) {
        const match = oldInstallation.branch_id == null ? null : await env.DB.prepare(
          "SELECT id FROM users WHERE role='field_technician' AND active=1 AND name=? AND id IN (SELECT user_id FROM user_branch_access WHERE branch_id=?) ORDER BY id LIMIT 1"
        ).bind(b.technician.trim(),oldInstallation.branch_id).first<{id:number}>();
        await addNotification(env, "field_technician", "تم تعيينك في تركيب جديد",
          `${installationMatch[1]} — ${b.technician}`, installationMatch[1],oldInstallation.branch_id,match?.id ?? null);
      }
      const updated = await env.DB.prepare("SELECT * FROM daily_installations WHERE id=?").bind(installationMatch[1]).first<Record<string, unknown>>();
      return json({ installation: installationFromRow(updated!) });
    }
    if (installationMatch && method === "DELETE") {
      return json({ error: "الحذف يتم عبر طلب موافقة مدير النظام" }, 409);
      if (user.role !== "admin") return json({ error: "حذف التركيبات من صلاحية مدير النظام فقط" }, 403);
      const record = await env.DB.prepare("SELECT id FROM daily_installations WHERE id=?").bind(installationMatch[1]).first<{id:string}>();
      if (!record) return json({ error: "التركيب غير موجود" }, 404);
      await env.DB.prepare("DELETE FROM daily_installations WHERE id=?").bind(installationMatch[1]).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action,ticket_id) VALUES(?,?,?,?)").bind(user.id,user.name,"حذف تركيباً يومياً إدارياً",installationMatch[1]).run();
      return json({ ok: true });
    }

    if (path === "users" && method === "GET") {
      if (!can(user, "accounts", "read")) return json({ error: "لا تملك صلاحية قراءة الحسابات" }, 403);
      const rows = await env.DB.prepare("SELECT u.id,u.username,u.name,u.role,u.active,u.phone,u.avatar_url,u.created_at,b.name AS branch_name FROM users u LEFT JOIN branches b ON b.id=u.branch_id ORDER BY u.id").all();
      return json({ users: rows.results });
    }

    if (path === "users" && method === "POST") {
      if (!can(user, "accounts", "write")) return json({ error: "لا تملك صلاحية تعديل الحسابات" }, 403);
      const b = await request.json<{username:string;name:string;role:string;password:string;branch_id?:string;phone?:string;avatar_url?:string;accessible_branch_ids?:string[]} & Record<string, string | string[]>>();
      if (b.role === "admin" && await env.DB.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").first()) return json({ error: "يوجد مدير نظام واحد بالفعل" }, 409);
      const branchId = ["admin", "manager"].includes(b.role) ? null : Number(b.branch_id || 0);
      if (!["admin", "manager"].includes(b.role) && !(await env.DB.prepare("SELECT id FROM branches WHERE id=? AND active=1").bind(branchId).first())) return json({ error: "اختر فرعاً صالحاً للحساب" }, 400);
      const salt = randomHex(16); const hash = await passwordHash(b.password, salt);
      const permissions = Object.fromEntries(Object.entries(b).filter(([key]) => key.startsWith("permission_")).map(([key,value]) => [key.replace("permission_", ""), value]));
      const created = await env.DB.prepare("INSERT INTO users(username,name,role,permissions,password_hash,password_salt,branch_id,phone,avatar_url) VALUES(?,?,?,?,?,?,?,?,?)").bind(b.username,b.name,b.role,JSON.stringify(permissions),hash,salt,branchId,String(b.phone || "").trim() || null,String(b.avatar_url || "").trim() || null).run();
      const requestedBranches = b.role === "custom" && Array.isArray(b.accessible_branch_ids) ? b.accessible_branch_ids.map(Number).filter(Number.isInteger) : [];
      const accessBranches = ["admin", "manager"].includes(b.role) ? [] : [...new Set([branchId, ...requestedBranches])].filter((id) => id > 0);
      if (accessBranches.length) await env.DB.batch(accessBranches.map((id) => env.DB.prepare("INSERT OR IGNORE INTO user_branch_access(user_id,branch_id) VALUES(?,?)").bind(Number(created.meta.last_row_id), id)));
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`أنشأ حساب المستخدم ${b.username}`).run();
      return json({ ok: true }, 201);
    }
    const userMatch = path.match(/^users\/(\d+)$/);
    if (userMatch && method === "PATCH") {
      if (!can(user, "accounts", "write")) return json({ error: "لا تملك صلاحية تعديل الحسابات" }, 403);
      const targetId = Number(userMatch[1]); const body = await request.json<{name?:string;phone?:string;avatar_url?:string;active?:number}>();
      const target = await env.DB.prepare("SELECT id,role FROM users WHERE id=?").bind(targetId).first<{id:number;role:string}>();
      if (!target) return json({ error: "الحساب غير موجود" }, 404);
      if (target.role === "admin" && body.active === 0) return json({ error: "لا يمكن تعطيل حساب مدير النظام" }, 400);
      const fields: string[] = []; const values: Array<string|number|null> = [];
      if (body.name !== undefined) { fields.push("name=?"); values.push(String(body.name).trim()); }
      if (body.phone !== undefined) { fields.push("phone=?"); values.push(String(body.phone).trim() || null); }
      if (body.avatar_url !== undefined) { fields.push("avatar_url=?"); values.push(String(body.avatar_url).trim() || null); }
      if (body.active !== undefined) { fields.push("active=?"); values.push(body.active ? 1 : 0); }
      if (!fields.length) return json({ error: "لا توجد تعديلات" }, 400);
      await env.DB.prepare(`UPDATE users SET ${fields.join(",")} WHERE id=?`).bind(...values,targetId).run();
      await env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,body.active !== undefined ? (body.active ? "فعّل حساب مستخدم" : "عطّل حساب مستخدم") : "عدّل بيانات حساب مستخدم").run();
      return json({ ok: true });
    }

    if (userMatch && method === "DELETE") {
      // Deleting staff accounts is deliberately restricted to the single system
      // administrator.  The system-manager account itself is never removable.
      if (user.role !== "admin") return json({ error: "حذف الحسابات مخصص لمدير النظام فقط" }, 403);
      const targetId = Number(userMatch[1]);
      const target = await env.DB.prepare("SELECT id,username,role FROM users WHERE id=?").bind(targetId).first<{id:number;username:string;role:string}>();
      if (!target) return json({ error: "الحساب غير موجود" }, 404);
      if (target.role === "admin") return json({ error: "لا يمكن حذف حساب مدير النظام" }, 400);

      // Keep historic tickets, installations and audit entries, but detach the
      // removed account from them so database references remain valid.
      await env.DB.batch([
        env.DB.prepare("UPDATE tickets SET created_by=NULL WHERE created_by=?").bind(targetId),
        env.DB.prepare("UPDATE daily_installations SET created_by=NULL WHERE created_by=?").bind(targetId),
        env.DB.prepare("UPDATE password_change_requests SET reviewed_by=NULL WHERE reviewed_by=?").bind(targetId),
        env.DB.prepare("UPDATE audit_log SET user_id=NULL WHERE user_id=?").bind(targetId),
        env.DB.prepare("DELETE FROM users WHERE id=?").bind(targetId),
        env.DB.prepare("INSERT INTO audit_log(user_id,user_name,action) VALUES(?,?,?)").bind(user.id,user.name,`حذف حساب المستخدم ${target.username}`),
      ]);
      return json({ ok: true });
    }

    if (path === "audit" && method === "GET") {
      if (!can(user, "audit", "read")) return json({ error: "لا تملك صلاحية قراءة سجل التعديلات" }, 403);
      const rows = await env.DB.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT 100").all();
      return json({ audit: rows.results });
    }

    return json({ error: "المسار غير موجود" }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطأ داخلي";
    return json({ error: message }, 500);
  }
}
