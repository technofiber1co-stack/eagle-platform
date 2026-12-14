"use client";

import "./amira-workflow-notes.css";
import "./amira-archive-review-v39.css";
// AMIRA ARCHIVE REVIEW V39

import {
  Activity,
  Archive,
  Bell,
  BellRing,
  CalendarDays,
  Compass,
  PanelRightClose,
  PanelRightOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Clock3,
  FileCheck2,
  FileText,
  Headphones,
  History,
  Home,
  Image as ImageIcon,
  ListChecks,
  LockKeyhole,
  LogOut,
  MapPin,
  Menu,
  MoreHorizontal,
  Moon,
  Phone,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  UserCog,
  Users,
  Wrench,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { FormEvent, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AmiraVoipAlerts, type AmiraRoleAlert } from "./components/AmiraVoipAlerts";
import { AmiraFaultCenter, type AmiraFaultAlert } from "./components/AmiraFaultCenter";
import { activateAmiraPush, detachAmiraPushOnLogout } from "./components/amiraPush";

const AmiraAlignMap = lazy(() => import("./components/AmiraAlignMap"));

// عند تشغيل الخلفية على خادم مستقل، يوضع الرابط في VITE_API_BASE_URL وقت البناء.
// يبقى فارغاً في بيئة Cloudflare الحالية ليعمل المسار /api كما هو.
const apiBaseUrl = typeof window === "undefined" ? "" : (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const apiFetch = (input: RequestInfo | URL, options?: RequestInit) => {
  const url = typeof input === "string" && input.startsWith("/api/") && apiBaseUrl ? `${apiBaseUrl}${input}` : input;
  return window.fetch(url, { ...options, credentials: apiBaseUrl ? "include" : (options?.credentials || "same-origin") });
};

type NotificationTone = "classic" | "soft" | "digital" | "urgent";

function playNotificationTone(selected: NotificationTone = "urgent") {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  const context = new Ctx();
  const notes: Record<NotificationTone, number[]> = {
    classic: [660, 880, 660, 880, 1040], soft: [520, 620, 720, 620],
    digital: [880, 660, 880, 990, 880], urgent: [740, 880, 1040, 880, 1040, 1175, 1040],
  };
  notes[selected].forEach((frequency, index) => {
    const start = context.currentTime + index * 0.28;
    const oscillator = context.createOscillator(); const gain = context.createGain();
    oscillator.type = selected === "soft" ? "sine" : "triangle"; oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(selected === "soft" ? 0.11 : 0.2, start + 0.03); gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
    oscillator.connect(gain).connect(context.destination); oscillator.start(start); oscillator.stop(start + 0.26);
  });
  window.setTimeout(() => void context.close(), notes[selected].length * 280 + 300);
}

type View =
  | "dashboard"
  | "tickets"
  | "installations"
  | "new-ticket"
  | "pending"
  | "completed"
  | "archive"
  | "accounts"
  | "audit"
  | "deletion-requests"
  | "settings"
  | "profile"
  | "align-map"
  | "faults"
  | "whatsapp-admin";

type AuthUser = { id: number; username: string; name: string; role: string; branch_name?: string; branch_logo_url?: string; branch_primary_color?: string; phone?: string; avatar_url?: string };

type Stage = "programming" | "customer" | "installation_manager" | "field" | "review" | "archived";

type Ticket = {
  id: string;
  name: string;
  phone: string;
  nationalId: string;
  package: string;
  speed: string;
  subject: string;
  notes: string;
  result: string;
  diagnosis: string;
  tower?: string;
  status: string;
  stage: Stage;
  receivedFrom?: string;
  technician?: string;
  location?: string;
  branch?: string;
  createdBy?: number;
  reopenCount?: number;
  dishPhoto?: string;
  speedPhoto?: string;
  selfHandled?: number;
  updated: string;
  created: string;
};

// لوحة ملخص مستقلة للفرع. لا تغيّر طلبات الموظف المسموحة للعمل حسب مرحلته.
type DashboardRecentTicket = Pick<Ticket, "id" | "name" | "subject" | "status" | "stage" | "updated">;
type DashboardSnapshot = {
  active: number;
  programming: number;
  customer: number;
  review: number;
  installation_manager: number;
  field: number;
  archived: number;
  recent: DashboardRecentTicket[];
};

type Installation = {
  id: string;
  name: string;
  phone: string;
  package: string;
  location: string;
  technician: string;
  status: string;
  stage?: "installation_manager" | "field" | "review" | "archived";
  notes: string;
  date: string;
  created: string;
  updated: string;
  dishPhoto?: string;
  speedPhoto?: string;
  verification?: "بانتظار تدقيق الدعم الفني" | "مقبول" | "مرفوض";
  branch?: string;
  createdBy?: number;
};

type AppNotification = { id: number; title: string; body: string; ticket_id?: string; is_read: number; created_at: string };
type OptionItem = { id?: number; label: string };
type CustomField = { id: number; label: string; field_type: "text" | "select"; scope: "tickets" | "installations" | "both"; required: number; active: number; options: string[]; sort_order: number };
type CustomNavigationItem = { id?: number; label: string; target: View; sort_order?: number; allowed_roles?: string[] };
type CoreNavigationConfig = Record<View, { label: string; visible: boolean; allowedRoles: string[] }>;

const initialTickets: Ticket[] = [
  {
    id: "TF-0147",
    name: "محمد خالد العلي",
    phone: "0993 184 221",
    nationalId: "02010073416",
    package: "باقة 20 ميغا",
    speed: "20 Mbps",
    subject: "لا يوجد إنترنت",
    notes: "الانقطاع منذ مساء أمس، الراوتر يعمل بصورة طبيعية.",
    result: "موعد صيانة",
    diagnosis: "ضبط إشارة الصحن",
    status: "مفتوح",
    stage: "field",
    technician: "سامر محمود",
    location: "دمشق، المزة 86، جانب صيدلية الندى",
    updated: "منذ 8 دقائق",
    created: "14 آب، 10:42 ص",
  },
  {
    id: "TF-0146",
    name: "رانيا أحمد حمدان",
    phone: "0944 622 917",
    nationalId: "01090248321",
    package: "باقة 10 ميغا",
    speed: "10 Mbps",
    subject: "الإنترنت ضعيف",
    notes: "انخفاض السرعة في ساعات المساء.",
    result: "قيد الفحص",
    diagnosis: "—",
    status: "مفتوح",
    stage: "programming",
    updated: "منذ 14 دقيقة",
    created: "14 آب، 10:18 ص",
  },
  {
    id: "TF-0145",
    name: "يوسف نزار المصري",
    phone: "0988 371 405",
    nationalId: "03040512678",
    package: "باقة 30 ميغا",
    speed: "30 Mbps",
    subject: "يقطع",
    notes: "تقطيع متكرر كل عدة دقائق.",
    result: "موعد صيانة",
    diagnosis: "خلل بالكبل",
    status: "بانتظار رد المشترك",
    stage: "customer",
    updated: "منذ 31 دقيقة",
    created: "14 آب، 09:34 ص",
  },
  {
    id: "TF-0144",
    name: "سارة وليد منصور",
    phone: "0955 870 112",
    nationalId: "02080091237",
    package: "باقة 15 ميغا",
    speed: "15 Mbps",
    subject: "ضبط راوتر",
    notes: "إعادة ضبط بعد تبديل جهاز الراوتر.",
    result: "تم الإصلاح",
    diagnosis: "خلل بالراوتر",
    status: "تم إبلاغ المشترك",
    stage: "review",
    technician: "عدنان صبحي",
    location: "ريف دمشق، جرمانا، شارع البلدية",
    updated: "منذ 52 دقيقة",
    created: "14 آب، 08:51 ص",
  },
  {
    id: "TF-0143",
    name: "ماهر محمود دياب",
    phone: "0933 509 744",
    nationalId: "01050187324",
    package: "باقة 20 ميغا",
    speed: "20 Mbps",
    subject: "تغيير الكبل",
    notes: "الكبل الخارجي متضرر بسبب العوامل الجوية.",
    result: "تم الإصلاح",
    diagnosis: "تغيير الكبل",
    status: "تمت الزيارة وتم الحل",
    stage: "archived",
    technician: "سامر محمود",
    location: "دمشق، ركن الدين",
    updated: "اليوم، 08:20 ص",
    created: "13 آب، 01:18 م",
  },
  {
    id: "TF-0142",
    name: "نور الدين خليل",
    phone: "0966 142 319",
    nationalId: "04030072911",
    package: "باقة 10 ميغا",
    speed: "10 Mbps",
    subject: "مشكلة تصفح",
    notes: "بعض المواقع لا تفتح على جميع الأجهزة.",
    result: "تم الإصلاح",
    diagnosis: "إعدادات DNS",
    status: "مغلق",
    stage: "archived",
    updated: "أمس، 04:10 م",
    created: "12 آب، 11:06 ص",
  },
];

const navItems: { id: View; label: string; icon: typeof Home }[] = [
  { id: "dashboard", label: "الرئيسية", icon: Home },
  { id: "tickets", label: "طلبات الصيانة", icon: Wrench },
  { id: "installations", label: "التركيبات اليومية", icon: CalendarDays },
  { id: "new-ticket", label: "إنشاء طلب جديد", icon: Plus },
  { id: "pending", label: "الطلبات المعلقة", icon: Clock3 },
  { id: "completed", label: "الطلبات المنجزة", icon: CheckCircle2 },
  { id: "archive", label: "الأرشيف", icon: Archive },
  { id: "profile", label: "ملفي الشخصي", icon: UserCog },
  { id: "accounts", label: "الحسابات", icon: Users },
  { id: "audit", label: "التعديلات الأخيرة", icon: History },
  { id: "deletion-requests", label: "طلبات الحذف", icon: Archive },
  { id: "settings", label: "إعدادات الأدمن", icon: SlidersHorizontal },
  { id: "whatsapp-admin", label: "إدارة واتساب", icon: Smartphone },
];
const initialCoreNavigationConfig = navItems.reduce((config, item) => ({ ...config, [item.id]: { label: item.label, visible: true, allowedRoles: [] } }), {} as CoreNavigationConfig);

const viewTitles: Record<View, { title: string; eyebrow: string }> = {
  dashboard: { title: "لوحة التحكم الرئيسية", eyebrow: "" },
  tickets: { title: "طلبات الصيانة", eyebrow: "متابعة كل الطلبات النشطة ومراحل تنفيذها" },
  installations: { title: "التركيبات اليومية", eyebrow: "تنظيم ومتابعة اشتراكات وتركيبات اليوم" },
  "new-ticket": { title: "إنشاء طلب جديد", eyebrow: "سجّل شكوى المشترك وحوّلها للفحص البرمجي" },
  pending: { title: "الطلبات المعلقة", eyebrow: "طلبات تحتاج إجراءً من فريقك" },
  completed: { title: "الطلبات المنجزة", eyebrow: "الطلبات الجاهزة للاعتماد والأرشفة" },
  archive: { title: "الأرشيف", eyebrow: "ابحث في الطلبات المؤرشفة وأعد فتحها للفني البرمجي" },
  profile: { title: "ملفي الشخصي", eyebrow: "بيانات الحساب وطلبات تغيير كلمة المرور" },
  "align-map": { title: "AMIRA ALIGN — خريطة الأبراج", eyebrow: "التوجيه الميداني والمسافة والبوصلة والتضاريس" },
  faults: { title: "تحليل الأعطال الجماعية", eyebrow: "تكرار الشكاوى حسب البرج ونوع العطل" },
  accounts: { title: "إدارة الحسابات", eyebrow: "إنشاء المستخدمين وتحديد أدوارهم وصلاحياتهم" },
  audit: { title: "التعديلات الأخيرة", eyebrow: "آخر 100 حركة مسجلة على النظام" },
  "deletion-requests": { title: "طلبات الحذف", eyebrow: "طلبات بانتظار موافقة مدير النظام" },
  settings: { title: "إعدادات الأدمن", eyebrow: "إدارة هوية النظام والقوائم التشغيلية" },
  "whatsapp-admin": { title: "إدارة واتساب", eyebrow: "ربط الرقم واختيار المجموعة والتحكم بالإشعارات — مدير النظام فقط" },
};

const subjects = [
  "لا يوجد إنترنت",
  "الإنترنت ضعيف",
  "يقطع",
  "ضبط راوتر",
  "كلمة WiFi",
  "مشكلة تصفح",
  "تركيب راوتر جديد",
  "IP ثابت",
  "تغيير الكبل",
  "تغيير مكان الراوتر",
  "تمديدات كهربائية",
  "إبرة الصحن",
  "تغيير مكان الصحن",
  "المركز",
];

const packages = ["2 ميغا", "3 ميغا", "5 ميغا", "8 ميغا", "10 ميغا", "20 ميغا", "30 ميغا", "40 ميغا", "50 ميغا", "60 ميغا", "لم يتم تحديد السرعة من طرف الزبون"];

const mapUrl = (location: string) => `https://www.google.com/maps?q=${encodeURIComponent(location)}`;
// Keep the telephone action usable on mobile: spaces and separators are only
// formatting, while the tel: protocol is handled directly by the phone dialer.
const phoneUrl = (phone: string) => `tel:${phone.replace(/[^+\d]/g, "")}`;

const statusClass: Record<string, string> = {
  مفتوح: "status-blue",
  "بانتظار رد المشترك": "status-amber",
  "تم إبلاغ المشترك": "status-violet",
  "تمت الزيارة وتم الحل": "status-green",
  مغلق: "status-slate",
  "تمت الزيارة وفشل الحل": "status-red",
};

function Brand({ compact = false, logoSrc }: { compact?: boolean; logoSrc?: string }) {
  return (
    <div className={`brand ${compact ? "brand-compact" : ""}`}>
      <img className="brand-logo" src={logoSrc || "/techno-fiber-logo-mark.png"} alt="AMIRA-SYS" />
    </div>
  );
}

function LoginScreen({ onLogin }: { onLogin: (username: string, password: string, remember: boolean) => Promise<string | null> }) {
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  // Production must never prefill credentials or retain a test password.
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const message = await onLogin(username, password, remember);
    if (message) setError(message);
    setBusy(false);
  };
  return (
    <main className="login-shell" dir="rtl">
      <section className="login-form-panel">
        <form className="login-card" onSubmit={submit}>
          <div className="mobile-login-logo"><Brand /></div>
          <div className="login-heading">
            <span className="section-kicker">مرحباً بعودتك</span>
            <h2>تسجيل الدخول</h2>
            <p>أدخل بيانات حسابك للوصول إلى نظام الصيانة.</p>
          </div>
          <label>
            <span>اسم المستخدم</span>
            <div className="input-with-icon"><UserCog size={19} /><input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" /></div>
          </label>
          <label>
            <span>كلمة المرور</span>
            <div className="input-with-icon"><LockKeyhole size={19} /><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
          </label>
          <label className="remember-row">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>تذكّرني لمدة 30 يوماً</span>
          </label>
          <button className="primary-button login-button" type="submit" disabled={busy}>
            {busy ? <RefreshCw className="spin" size={18} /> : "دخول إلى النظام"}
          </button>
          {error && <p className="login-error">{error}</p>}
          <p className="secure-note"><ShieldCheck size={15} /> اتصال آمن ومشفّر</p>
          <p className="login-copyright">© حقوق النشر محفوظة لـ abood.7halabi</p>
        </form>
      </section>
    </main>
  );
}

function Sidebar({ view, onNavigate, open, onClose, onLogout, customItems, userRole, coreConfig, user, pendingCount, branchLogo }: { view: View; onNavigate: (v: View) => void; open: boolean; onClose: () => void; onLogout: () => void; customItems: CustomNavigationItem[]; userRole: string; coreConfig: CoreNavigationConfig; user: AuthUser; pendingCount: number; branchLogo?: string }) {
  const [collapsed, setCollapsed] = useState(false);
  const [alignExpanded, setAlignExpanded] = useState(false);
  // AMIRA-FIX2-ALIGN: use existing ALIGN permissions, not navigation_items.
  const [alignAllowed, setAlignAllowed] = useState(false);
  const [faultAllowed, setFaultAllowed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setAlignAllowed(false);

    fetch("/api/amira-align/me", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error("ALIGN permission request failed");
        return r.json();
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setAlignAllowed(data?.permissions?.can_view === true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setAlignAllowed(false);
      });

    return () => controller.abort();
  }, [user.id]);

  useEffect(() => {
    const controller = new AbortController();
    setFaultAllowed(false);
    fetch("/api/amira-faults", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error("Fault access not granted"); return r.json(); })
      .then(() => { if (!controller.signal.aborted) setFaultAllowed(true); })
      .catch(() => { if (!controller.signal.aborted) setFaultAllowed(false); });
    return () => controller.abort();
  }, [user.id]);

  const [adminExpanded, setAdminExpanded] = useState(false);
  const visibleCustom = customItems.filter((item) => !item.allowed_roles?.length || item.allowed_roles.includes(userRole));
  const alignItems = visibleCustom.filter((item) => /توجيه|align|بوصلة|إحداثيات|مساعد/i.test(item.label));
  const otherItems = visibleCustom.filter((item) => !alignItems.includes(item));
  const adminItems = navItems.filter((item) => ["accounts", "audit", "deletion-requests", "settings", "whatsapp-admin"].includes(item.id) && coreConfig[item.id].visible && (!coreConfig[item.id].allowedRoles.length || coreConfig[item.id].allowedRoles.includes(userRole)));
  return (
    <>
      <button className={`sidebar-scrim ${open ? "show" : ""}`} aria-label="إغلاق القائمة" onClick={onClose} />
      <aside className={`sidebar ${open ? "mobile-open" : ""} ${collapsed ? "is-collapsed" : ""}`}>
        <div className="sidebar-head">
          <Brand logoSrc={branchLogo} />
          <button type="button" className="icon-button sidebar-collapse-toggle" title={collapsed ? "توسيع القائمة" : "طي القائمة"} aria-label={collapsed ? "توسيع القائمة" : "طي القائمة"} onClick={() => setCollapsed((v) => !v)}>{collapsed ? <PanelRightOpen size={19} /> : <PanelRightClose size={19} />}</button>
          <button className="icon-button sidebar-close" onClick={onClose} aria-label="إغلاق"><X size={20} /></button>
        </div>
        <nav className="main-nav" aria-label="القائمة الرئيسية">
          <span className="nav-section-label">إدارة الطلبات</span>
          {navItems.slice(0, 7).filter((item) => coreConfig[item.id].visible && (!coreConfig[item.id].allowedRoles.length || coreConfig[item.id].allowedRoles.includes(userRole))).map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => { onNavigate(item.id); onClose(); }}>
                <Icon size={19} strokeWidth={1.9} />
                <span>{coreConfig[item.id].label}</span>
                {item.id === "pending" && pendingCount > 0 && <b className="nav-badge">{pendingCount > 99 ? "99+" : pendingCount}</b>}
              </button>
            );
          })}
          {faultAllowed && <button type="button" title="تنبيهات الأعطال الجماعية"
            className={view === "faults" ? "active" : ""}
            onClick={() => { onNavigate("faults"); onClose(); }}>
            <CircleAlert size={19} strokeWidth={1.9} /><span>تحليل الأعطال الجماعية</span>
          </button>}
          {(alignAllowed || alignItems.length > 0) && <>
            <button type="button" className="nav-group-toggle" title="مساعد توجيه الصحن" aria-expanded={alignExpanded} onClick={() => setAlignExpanded((v) => !v)}><Compass size={19} /><span>مساعد توجيه الصحن</span><ChevronLeft size={16} /></button>
            {(alignExpanded || view === "align-map" || alignItems.some((item) => item.target === view)) && <div className="nav-group-items">
              {alignAllowed && <>
                <button type="button" title="AMIRA ALIGN — الخريطة الداكنة V26"
                  className={view === "align-map" ? "active" : ""}
                  onClick={() => { onNavigate("align-map"); onClose(); }}>
                  <MapPin size={18} />
                  <span>خريطة التوجيه الميداني V26</span>
                </button>
                {userRole === "admin" && (
                  <button type="button" title="إدارة الأبراج والصلاحيات"
                    onClick={() => { window.location.assign("/amira-align.html"); }}>
                    <Compass size={18} />
                    <span>إدارة الأبراج والصلاحيات</span>
                  </button>
                )}
                <button type="button" title="صور التركيبات Offline"
                  onClick={() => { window.location.assign("/amira-offline-photos.html"); }}>
                  <Compass size={18} />
                  <span>صور التركيبات Offline</span>
                </button>
              </>}
              {alignItems.map((item) => <button key={item.id || `${item.label}-${item.target}`} title={item.label} className={view === item.target ? "active" : ""} onClick={() => { onNavigate(item.target); onClose(); }}><Compass size={18} /><span>{item.label}</span></button>)}</div>}
          </>}
          {otherItems.length > 0 && <span className="nav-section-label admin-label">قوائم إضافية</span>}
          {otherItems.map((item) => <button key={item.id || `${item.label}-${item.target}`} title={item.label} className={view === item.target ? "active" : ""} onClick={() => { onNavigate(item.target); onClose(); }}><ListChecks size={19} strokeWidth={1.9} /><span>{item.label}</span></button>)}
          {coreConfig.profile.visible && (!coreConfig.profile.allowedRoles.length || coreConfig.profile.allowedRoles.includes(userRole)) && <button className={view === "profile" ? "active" : ""} title={coreConfig.profile.label} onClick={() => { onNavigate("profile"); onClose(); }}><UserCog size={19} /><span>{coreConfig.profile.label}</span></button>}
          {userRole === "admin" && adminItems.length > 0 && <>
            <button type="button" className="nav-group-toggle" title="إعدادات الأدمن" aria-expanded={adminExpanded} onClick={() => setAdminExpanded((v) => !v)}><SlidersHorizontal size={19}/><span>إعدادات الأدمن</span><ChevronLeft size={16}/></button>
            {(adminExpanded || adminItems.some((item) => item.id === view)) && <div className="nav-group-items">{adminItems.map((item) => { const Icon = item.icon; return <button key={item.id} title={coreConfig[item.id].label} className={view === item.id ? "active" : ""} onClick={() => { onNavigate(item.id); onClose(); }}><Icon size={18}/><span>{coreConfig[item.id].label}</span></button>; })}</div>}
          </>}
          {userRole !== "admin" && navItems.filter((item) => ["accounts", "audit"].includes(item.id) && coreConfig[item.id].visible && (!coreConfig[item.id].allowedRoles.length || coreConfig[item.id].allowedRoles.includes(userRole))).map((item) => { const Icon=item.icon; return <button key={item.id} title={coreConfig[item.id].label} className={view===item.id ? "active" : ""} onClick={() => { onNavigate(item.id); onClose(); }}><Icon size={19}/><span>{coreConfig[item.id].label}</span></button>; })}
        </nav>
        <div className="sidebar-user">
          <div className="avatar">{user.avatar_url ? <img src={user.avatar_url} alt="" /> : user.name.charAt(0)}</div>
          <div><strong>{user.name}</strong><span>{user.role === "admin" ? "مدير النظام" : "حساب نظام"}</span></div>
          <button aria-label="تسجيل الخروج" onClick={onLogout}><LogOut size={18} /></button>
        </div>
        <p className="sidebar-copyright">© حقوق النشر محفوظة لـ abood.7halabi</p>
      </aside>
    </>
  );
}

function PageHeader({ view, onMenu, notifications, onNotifications, darkMode, onToggleDarkMode, inbox, onReadAll, branchName, branches, selectedBranchId, onBranchChange, canSwitchBranches, branchLogo }: { view: View; onMenu: () => void; notifications: boolean; onNotifications: () => void; darkMode: boolean; onToggleDarkMode: () => void; inbox: AppNotification[]; onReadAll: () => void; branchName: string; branches: Array<{ id: number; name: string; logo_url?: string | null; primary_color?: string }>; selectedBranchId: string; onBranchChange: (value: string) => void; canSwitchBranches: boolean; branchLogo?: string }) {
  const data = viewTitles[view];
  const [inboxOpen, setInboxOpen] = useState(false);
  const unread = inbox.filter((item) => !item.is_read).length;

  return (
    <header className="page-header">
      <div className="header-title">
        <button className="icon-button menu-button" onClick={onMenu} aria-label="فتح القائمة"><Menu size={22} /></button>
        <div><h1>{data.title}</h1>{data.eyebrow && <p>{data.eyebrow}</p>}{canSwitchBranches ? <label className="branch-switcher"><span>عرض الفرع</span><select value={selectedBranchId} onChange={(event) => onBranchChange(event.target.value)}><option value="">كل الفروع</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label> : <span className="branch-header-name">{branchLogo && <img src={branchLogo} alt="شعار الفرع" />} {branchName}</span>}</div>
      </div>
      <div className="header-actions">
        <button className="icon-button theme-toggle" onClick={onToggleDarkMode} aria-label={darkMode ? "تفعيل الوضع الفاتح" : "تفعيل الوضع الليلي"} title={darkMode ? "الوضع الفاتح" : "الوضع الليلي"}>{darkMode ? <Sun size={19} /> : <Moon size={19} />}</button>
        <div className="notification-menu"><button className="icon-button notification-on" onClick={() => setInboxOpen((open) => !open)} title="جرس التنبيهات" aria-label="فتح جرس التنبيهات"><Bell size={20} />{unread > 0 && <span>{unread > 9 ? "9+" : unread}</span>}</button>{inboxOpen && <div className="notifications-popover"><div className="notifications-head"><strong>جرس التنبيهات</strong>{unread > 0 && <button onClick={onReadAll}>تحديد الكل كمقروء</button>}</div><div className="notifications-list">{inbox.length ? inbox.map((item) => <article key={item.id} className={item.is_read ? "" : "unread"}><BellRing size={16} /><div><strong>{item.title}</strong><p>{item.body}</p><small>{item.created_at}</small></div></article>) : <p className="notifications-empty">لا توجد إشعارات جديدة</p>}</div></div>}</div>
        <button className={`notification-cta ${notifications ? "is-enabled" : ""}`} onClick={onNotifications}><BellRing size={17} /> {notifications ? "اختبار إشعارات الجهاز" : "تفعيل الصوت والإشعارات"}</button>
        <div className="header-date">
          <span>{new Intl.DateTimeFormat("ar-SY", {
            weekday: "long",
            timeZone: "Asia/Damascus",
          }).format(new Date())}</span>
          <strong>{new Intl.DateTimeFormat("ar-SY", {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "Asia/Damascus",
          }).format(new Date())}</strong>
        </div>
      </div>
    </header>
  );
}

function MetricCard({ title, value, note, icon: Icon, tone, onClick }: { title: string; value: string; note: string; icon: typeof Home; tone: string; onClick?: () => void }) {
  return (
    <button className={`metric-card ${tone}`} onClick={onClick}>
      <div className="metric-top"><div className="metric-icon"><Icon size={21} /></div><ChevronLeft size={18} /></div>
      <span>{title}</span>
      <strong>{value}</strong>
      <p>{note}</p>
    </button>
  );
}

function Dashboard({ snapshot, tickets, navigate, openTicket }: { snapshot: DashboardSnapshot; tickets: Ticket[]; navigate: (v: View) => void; openTicket: (t: Ticket) => void }) {
  const inProgramming = snapshot.programming;
  const inCustomerService = snapshot.customer + snapshot.review;
  const inInstallation = snapshot.installation_manager + snapshot.field;
  const archived = snapshot.archived;
  const percentage = (count: number) => snapshot.active ? `${Math.round((count / snapshot.active) * 100)}%` : "0%";
  const countLabel = (count: number) => String(count).padStart(2, "0");
  return (
    <div className="dashboard-view">
      <section className="metrics-grid">
        <MetricCard title="بانتظار الفحص البرمجي" value={countLabel(inProgramming)} note={inProgramming ? "طلبات تحتاج إجراءً" : "لا توجد طلبات بانتظار الفحص"} icon={Radio} tone="blue" onClick={() => navigate("pending")} />
        <MetricCard title="بعهدة خدمة العملاء" value={countLabel(inCustomerService)} note={inCustomerService ? "طلبات تحتاج متابعة" : "لا توجد طلبات معلقة"} icon={Headphones} tone="amber" onClick={() => navigate("pending")} />
        <MetricCard title="لدى فريق التركيب" value={countLabel(inInstallation)} note={inInstallation ? "طلبات بانتظار التنفيذ" : "لا توجد زيارات قيد التنفيذ"} icon={Wrench} tone="red" onClick={() => navigate("tickets")} />
        <MetricCard title="طلبات مؤرشفة" value={countLabel(archived)} note={archived ? "طلبات تم إغلاقها" : "لا توجد طلبات مؤرشفة"} icon={CheckCircle2} tone="green" onClick={() => navigate("archive")} />
      </section>

      <section className="dashboard-grid">
        <div className="panel recent-panel">
          <div className="panel-heading"><div><span className="section-kicker">مباشر</span><h2>أحدث الطلبات</h2></div><button className="text-button" onClick={() => navigate("tickets")}>عرض الكل <ChevronLeft size={16} /></button></div>
          <div className="mini-ticket-list">
            {snapshot.recent.map((ticket) => {
              // تفاصيل الطلب تبقى خاضعة لفلتر المرحلة وصلاحيات الموظف القديمة.
              const editableTicket = tickets.find((entry) => entry.id === ticket.id);
              return <button key={ticket.id} onClick={() => { if (editableTicket) void openTicket(editableTicket); }} disabled={!editableTicket}
                title={editableTicket ? "فتح الطلب" : "ملخص الفرع فقط — تفاصيل الطلب حسب الصلاحية"}
                className="mini-ticket">
                <span className={`ticket-dot ${statusClass[ticket.status] || "status-blue"}`} />
                <div className="mini-main"><strong>{ticket.name}</strong><span>{ticket.id} · {ticket.subject}</span></div>
                <div className="mini-stage"><span>{stageLabel(ticket.stage)}</span><small>{ticket.updated}</small></div>
                <ChevronLeft size={18} />
              </button>;
            })}
          </div>
        </div>
        <div className="panel team-panel">
          <div className="panel-heading"><div><span className="section-kicker">مباشر</span><h2>توزيع الطلبات النشطة</h2></div><Activity size={20} /></div>
          <div className="team-stat"><div className="team-avatar programming"><Radio size={18} /></div><div><strong>الفحص البرمجي</strong><span>{inProgramming} طلب بانتظار الفحص</span></div><b>{percentage(inProgramming)}</b></div>
          <div className="progress"><span style={{ width: percentage(inProgramming) }} /></div>
          <div className="team-stat"><div className="team-avatar field"><Wrench size={18} /></div><div><strong>فريق التركيب</strong><span>{inInstallation} طلب قيد التنفيذ</span></div><b>{percentage(inInstallation)}</b></div>
          <div className="progress red"><span style={{ width: percentage(inInstallation) }} /></div>
          <div className="team-stat"><div className="team-avatar service"><Headphones size={18} /></div><div><strong>خدمة العملاء والتدقيق</strong><span>{inCustomerService} طلب يحتاج متابعة</span></div><b>{percentage(inCustomerService)}</b></div>
          <div className="progress green"><span style={{ width: percentage(inCustomerService) }} /></div>
          <div className="team-foot"><Zap size={16} /><span>إجمالي الطلبات النشطة</span><strong>{snapshot.active} طلب</strong></div>
        </div>
      </section>
      <section className="workflow-banner">
        <div><span className="section-kicker">مسار العمل</span><h2>الطلبات تنتقل تلقائياً بين الفرق</h2><p>كل مرحلة موثقة باسم المسؤول ووقت الإجراء، مع تنبيه لحظي عند وصول الدور.</p></div>
        <div className="workflow-mini">
          <span><Headphones size={18} /> خدمة العملاء</span><ChevronLeft /><span><Radio size={18} /> الفني البرمجي</span><ChevronLeft /><span><Wrench size={18} /> فني الميدان</span><ChevronLeft /><span><Check size={18} /> التدقيق</span>
        </div>
      </section>
    </div>
  );
}

function stageLabel(stage: Stage) {
  return ({ programming: "الفحص البرمجي", customer: "خدمة العملاء", installation_manager: "مدير المركبين", field: "فني تركيب", review: "تدقيق الصور", archived: "مؤرشف" } as Record<Stage, string>)[stage];
}

function TicketTable({ tickets, variant, onOpen, onRemind, search, setSearch, isAdmin, canRemind }: { tickets: Ticket[]; variant: View; onOpen: (t: Ticket) => void; onRemind: (t: Ticket) => void; search: string; setSearch: (v: string) => void; isAdmin: boolean; canRemind: boolean }) {
  const [amiraPendingTab, setAmiraPendingTab] = useState<"work" | "archive">("work");
  const amiraReadyCount = tickets.filter((ticket) => ticket.stage === "review").length;
  const shown = useMemo(() => {
    let list = tickets;
    if (variant === "pending") list = list.filter((t) => amiraPendingTab === "archive" ? t.stage === "review" : ["programming", "customer", "installation_manager", "field"].includes(t.stage));
    if (variant === "completed") list = list.filter((t) => t.stage === "review");
    if (variant === "archive") list = list.filter((t) => t.stage === "archived");
    if (variant === "tickets") list = list.filter((t) => t.stage !== "archived");
    const q = search.trim().toLowerCase();
    return q ? list.filter((t) => [t.id, t.name, t.phone, t.nationalId].some((v) => v.toLowerCase().includes(q))) : list;
  }, [tickets, variant, search, amiraPendingTab]);

  return (
    <section className="panel table-panel">
      {variant === "pending" && <div className="amira-archive-tabs" role="tablist" aria-label="تصنيف الطلبات المعلقة">
        <button type="button" role="tab" aria-selected={amiraPendingTab === "work"} className={amiraPendingTab === "work" ? "is-active" : ""} onClick={() => setAmiraPendingTab("work")}>الطلبات قيد المتابعة</button>
        <button type="button" role="tab" aria-selected={amiraPendingTab === "archive"} className={amiraPendingTab === "archive" ? "is-active" : ""} onClick={() => setAmiraPendingTab("archive")}>الطلبات التي تحتاج أرشفة <b>{amiraReadyCount}</b></button>
      </div>}
      <div className="table-toolbar">
        <div className="search-box"><Search size={18} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث بالاسم، الهاتف، الرقم الوطني أو رقم الطلب..." /></div>
        <div className="table-count"><ListChecks size={17} /><span>{shown.length} طلبات</span></div>
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>رقم الطلب</th>{isAdmin && <th>الفرع</th>}<th>حالة الطلب</th><th>موضوع الطلب</th><th>الاسم والكنية</th><th>رقم الهاتف</th><th>الباقة</th><th>نتيجة الفحص</th><th>المرحلة</th><th>الإجراء</th></tr></thead>
          <tbody>
            {shown.map((ticket) => (
              <tr key={ticket.id} onClick={() => onOpen(ticket)}>
                <td><strong className="ticket-id">{ticket.id}</strong><small>{ticket.updated}</small></td>
                {isAdmin && <td>{ticket.branch || "الفرع الرئيسي"}</td>}
                <td><span className={`status-pill ${statusClass[ticket.status] || "status-blue"}`}><i />{ticket.status}</span></td>
                <td><strong>{ticket.subject}</strong><small className="notes-cell">{ticket.notes}</small></td>
                <td><strong>{ticket.name}</strong><small>{ticket.nationalId}</small></td>
                <td dir="ltr">{ticket.phone}</td><td>{ticket.package.replace("باقة ", "")}</td><td>{ticket.result}</td>
                <td><span className="stage-pill">{stageLabel(ticket.stage)}</span><small className="ticket-origin">وصل من: {ticket.receivedFrom || "غير محدد"}</small></td>
                <td><div className="table-row-actions">{canRemind && ["installation_manager", "field"].includes(ticket.stage) && <button className="icon-button table-more reminder-button" type="button" title="تذكير المسؤول عن الطلب" aria-label="تذكير المسؤول عن الطلب" onClick={(event) => { event.stopPropagation(); onRemind(ticket); }}><BellRing size={18} /></button>}<button className="icon-button table-more" aria-label="تفاصيل"><MoreHorizontal size={19} /></button></div></td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={isAdmin ? 10 : 9}><div className="empty-state"><Search size={27} /><strong>لا توجد نتائج مطابقة</strong><span>جرّب البحث ببيانات أخرى</span></div></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mobile-ticket-list">
        {shown.map((ticket) => (
          <button className="mobile-ticket-card" key={ticket.id} onClick={() => onOpen(ticket)}>
            <div className="mobile-card-top"><strong>{ticket.name}</strong><span className={`status-pill ${statusClass[ticket.status] || "status-blue"}`}><i />{ticket.status}</span></div>
            <p>{ticket.subject} · {ticket.package}</p><small className="ticket-origin">وصل من: {ticket.receivedFrom || "غير محدد"}</small><div><span>{ticket.id}</span><span>{stageLabel(ticket.stage)}</span><ChevronLeft size={17} /></div>
          </button>
        ))}
      </div>
    </section>
  );
}

function NewTicket({ onCreate }: { onCreate: (ticket: Ticket) => void }) {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState(subjects[0]);
  const [packageOptions, setPackageOptions] = useState(packages);
  const [subjectOptions, setSubjectOptions] = useState(subjects);
  useEffect(() => {
    const loadOptions = async (key: "packages" | "subjects", fallback: string[], apply: (items: string[]) => void) => {
      try {
        const response = await apiFetch(`/api/option-lists?key=${key}`, { credentials: "same-origin" });
        if (!response.ok) return;
        const data = await response.json() as { options?: OptionItem[] };
        const items = (data.options || []).map((item) => item.label);
        if (items.length) apply(items);
      } catch { apply(fallback); }
    };
    void loadOptions("packages", packages, setPackageOptions);
    void loadOptions("subjects", subjects, setSubjectOptions);
  }, []);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onCreate({
      id: `TF-${String(148 + Math.floor(Math.random() * 20)).padStart(4, "0")}`,
      name: name || "مشترك جديد",
      phone: "",
      nationalId: String(data.get("nationalId") || "—"),
      package: String(data.get("package") || "20 ميغا"),
      speed: "—",
      subject,
      notes: String(data.get("notes") || "").trim(), tower: String(data.get("tower") || ""),
      result: "قيد الفحص",
      diagnosis: "—",
      status: "مفتوح",
      stage: "programming",
      updated: "الآن",
      created: "14 آب، الآن",
    });
  };
  return (
    <form className="ticket-form" onSubmit={submit}>
      <section className="panel form-section">
        <div className="form-section-head"><div className="form-step">01</div><div><h2>بيانات المشترك</h2><p>المعلومات الأساسية للتحقق والتواصل</p></div></div>
        <div className="form-grid">
          <label><span>اسم الزبون <b>*</b></span><input required value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم والكنية" /></label>
          <label><span>الرقم الوطني <b>*</b></span><input required name="nationalId" placeholder="أدخل الرقم الوطني" dir="ltr" /></label>
        </div>
      </section>
      <section className="panel form-section">
        <div className="form-section-head"><div className="form-step">02</div><div><h2>بيانات الخدمة</h2><p>تفاصيل الاشتراك ونقطة الربط</p></div></div>
        <div className="form-grid three">
          <label><span>الباقة <b>*</b></span><select name="package" defaultValue="20 ميغا">{packageOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label><span>مكان الاتصال بالبرج</span><input name="tower" placeholder="اسم البرج / نقطة الربط" /></label>
        </div>
      </section>
      <section className="panel form-section">
        <div className="form-section-head"><div className="form-step">03</div><div><h2>تفاصيل الشكوى</h2><p>اختر الموضوع وأضف وصفاً يساعد الفني</p></div></div>
        <div className="form-grid single">
          <label><span>موضوع الطلب <b>*</b></span><select value={subject} onChange={(e) => setSubject(e.target.value)}>{subjectOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label><span>ملاحظات التحويل إلى الفني البرمجي (اختياري)</span><textarea name="notes" rows={4} maxLength={1000} placeholder="اكتب ما تريد من الفني البرمجي فحصه أو تنفيذه، ويمكنك تركه فارغاً..." /></label>
        </div>
      </section>
      <div className="form-actions"><button type="button" className="secondary-button">حفظ كمسودة</button><button type="submit" className="primary-button"><Radio size={18} /> إنشاء وتحويل للفحص البرمجي</button></div>
    </form>
  );
}

function DailyInstallations({ installations, technicians, onCreate, onAssign, onDelete, canAssignTechnician, isAdmin, currentUserId }: { installations: Installation[]; technicians: string[]; onCreate: (installation: Omit<Installation, "id" | "created" | "updated">) => void; onAssign: (installation: Installation, technician: string) => void; onDelete: (installation: Installation) => void; canAssignTechnician: boolean; isAdmin: boolean; currentUserId: number }) {
  const [showForm, setShowForm] = useState(false);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));
  const shown = useMemo(() => installations.filter((item) => item.date === selectedDate), [installations, selectedDate]);
  const statuses: Record<string, string> = { "قيد التنفيذ": "status-blue", "تم التركيب": "status-green", "مؤجل": "status-amber", "لم يكشف": "status-slate", "ملغي": "status-red" };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onCreate({
      name: String(data.get("name") || ""), phone: String(data.get("phone") || ""),
      package: String(data.get("package") || ""), location: String(data.get("location") || ""),
      technician: String(data.get("technician") || ""), status: String(data.get("status") || "قيد التنفيذ"),
      notes: String(data.get("notes") || ""), date: String(data.get("date") || selectedDate),
    });
    setShowForm(false);
  };
  return (
    <section className="daily-installations">
      <div className="installations-toolbar panel">
        <div><span className="section-kicker">جدول اليوم</span><h2>{shown.length} تركيبات مجدولة</h2></div>
        <div className="installation-controls"><input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} /><button className="primary-button" onClick={() => setShowForm(!showForm)}><Plus size={18} /> إضافة تركيب</button></div>
      </div>
      {showForm && <form className="panel installation-form" onSubmit={submit}>
        <label><span>اسم المشترك <b>*</b></span><input name="name" required placeholder="الاسم والكنية" /></label>
        <label><span>رقم الهاتف <b>*</b></span><input name="phone" required dir="ltr" placeholder="09XX XXX XXX" /></label>
        <label><span>تاريخ التركيب <b>*</b></span><input name="date" type="date" required defaultValue={selectedDate} /></label>
        <label><span>الباقة</span><select name="package">{packages.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label><span>الموقع <b>*</b></span><input name="location" required placeholder="36.162862, 37.155840" dir="ltr" /></label>
        <div className="installation-note">بعد الحفظ يصل الطلب تلقائياً إلى مدير المركبين ليحدد فني التركيب المناسب.</div>
        <label><span>الحالة</span><select name="status"><option>قيد التنفيذ</option><option>تم التركيب</option><option>مؤجل</option><option>لم يكشف</option><option>ملغي</option></select></label>
        <label className="installation-notes"><span>ملاحظات</span><input name="notes" placeholder="تفاصيل إضافية للتركيب" /></label>
        <label><span>صورة إشارة الصحن</span><input name="dishPhoto" type="file" accept="image/*" /></label>
        <label><span>صورة Speed Test</span><input name="speedPhoto" type="file" accept="image/*" /></label>
        <div className="installation-submit"><button type="button" className="secondary-button" onClick={() => setShowForm(false)}>إلغاء</button><button type="submit" className="primary-button">حفظ التركيب</button></div>
      </form>}
      <div className="installations-grid">
        {shown.map((item) => <article className="installation-card" key={item.id}>
          <div className="installation-card-top"><span className="ticket-id">{item.id}</span><span className={`status-pill ${statuses[item.status] || "status-slate"}`}><i />{item.status}</span></div>
          <h3>{item.name}</h3><p dir="ltr"><Phone size={14} /> <a href={phoneUrl(item.phone)}>{item.phone}</a></p>
          <div className="installation-meta"><a href={mapUrl(item.location)} target="_blank" rel="noreferrer"><MapPin size={14} /> {item.location || "لم يحدد الموقع"}</a><span><Wrench size={14} /> {item.technician || "لم يحدد الفني"}</span></div>
          {item.status === "تم التركيب" && <div className="installation-note">بانتظار تدقيق الدعم الفني: إشارة الصحن وSpeed Test</div>}
          {item.notes && <div className="installation-note">{item.notes}</div>}
          <footer><span>{item.package || "لا توجد باقة"}</span>{canAssignTechnician ? <select aria-label="تعيين فني التركيب" defaultValue={item.technician || ""} onChange={(event) => { if (event.target.value) onAssign(item, event.target.value); }}><option value="">{item.stage === "installation_manager" ? "حدد فني التركيب" : "تغيير فني التركيب"}</option>{technicians.map((technician) => <option key={technician} value={technician}>{technician}</option>)}</select> : <span>{item.stage === "installation_manager" ? "بانتظار مدير المركبين" : (item.technician || "بانتظار مدير المركبين")}</span>}{(isAdmin || item.createdBy === currentUserId) && <button type="button" className="secondary-button small" onClick={() => onDelete(item)}>طلب حذف</button>}</footer>
        </article>)}
        {!shown.length && <div className="panel empty-installations"><CalendarDays size={30} /><strong>لا توجد تركيبات في هذا اليوم</strong><span>أضف تركيباً جديداً للبدء بتنظيم جدول الفنيين.</span></div>}
      </div>
    </section>
  );
}

function Accounts() {
  const [users, setUsers] = useState<Array<{id:number;username:string;name:string;role:string;active:number;phone?:string;avatar_url?:string;created_at:string;branch_name?:string}>>([]);
  const [branches, setBranches] = useState<Array<{id:number;name:string}>>([]);
  const [newBranch, setNewBranch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedRole, setSelectedRole] = useState("customer_service_maintenance");
  const [accessibleBranchIds, setAccessibleBranchIds] = useState<number[]>([]);
  const [passwordRequests, setPasswordRequests] = useState<Array<{id:number;name:string;username:string;created_at:string}>>([]);
  const [editingUser, setEditingUser] = useState<{id:number;name:string;phone?:string;avatar_url?:string} | null>(null);
  const permissionSections = [
    ["dashboard", "الرئيسية"], ["tickets", "طلبات الصيانة"], ["installations", "التركيبات اليومية"],
    ["new_ticket", "إنشاء طلب جديد"], ["accounts", "الحسابات"], ["archive", "الأرشيف"], ["audit", "سجل التعديلات"],
  ] as const;
  const load = () => apiFetch("/api/users").then((r) => r.json()).then((d) => setUsers(d.users || []));
  const loadBranches = () => apiFetch("/api/branches").then((r) => r.json()).then((d) => setBranches(d.branches || []));
  const loadPasswordRequests = () => apiFetch("/api/password-change-requests").then((r) => r.ok ? r.json() : { requests: [] }).then((d) => setPasswordRequests(d.requests || []));
  useEffect(() => { void Promise.all([load(), loadBranches(), loadPasswordRequests()]); }, []);
  const roleName: Record<string,string> = { admin:"مدير النظام", manager:"مدير", customer_service:"خدمة العملاء", customer_service_maintenance:"خدمة عملاء صيانة", customer_service_installations:"خدمة عملاء تركيب", programming_technician:"فني برمجي", installation_manager:"مدير المركبين", field_technician:"فني تركيب", custom:"دور مخصص" };
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = Object.fromEntries(new FormData(event.currentTarget));
    const payload = { ...data, accessible_branch_ids: selectedRole === "custom" ? accessibleBranchIds : [] };
    const response = await apiFetch("/api/users", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(payload) });
    const body = await response.json();
    if (!response.ok) { setMessage(body.error || "فشل إنشاء الحساب"); return; }
    setMessage("تم إنشاء الحساب بنجاح"); setShowForm(false); setAccessibleBranchIds([]); await load();
  };
  const addBranch = async () => {
    const name = newBranch.trim(); if (!name) return;
    try { const response = await apiFetch("/api/branches", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ name }) }); const data = await response.json(); if (!response.ok) { setMessage(data.error || "تعذر إضافة الفرع"); return; } setBranches((items) => [...items, data.branch]); setNewBranch(""); setMessage("تمت إضافة الفرع"); } catch { setMessage("سيتم حفظ الفرع بعد تشغيل خدمة الحفظ"); }
  };
  const approvePasswordRequest = async (id: number, approve: boolean) => {
    const response = await apiFetch(`/api/password-change-requests/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve }) });
    const body = await response.json(); setMessage(response.ok ? (approve ? "تم اعتماد كلمة المرور الجديدة" : "تم رفض الطلب") : body.error || "تعذر تنفيذ الطلب"); if (response.ok) await loadPasswordRequests();
  };
  const saveUserEdit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (!editingUser) return; const data = Object.fromEntries(new FormData(event.currentTarget)); const response = await apiFetch(`/api/users/${editingUser.id}`, { method:"PATCH", headers:{"content-type":"application/json"}, body:JSON.stringify(data) }); const body = await response.json(); setMessage(response.ok ? "تم حفظ تعديلات الحساب" : body.error || "تعذر حفظ التعديل"); if (response.ok) { setEditingUser(null); await load(); } };
  const toggleUser = async (account: typeof users[number]) => { const response = await apiFetch(`/api/users/${account.id}`, { method:"PATCH", headers:{"content-type":"application/json"}, body:JSON.stringify({ active: account.active ? 0 : 1 }) }); const body = await response.json(); setMessage(response.ok ? (account.active ? "تم تعطيل الحساب" : "تم تفعيل الحساب") : body.error || "تعذر تعديل الحساب"); if (response.ok) await load(); };
  const deleteUser = async (account: typeof users[number]) => {
    if (account.role === "admin") { setMessage("حساب مدير النظام محمي ولا يمكن حذفه"); return; }
    if (!window.confirm(`هل تريد حذف حساب ${account.name} نهائياً؟ سيتم الاحتفاظ بسجل الطلبات والتعديلات السابقة.`)) return;
    const response = await apiFetch(`/api/users/${account.id}`, { method: "DELETE" });
    const body = await response.json();
    setMessage(response.ok ? "تم حذف الحساب" : body.error || "تعذر حذف الحساب");
    if (response.ok) await load();
  };
  return (
    <>
      <div className="account-summary"><div><Users size={20} /><span>إجمالي الحسابات</span><strong>{users.length}</strong></div><div><CheckCircle2 size={20} /><span>حسابات نشطة</span><strong>{users.filter((u)=>u.active).length}</strong></div><div><Wrench size={20} /><span>فنيو الميدان</span><strong>{users.filter((u)=>u.role==="field_technician").length}</strong></div><button className="primary-button" onClick={()=>setShowForm(!showForm)}><Plus size={18} /> حساب جديد</button></div>
      <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">تنظيم الحسابات</span><h2>إدارة الفروع</h2></div><MapPin size={20} /></div><div className="settings-package-add"><input value={newBranch} onChange={(event) => setNewBranch(event.target.value)} placeholder="اسم الفرع الجديد" /><button type="button" className="primary-button" onClick={() => void addBranch()}>إضافة فرع</button></div><div className="settings-package-list">{branches.map((branch) => <div key={branch.id}><span>{branch.name}</span></div>)}</div></section>
      <section className="panel form-section password-requests"><div className="section-title"><div><span className="section-kicker">موافقة المدير</span><h2>طلبات تغيير كلمة المرور</h2></div><LockKeyhole size={20} /></div>{passwordRequests.length ? <div className="settings-package-list">{passwordRequests.map((request) => <div key={request.id}><span>{request.name} <small>@{request.username} · {request.created_at}</small></span><div><button type="button" className="primary-button" onClick={() => void approvePasswordRequest(request.id, true)}>اعتماد</button><button type="button" className="secondary-button" onClick={() => void approvePasswordRequest(request.id, false)}>رفض</button></div></div>)}</div> : <p className="settings-help">لا توجد طلبات بانتظار الموافقة.</p>}</section>
      {showForm && <form className="panel quick-user-form" onSubmit={create}>
        <label><span>الاسم والكنية</span><input name="name" required /></label><label><span>اسم المستخدم</span><input name="username" required dir="ltr" /></label>
        <label><span>رقم الهاتف <small>اختياري</small></span><input name="phone" inputMode="tel" dir="ltr" /></label><label><span>رابط صورة المستخدم <small>اختياري</small></span><input name="avatar_url" type="url" dir="ltr" placeholder="https://..." /></label>
        <label><span>الدور</span><select name="role" value={selectedRole} onChange={(e)=>{ setSelectedRole(e.target.value); setAccessibleBranchIds([]); }}><option value="manager">مدير — صلاحيات كاملة</option><option value="customer_service_maintenance">خدمة عملاء صيانة</option><option value="customer_service_installations">خدمة عملاء تركيب</option><option value="programming_technician">فني برمجي</option><option value="installation_manager">مدير المركبين</option><option value="field_technician">فني تركيب</option><option value="custom">دور مخصص — تحكم بالصلاحيات</option><option value="admin">مدير النظام</option></select></label>
        {!['admin','manager'].includes(selectedRole) && <label><span>الفرع <b>*</b></span><select name="branch_id" required defaultValue=""><option value="" disabled>اختر الفرع</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
        {['admin','manager'].includes(selectedRole) && <div className="account-global-note">هذا الحساب عام للشركة ويرى جميع الفروع والطلبات. مدير النظام الأساسي يبقى حساباً واحداً فقط.</div>}
        <label><span>كلمة المرور</span><input name="password" type="password" minLength={8} required dir="ltr" /></label>
        {selectedRole === "custom" && <><fieldset className="permissions-editor"><legend>صلاحيات الدور المخصص</legend><p>حدد الوصول لكل قسم: ممنوع، قراءة فقط، أو قراءة وتعديل.</p><div>{permissionSections.map(([key,label]) => <label key={key}><span>{label}</span><select name={`permission_${key}`} defaultValue={key === "dashboard" ? "read" : "none"}><option value="none">ممنوع</option><option value="read">قراءة فقط</option><option value="write">قراءة وتعديل</option></select></label>)}</div></fieldset><fieldset className="branch-access-editor"><legend>الوصول إلى الفروع</legend><p>اختر الفروع الإضافية التي يستطيع الحساب الاطلاع والعمل فيها. الفرع الأساسي مختار تلقائياً.</p><div>{branches.map((branch) => <label key={branch.id}><input type="checkbox" checked={accessibleBranchIds.includes(branch.id)} onChange={(event) => setAccessibleBranchIds((items) => event.target.checked ? [...items, branch.id] : items.filter((id) => id !== branch.id))} /> <span>{branch.name}</span></label>)}</div></fieldset></>}
        <button className="primary-button" type="submit">إنشاء الحساب</button>
      </form>}
      {editingUser && <form className="panel quick-user-form" onSubmit={saveUserEdit}><label><span>الاسم والكنية</span><input name="name" required defaultValue={editingUser.name} /></label><label><span>رقم الهاتف</span><input name="phone" dir="ltr" defaultValue={editingUser.phone || ""} /></label><label><span>رابط الصورة</span><input name="avatar_url" type="url" dir="ltr" defaultValue={editingUser.avatar_url || ""} /></label><button className="primary-button" type="submit">حفظ التعديل</button><button className="secondary-button" type="button" onClick={() => setEditingUser(null)}>إلغاء</button></form>}
      {message && <div className="inline-message">{message}</div>}
      <section className="panel accounts-table"><div className="table-toolbar"><div className="search-box"><Search size={18} /><input placeholder="ابحث عن مستخدم..." /></div></div><div className="table-scroll"><table><thead><tr><th>المستخدم</th><th>اسم المستخدم</th><th>الدور</th><th>الفرع</th><th>الحالة</th><th>تاريخ الإنشاء</th><th>إجراء</th></tr></thead><tbody>{users.map((u, i) => <tr key={u.username}><td><div className="user-cell"><span className={`avatar avatar-${i}`}>{u.avatar_url ? <img src={u.avatar_url} alt="" /> : u.name.charAt(0)}</span><strong>{u.name}</strong></div></td><td dir="ltr">@{u.username}</td><td><span className="role-pill">{roleName[u.role]}</span></td><td>{u.role === "admin" ? "إدارة عامة" : u.branch_name || "—"}</td><td><span className={`status-pill ${u.active ? "status-green" : "status-slate"}`}><i />{u.active ? "نشط" : "متوقف"}</span></td><td>{u.created_at}</td><td><div className="account-actions"><button className="secondary-button" onClick={() => setEditingUser(u)}>تعديل</button>{u.role === "admin" ? <span className="account-global-note">حساب محمي</span> : <><button className="secondary-button" onClick={() => void toggleUser(u)}>{u.active ? "تعطيل" : "تفعيل"}</button><button className="secondary-button danger-button" onClick={() => void deleteUser(u)}>حذف</button></>}</div></td></tr>)}</tbody></table></div></section>
    </>
  );
}

function Profile({ user }: { user: AuthUser }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [securityPhrase, setSecurityPhrase] = useState("");
  const [tone, setTone] = useState("classic");
  const [message, setMessage] = useState("");
  useEffect(() => { setTone(window.localStorage.getItem(`tf_notification_tone_${user.id}`) || "classic"); }, [user.id]);
  const roleName: Record<string, string> = { admin: "مدير النظام", customer_service: "خدمة العملاء", customer_service_maintenance: "خدمة عملاء صيانة", customer_service_installations: "خدمة عملاء تركيب", programming_technician: "فني برمجي", installation_manager: "مدير المركبين", field_technician: "فني تركيب", custom: "دور مخصص" };
  const requestPasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password.length < 8) { setMessage("كلمة المرور يجب أن تكون 8 أحرف على الأقل"); return; }
    if (password !== confirmation) { setMessage("كلمتا المرور غير متطابقتين"); return; }
    const admin = user.role === "admin";
    if (admin && securityPhrase !== "Abdullah Halabi") { setMessage("عبارة الأمان غير صحيحة"); return; }
    const response = await apiFetch(admin ? "/api/admin-password" : "/api/password-change-requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(admin ? { password, security_phrase: securityPhrase } : { password }) });
    const body = await response.json();
    if (!response.ok) { setMessage(body.error || "تعذر إرسال الطلب"); return; }
    setPassword(""); setConfirmation(""); setSecurityPhrase(""); setMessage(admin ? "تم تغيير كلمة المرور بنجاح. سيتم تسجيل الخروج الآن للحماية." : "تم إرسال طلب تغيير كلمة المرور إلى مدير النظام");
    if (admin) window.setTimeout(() => window.location.reload(), 900);
  };
  const playTone = (selected: string) => playNotificationTone(selected as NotificationTone);
  const updateTone = (value: string) => { setTone(value); window.localStorage.setItem(`tf_notification_tone_${user.id}`, value); playTone(value); };
  const admin = user.role === "admin";
  return <div className="profile-layout"><section className="panel profile-card"><div className="profile-avatar">{user.avatar_url ? <img src={user.avatar_url} alt={`صورة ${user.name}`} /> : <span>{user.name.charAt(0)}</span>}</div><div><span className="section-kicker">بيانات الحساب</span><h2>{user.name}</h2><p>@{user.username}</p></div><div className="profile-details"><div><span>الدور</span><strong>{roleName[user.role] || user.role}</strong></div><div><span>الفرع</span><strong>{admin ? "الإدارة العامة" : user.branch_name || "الفرع الرئيسي"}</strong></div><div><span>رقم الهاتف</span><strong dir="ltr">{user.phone || "غير مضاف"}</strong></div></div></section><form className="panel profile-password-form" onSubmit={requestPasswordChange}><div className="section-title"><div><span className="section-kicker">الحماية</span><h2>{admin ? "تغيير كلمة مرور مدير النظام" : "طلب تغيير كلمة المرور"}</h2></div><LockKeyhole size={20} /></div><p>{admin ? "أدخل عبارة الأمان المطلوبة قبل تغيير كلمة المرور." : "لن تتغير كلمة المرور إلا بعد موافقة مدير النظام."}</p><label><span>كلمة المرور الجديدة</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required dir="ltr" /></label><label><span>تأكيد كلمة المرور الجديدة</span><input type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={8} required dir="ltr" /></label>{admin && <label><span>عبارة الأمان</span><input type="password" value={securityPhrase} onChange={(event) => setSecurityPhrase(event.target.value)} required dir="ltr" autoComplete="off" /></label>}<button className="primary-button" type="submit">{admin ? "تغيير كلمة المرور" : "إرسال طلب الموافقة"}</button>{message && <div className="inline-message">{message}</div>}</form><section className="panel notification-tone-card"><div className="section-title"><div><span className="section-kicker">التنبيهات</span><h2>نغمة الإشعارات</h2></div><BellRing size={20} /></div><p>هذا الاختيار محفوظ لهذا المستخدم على هذا الجهاز.</p><div><select value={tone} onChange={(event) => updateTone(event.target.value)}><option value="classic">الكلاسيكية</option><option value="soft">هادئة</option><option value="digital">رقمية</option><option value="urgent">عاجلة</option></select><button type="button" className="secondary-button" onClick={() => playTone(tone)}>تجربة النغمة</button></div></section></div>;
}

function AuditLog() {
  const [rows,setRows] = useState<Array<{id:number;user_name:string;action:string;ticket_id:string|null;created_at:string}>>([]);
  const load=()=>apiFetch("/api/audit").then((r)=>r.json()).then((d)=>setRows(d.audit||[]));
  useEffect(()=>{load();},[]);
  return <section className="panel audit-panel"><div className="audit-head"><div><span className="section-kicker">سجل تلقائي</span><h2>نشاط الفريق</h2></div><button className="secondary-button" onClick={load}><RefreshCw size={16} /> تحديث</button></div><div className="audit-list">{rows.map((r) => <div className="audit-item" key={r.id}><div className="audit-icon audit-edit"><SlidersHorizontal size={18} /></div><div className="audit-copy"><p><strong>{r.user_name}</strong> {r.action}</p><span>{r.ticket_id && <b>{r.ticket_id}</b>} {r.created_at}</span></div><button className="icon-button"><ChevronLeft size={18} /></button></div>)}</div></section>;
}

function AdminSettings() {
  const [saved, setSaved] = useState(false);
  const [packagesList, setPackagesList] = useState<OptionItem[]>(packages.map((label) => ({ label })));
  const [newPackage, setNewPackage] = useState("");
  const [subjectsList, setSubjectsList] = useState(["لا يوجد إنترنت", "الإنترنت ضعيف", "يقطع", "ضبط راوتر"]);
  const [newSubject, setNewSubject] = useState("");
  const [values, setValues] = useState({ company_name: "AMIRA-SYS", copyright: "abood.7halabi", primary_color: "#0675ff" });
  useEffect(() => { apiFetch("/api/settings").then((r) => r.ok ? r.json() : null).then((data) => data?.settings && setValues((current) => ({ ...current, ...data.settings }))).catch(() => undefined); }, []);
  const save = async () => { await apiFetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(values) }); document.documentElement.style.setProperty("--red", values.primary_color); document.title = values.company_name; document.querySelectorAll(".sidebar-copyright,.login-copyright").forEach((node) => { node.textContent = `© حقوق النشر محفوظة لـ ${values.copyright}`; }); setSaved(true); };
  useEffect(() => {
    apiFetch("/api/option-lists?key=packages", { credentials: "same-origin" })
      .then(async (response) => response.ok ? response.json() as Promise<{ options?: OptionItem[] }> : null)
      .then((data) => { if (data?.options?.length) setPackagesList(data.options); })
      .catch(() => undefined);
  }, []);
  const addPackage = async () => {
    const label = newPackage.trim();
    if (!label || packagesList.some((item) => item.label === label)) return;
    setNewPackage("");
    const temporary = { label };
    setPackagesList((items) => [...items, temporary]);
    try {
      const response = await apiFetch("/api/option-lists", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "packages", label }) });
      if (!response.ok) return;
      const data = await response.json() as { option: OptionItem };
      setPackagesList((items) => items.map((item) => item === temporary ? data.option : item));
    } catch { /* يعمل محلياً في وضع التجربة، ويُحفظ دائماً بعد ربط D1 */ }
  };
  const deletePackage = async (item: OptionItem) => {
    setPackagesList((items) => items.filter((entry) => entry !== item));
    if (!item.id) return;
    try { await apiFetch(`/api/option-lists/${item.id}`, { method: "DELETE", credentials: "same-origin" }); } catch { /* لا توجد خدمة API في وضع التجربة */ }
  };
  const addSubject = () => { const value = newSubject.trim(); if (!value) return; setSubjectsList((items) => items.includes(value) ? items : [...items, value]); setNewSubject(""); };
  return <section className="settings-grid"><div className="panel form-section"><div className="section-title"><div><span className="section-kicker">الهوية البصرية</span><h2>معلومات النظام</h2></div><SlidersHorizontal size={20} /></div><div className="form-grid"><label><span>اسم الشركة</span><input value={values.company_name} onChange={(e) => setValues({ ...values, company_name: e.target.value })} /></label><label><span>حقوق النشر</span><input value={values.copyright} onChange={(e) => setValues({ ...values, copyright: e.target.value })} /></label><label><span>اللون الرئيسي</span><input type="color" value={values.primary_color} onChange={(e) => setValues({ ...values, primary_color: e.target.value })} /></label><label><span>الشعار</span><input type="file" accept="image/*" /></label></div><button type="button" className="primary-button" onClick={save}>حفظ التعديلات</button>{saved && <p className="inline-message">تم حفظ الإعدادات</p>}</div><div className="panel form-section"><div className="section-title"><div><span className="section-kicker">القوائم التشغيلية</span><h2>إدارة الباقات</h2></div><ListChecks size={20} /></div><div className="settings-package-add"><input value={newPackage} onChange={(e) => setNewPackage(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void addPackage(); } }} placeholder="مثال: 15 ميغا" /><button type="button" className="primary-button" onClick={() => void addPackage()}>إضافة باقة</button></div><div className="settings-package-list">{packagesList.map((item) => <div key={item.id || item.label}><span>{item.label}</span><button type="button" className="secondary-button" onClick={() => void deletePackage(item)}>حذف</button></div>)}</div></div></section>;
}

function DeletionRequestsSettings() {
  type RequestItem = { id:number; item_type:string; item_id:string; requested_by_name:string; reason:string; created_at:string };
  const [items,setItems] = useState<RequestItem[]>([]);
  const [message,setMessage] = useState("");
  const load = async () => { try { const r=await apiFetch("/api/deletion-requests",{credentials:"same-origin"}); const d=await r.json() as {requests?:RequestItem[]}; if(r.ok) setItems(d.requests||[]); } catch { setMessage("تعذر تحميل طلبات الحذف"); } };
  useEffect(()=>{ void load(); },[]);
  const decide = async (item:RequestItem, decision:"approved"|"rejected") => { try { const r=await apiFetch(`/api/deletion-requests/${item.id}`,{method:"PATCH",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({decision})}); const d=await r.json() as {error?:string}; if(!r.ok) throw new Error(d.error); setItems((rows)=>rows.filter((row)=>row.id!==item.id)); setMessage(decision === "approved" ? "تمت الموافقة وحذف السجل" : "تم رفض طلب الحذف"); } catch(error) { setMessage(error instanceof Error ? error.message : "تعذر حفظ القرار"); } };
  return <section className="panel form-section password-requests"><div className="section-title"><div><span className="section-kicker">موافقة مدير النظام</span><h2>طلبات حذف السجلات</h2></div><Archive size={20} /></div><p className="settings-help">لا يُحذف أي طلب صيانة أو تركيب إلا بعد موافقتك من هنا.</p>{items.length ? <div className="settings-package-list">{items.map((item)=><div key={item.id}><span><b>{item.item_type === "ticket" ? "طلب صيانة" : "تركيب يومي"}</b> · {item.item_id}<small>طلبه {item.requested_by_name} · {item.created_at}{item.reason ? ` · ${item.reason}` : ""}</small></span><div><button type="button" className="primary-button" onClick={()=>void decide(item,"approved")}>موافقة وحذف</button><button type="button" className="secondary-button" onClick={()=>void decide(item,"rejected")}>رفض</button></div></div>)}</div> : <p className="settings-help">لا توجد طلبات حذف بانتظار الموافقة.</p>}{message && <p className="inline-message">{message}</p>}</section>;
}

function SubjectsSettings() {
  const [items, setItems] = useState<OptionItem[]>(subjects.map((label) => ({ label })));
  const [value, setValue] = useState("");
  useEffect(() => {
    apiFetch("/api/option-lists?key=subjects", { credentials: "same-origin" })
      .then(async (response) => response.ok ? response.json() as Promise<{ options?: OptionItem[] }> : null)
      .then((data) => { if (data?.options?.length) setItems(data.options); })
      .catch(() => undefined);
  }, []);
  const add = async () => {
    const label = value.trim();
    if (!label || items.some((item) => item.label === label)) return;
    setValue("");
    const temporary = { label };
    setItems((current) => [...current, temporary]);
    try {
      const response = await apiFetch("/api/option-lists", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "subjects", label }) });
      if (!response.ok) return;
      const data = await response.json() as { option: OptionItem };
      setItems((current) => current.map((item) => item === temporary ? data.option : item));
    } catch { /* يعمل محلياً في وضع التجربة */ }
  };
  const remove = async (item: OptionItem) => {
    setItems((current) => current.filter((entry) => entry !== item));
    if (!item.id) return;
    try { await apiFetch(`/api/option-lists/${item.id}`, { method: "DELETE", credentials: "same-origin" }); } catch { /* لا توجد خدمة API في وضع التجربة */ }
  };
  return <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">القوائم التشغيلية</span><h2>مواضيع طلبات الصيانة</h2></div><ListChecks size={20} /></div><div className="settings-package-add"><input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} placeholder="مثال: تغيير مكان الراوتر" /><button type="button" className="primary-button" onClick={() => void add()}>إضافة موضوع</button></div><div className="settings-package-list">{items.map((item) => <div key={item.id || item.label}><span>{item.label}</span><button type="button" className="secondary-button" onClick={() => void remove(item)}>حذف</button></div>)}</div></section>;
}

function StatusSettings() {
  const [items, setItems] = useState<OptionItem[]>(["مفتوح", "تم إبلاغ المشترك", "بانتظار رد المشترك", "تعذر الوصول", "مغلق", "إبطال"].map((label) => ({ label })));
  const [value, setValue] = useState("");
  useEffect(() => {
    apiFetch("/api/option-lists?key=statuses", { credentials: "same-origin" })
      .then(async (response) => response.ok ? response.json() as Promise<{ options?: OptionItem[] }> : null)
      .then((data) => { if (data?.options?.length) setItems(data.options); })
      .catch(() => undefined);
  }, []);
  const add = async () => {
    const label = value.trim();
    if (!label || items.some((item) => item.label === label)) return;
    setValue("");
    const temporary = { label };
    setItems((current) => [...current, temporary]);
    try {
      const response = await apiFetch("/api/option-lists", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "statuses", label }) });
      if (!response.ok) return;
      const data = await response.json() as { option: OptionItem };
      setItems((current) => current.map((item) => item === temporary ? data.option : item));
    } catch { /* يعمل محلياً في وضع التجربة */ }
  };
  const remove = async (item: OptionItem) => {
    setItems((current) => current.filter((entry) => entry !== item));
    if (!item.id) return;
    try { await apiFetch(`/api/option-lists/${item.id}`, { method: "DELETE", credentials: "same-origin" }); } catch { /* لا توجد خدمة API في وضع التجربة */ }
  };
  return <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">القوائم التشغيلية</span><h2>حالات الطلب</h2></div><CircleAlert size={20} /></div><div className="settings-package-add"><input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} placeholder="حالة جديدة" /><button type="button" className="primary-button" onClick={() => void add()}>إضافة حالة</button></div><div className="settings-package-list">{items.map((item) => <div key={item.id || item.label}><span>{item.label}</span><button type="button" className="secondary-button" onClick={() => void remove(item)}>حذف</button></div>)}</div></section>;
}

function OptionListSettings({ listKey, title, placeholder, defaults }: { listKey: "inspection_results" | "technical_diagnoses" | "postponement_reasons"; title: string; placeholder: string; defaults: string[] }) {
  const [items, setItems] = useState<OptionItem[]>(defaults.map((label) => ({ label })));
  const [value, setValue] = useState("");
  useEffect(() => {
    apiFetch(`/api/option-lists?key=${listKey}`, { credentials: "same-origin" })
      .then(async (response) => response.ok ? response.json() as Promise<{ options?: OptionItem[] }> : null)
      .then((data) => { if (data?.options?.length) setItems(data.options); })
      .catch(() => undefined);
  }, []);
  const add = async () => {
    const label = value.trim();
    if (!label || items.some((item) => item.label === label)) return;
    setValue("");
    const temporary = { label };
    setItems((current) => [...current, temporary]);
    try {
      const response = await apiFetch("/api/option-lists", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: listKey, label }) });
      if (!response.ok) return;
      const data = await response.json() as { option: OptionItem };
      setItems((current) => current.map((item) => item === temporary ? data.option : item));
    } catch { /* يعمل محلياً في وضع التجربة */ }
  };
  const remove = async (item: OptionItem) => {
    setItems((current) => current.filter((entry) => entry !== item));
    if (!item.id) return;
    try { await apiFetch(`/api/option-lists/${item.id}`, { method: "DELETE", credentials: "same-origin" }); } catch { /* لا توجد خدمة API في وضع التجربة */ }
  };
  return <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">القوائم التشغيلية</span><h2>{title}</h2></div><Wrench size={20} /></div><div className="settings-package-add"><input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} placeholder={placeholder} /><button type="button" className="primary-button" onClick={() => void add()}>إضافة خيار</button></div><div className="settings-package-list">{items.map((item) => <div key={item.id || item.label}><span>{item.label}</span><button type="button" className="secondary-button" onClick={() => void remove(item)}>حذف</button></div>)}</div></section>;
}

function BranchSettings() {
  type Branch = { id:number; name:string; active:number; logo_url?:string|null; primary_color?:string };
  const [items,setItems] = useState<Branch[]>([]); const [name,setName] = useState(""); const [logo,setLogo] = useState(""); const [color,setColor] = useState("#0675ff"); const [message,setMessage] = useState("");
  const load = async () => { const r=await apiFetch("/api/branches"); const d=await r.json() as {branches?:Branch[]}; setItems(d.branches || []); };
  const readLogo = (file: File | undefined, apply: (value: string) => void) => {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 2 * 1024 * 1024) { setMessage("اختر صورة شعار أقل من 2 ميغابايت"); return; }
    const reader = new FileReader(); reader.onload = () => apply(String(reader.result || "")); reader.readAsDataURL(file);
  };
  useEffect(()=>{ void load().catch(()=>undefined); },[]);
  const add = async () => { if(!name.trim()) return setMessage("اكتب اسم الفرع"); const r=await apiFetch("/api/branches",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:name.trim(),logo_url:logo.trim(),primary_color:color})}); const d=await r.json() as {error?:string}; if(!r.ok) return setMessage(d.error || "تعذر إضافة الفرع"); setName("");setLogo("");setColor("#0675ff");setMessage("تم إنشاء الفرع");await load(); };
  const patch = async (branch:Branch, changes:Record<string,unknown>) => { const r=await apiFetch(`/api/branches/${branch.id}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(changes)}); if(r.ok) { setMessage("تم حفظ تعديل الفرع"); await load(); } else { const d=await r.json() as {error?:string};setMessage(d.error || "تعذر الحفظ"); } };
  const remove = async (branch:Branch) => { if (!confirm(`حذف الفرع «${branch.name}» نهائياً؟ لا يمكن حذف فرع يحتوي حسابات أو طلبات.`)) return; const r=await apiFetch(`/api/branches/${branch.id}`,{method:"DELETE"}); if(r.ok) {setMessage("تم حذف الفرع الفارغ");await load();} else {const d=await r.json() as {error?:string};setMessage(d.error || "تعذر حذف الفرع");} };
  return <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">الفروع والصلاحيات</span><h2>إدارة الفروع</h2></div><MapPin size={20} /></div><p className="settings-help">لكل فرع لون وشعار خاصان. المستخدم لا يرى إلا فرعه أو الفروع التي يمنحه مدير النظام الوصول إليها.</p><div className="form-grid three"><label><span>اسم الفرع</span><input value={name} onChange={(e)=>setName(e.target.value)} placeholder="مثال: فرع حلب" /></label><label><span>شعار الفرع <small>اختياري</small></span><input type="file" accept="image/*" onChange={(e)=>readLogo(e.target.files?.[0],setLogo)} />{logo && <small>تم اختيار الشعار</small>}</label><label><span>لون الفرع</span><input type="color" value={color} onChange={(e)=>setColor(e.target.value)} /></label></div><button type="button" className="primary-button" onClick={()=>void add()}>إضافة فرع</button>{message && <p className="inline-message">{message}</p>}<div className="branch-settings-list">{items.map((branch)=><div key={branch.id} className="branch-settings-row"><div className="branch-settings-title"><i className="branch-color-dot" style={{background:branch.primary_color || "#0675ff"}} /> {branch.logo_url && <img src={branch.logo_url} alt="" className="branch-mini-logo" />} <strong>{branch.name}</strong> {!branch.active && <small>معطّل</small>}</div><div className="branch-inline-editor"><label><span>اللون</span><input type="color" defaultValue={branch.primary_color || "#0675ff"} onChange={(event)=>void patch(branch,{primary_color:event.target.value})} /></label><label><span>استبدال الشعار</span><input type="file" accept="image/*" onChange={(event)=>readLogo(event.target.files?.[0],(logo_url)=>void patch(branch,{logo_url}))} /></label></div><div className="branch-actions"><button className="secondary-button" type="button" onClick={()=>{ const next=prompt("اسم الفرع",branch.name); if(next?.trim()) void patch(branch,{name:next.trim()}); }}>تعديل الاسم</button><button className="secondary-button" type="button" onClick={()=>void patch(branch,{active:!branch.active})}>{branch.active ? "تعطيل" : "تفعيل"}</button><button className="secondary-button" type="button" onClick={()=>void remove(branch)}>حذف</button></div></div>)}</div></section>;
}

function CustomFieldsSettings() {
  const [fields, setFields] = useState<CustomField[]>([]);
  const [label, setLabel] = useState(""); const [fieldType, setFieldType] = useState<"text" | "select">("text");
  const [scope, setScope] = useState<CustomField["scope"]>("tickets"); const [required, setRequired] = useState(false); const [options, setOptions] = useState(""); const [message, setMessage] = useState("");
  const load = async () => { const response = await apiFetch("/api/custom-fields"); if (!response.ok) throw new Error("تعذر تحميل الحقول"); const data = await response.json() as { fields: CustomField[] }; setFields(data.fields || []); };
  useEffect(() => { void load().catch(() => undefined); }, []);
  const add = async () => {
    const parsedOptions = options.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
    if (!label.trim() || (fieldType === "select" && !parsedOptions.length)) { setMessage(fieldType === "select" ? "أضف خياراً واحداً على الأقل" : "اكتب اسم الحقل"); return; }
    const response = await apiFetch("/api/custom-fields", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: label.trim(), field_type: fieldType, scope, required, options: parsedOptions }) });
    const data = await response.json() as { field?: CustomField; error?: string }; if (!response.ok || !data.field) { setMessage(data.error || "تعذر حفظ الحقل"); return; }
    setFields((items) => [...items, data.field!]); setLabel(""); setOptions(""); setRequired(false); setMessage("تمت إضافة الحقل المخصص");
  };
  const disable = async (field: CustomField) => { const response = await apiFetch(`/api/custom-fields/${field.id}`, { method: "DELETE" }); if (response.ok) { setFields((items) => items.map((item) => item.id === field.id ? { ...item, active: 0 } : item)); setMessage("تم تعطيل الحقل مع الاحتفاظ بقيمه السابقة"); } };
  return <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">قسم جديد</span><h2>الحقول المخصصة</h2></div><FileText size={20} /></div><p className="settings-help">أنشئ حقلاً يظهر تلقائياً في طلبات الصيانة أو التركيبات اليومية. تعطيل الحقل لا يحذف بيانات الطلبات القديمة.</p><div className="form-grid three"><label><span>اسم الحقل</span><input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="مثال: اسم البرج" /></label><label><span>نوع الحقل</span><select value={fieldType} onChange={(event) => setFieldType(event.target.value as "text" | "select")}><option value="text">مربع نص</option><option value="select">قائمة منسدلة</option></select></label><label><span>مكان الظهور</span><select value={scope} onChange={(event) => setScope(event.target.value as CustomField["scope"])}><option value="tickets">طلب صيانة</option><option value="installations">تركيبات يومية</option><option value="both">الاثنان</option></select></label>{fieldType === "select" && <label className="form-span-all"><span>خيارات القائمة</span><input value={options} onChange={(event) => setOptions(event.target.value)} placeholder="مثال: برج A، برج B، برج C" /></label>}<label className="remember-row"><input type="checkbox" checked={required} onChange={(event) => setRequired(event.target.checked)} /><span>حقل إلزامي</span></label></div><button type="button" className="primary-button" onClick={() => void add()}>إضافة الحقل</button>{message && <p className="inline-message">{message}</p>}<div className="settings-package-list">{fields.map((field) => <div key={field.id}><span>{field.label} — {field.field_type === "select" ? "قائمة" : "نص"} — {field.scope === "both" ? "الاثنان" : field.scope === "tickets" ? "صيانة" : "تركيبات"}{field.required ? " — إلزامي" : ""}{!field.active ? " — معطّل" : ""}</span>{field.active ? <button type="button" className="secondary-button" onClick={() => void disable(field)}>تعطيل</button> : <span>محفوظ</span>}</div>)}</div></section>;
}

function NavigationSettings({ items, onChange }: { items: CustomNavigationItem[]; onChange: (items: CustomNavigationItem[]) => void }) {
  const [label, setLabel] = useState("");
  const [target, setTarget] = useState<View>("dashboard");
  const [allowedRoles, setAllowedRoles] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<number | undefined>();
  const roles = [{ value: "admin", label: "مدير النظام" }, { value: "customer_service_maintenance", label: "خدمة عملاء صيانة" }, { value: "customer_service_installations", label: "خدمة عملاء تركيب" }, { value: "programming_technician", label: "فني برمجي" }, { value: "installation_manager", label: "مدير المركبين" }, { value: "field_technician", label: "فني تركيب" }, { value: "custom", label: "دور مخصص" }];
  const destinations: Array<{ value: View; label: string }> = [
    { value: "dashboard", label: "الرئيسية" }, { value: "tickets", label: "طلبات الصيانة" },
    { value: "installations", label: "التركيبات اليومية" }, { value: "new-ticket", label: "إنشاء طلب جديد" },
    { value: "pending", label: "الطلبات المعلقة" }, { value: "completed", label: "الطلبات المنجزة" },
    { value: "archive", label: "الأرشيف" }, { value: "accounts", label: "الحسابات" },
  ];
  const reset = () => { setLabel(""); setTarget("dashboard"); setAllowedRoles([]); setEditingId(undefined); };
  const save = async () => {
    const cleanLabel = label.trim();
    if (!cleanLabel) return;
    if (editingId) {
      const updated = { id: editingId, label: cleanLabel, target, allowed_roles: allowedRoles };
      onChange(items.map((item) => item.id === editingId ? { ...item, ...updated } : item));
      try { await apiFetch(`/api/navigation-items/${editingId}`, { method: "PATCH", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(updated) }); } catch { /* يعمل محلياً في وضع التجربة */ }
      reset(); return;
    }
    const temporary: CustomNavigationItem = { label: cleanLabel, target, allowed_roles: allowedRoles };
    onChange([...items, temporary]);
    try {
      const response = await apiFetch("/api/navigation-items", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(temporary) });
      if (response.ok) {
        const data = await response.json() as { item: CustomNavigationItem };
        onChange([...items, data.item]);
      }
    } catch { /* يعمل محلياً في وضع التجربة */ }
    reset();
  };
  const edit = (item: CustomNavigationItem) => { setLabel(item.label); setTarget(item.target); setAllowedRoles(item.allowed_roles || []); setEditingId(item.id); };
  const remove = async (item: CustomNavigationItem) => {
    onChange(items.filter((entry) => entry !== item));
    if (!item.id) return;
    try { await apiFetch(`/api/navigation-items/${item.id}`, { method: "DELETE", credentials: "same-origin" }); } catch { /* لا توجد خدمة API في وضع التجربة */ }
  };
  return <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">تخصيص الواجهة</span><h2>إدارة القائمة الجانبية</h2></div><Menu size={20} /></div><p className="settings-help">أضف اسماً للقائمة واختر الصفحة والأدوار المسموح لها برؤيتها. اترك الأدوار فارغة لإتاحتها للجميع.</p><div className="form-grid"><label><span>اسم عنصر القائمة</span><input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="مثال: متابعة خاصة" /></label><label><span>الصفحة التي يفتحها</span><select value={target} onChange={(event) => setTarget(event.target.value as View)}>{destinations.map((destination) => <option key={destination.value} value={destination.value}>{destination.label}</option>)}</select></label></div><fieldset className="permissions-editor"><legend>الأدوار المسموح لها</legend><p>إن لم تحدد أي دور، سيظهر العنصر لجميع الأدوار.</p><div>{roles.map((role) => <label key={role.value}><input type="checkbox" checked={allowedRoles.includes(role.value)} onChange={(event) => setAllowedRoles((current) => event.target.checked ? [...current, role.value] : current.filter((value) => value !== role.value))} /><span>{role.label}</span></label>)}</div></fieldset><div className="settings-actions"><button type="button" className="primary-button" onClick={() => void save()}>{editingId ? "حفظ التعديل" : "إضافة للقائمة الجانبية"}</button>{editingId && <button type="button" className="secondary-button" onClick={reset}>إلغاء</button>}</div><div className="settings-package-list">{items.map((item) => <div key={item.id || `${item.label}-${item.target}`}><span>{item.label} <small>يفتح: {destinations.find((entry) => entry.value === item.target)?.label} · {item.allowed_roles?.length ? item.allowed_roles.length + " أدوار" : "كل الأدوار"}</small></span><div><button type="button" className="secondary-button" onClick={() => edit(item)}>تعديل</button><button type="button" className="secondary-button" onClick={() => void remove(item)}>حذف</button></div></div>)}</div></section>;
}

function CoreNavigationSettings({ config, onChange }: { config: CoreNavigationConfig; onChange: (next: CoreNavigationConfig) => void }) {
  const [saved, setSaved] = useState(false);
  const update = (id: View, patch: Partial<CoreNavigationConfig[View]>) => onChange({ ...config, [id]: { ...config[id], ...patch } });
  const roles = [{ value: "admin", label: "مدير النظام" }, { value: "manager", label: "مدير" }, { value: "customer_service_maintenance", label: "خدمة عملاء صيانة" }, { value: "customer_service_installations", label: "خدمة عملاء تركيب" }, { value: "programming_technician", label: "فني برمجي" }, { value: "installation_manager", label: "مدير المركبين" }, { value: "field_technician", label: "فني تركيب" }, { value: "custom", label: "دور مخصص" }];
  const save = async () => {
    const values = Object.fromEntries(navItems.flatMap((item) => [[`nav_label_${item.id}`, config[item.id].label], [`nav_visible_${item.id}`, String(config[item.id].visible)], [`nav_roles_${item.id}`, JSON.stringify(config[item.id].allowedRoles)]]));
    try { await apiFetch("/api/settings", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(values) }); } catch { /* يعمل محلياً في وضع التجربة */ }
    setSaved(true);
  };
  return <section className="panel form-section"><div className="section-title"><div><span className="section-kicker">القائمة الأساسية</span><h2>تعديل القوائم الجانبية الأساسية</h2></div><SlidersHorizontal size={20} /></div><p className="settings-help">غيّر الاسم أو أظهر/أخفِ القائمة وحدد الأدوار التي تراها. اترك الأدوار فارغة لإظهارها للجميع. إعدادات الأدمن محمية ومدير النظام فقط يراها.</p><div className="settings-package-list">{navItems.map((item) => <div key={item.id}><label><span>اسم القائمة</span><input value={config[item.id].label} onChange={(event) => update(item.id, { label: event.target.value })} /></label><label className="remember-row"><input type="checkbox" checked={item.id === "settings" ? true : config[item.id].visible} disabled={item.id === "settings"} onChange={(event) => update(item.id, { visible: event.target.checked })} /><span>{item.id === "settings" ? "محمي" : "إظهار"}</span></label><fieldset className="permissions-editor"><legend>يظهر للأدوار</legend><div>{roles.map((role) => <label key={role.value}><input type="checkbox" checked={item.id === "settings" ? role.value === "admin" : config[item.id].allowedRoles.includes(role.value)} disabled={item.id === "settings"} onChange={(event) => update(item.id, { allowedRoles: event.target.checked ? [...config[item.id].allowedRoles, role.value] : config[item.id].allowedRoles.filter((value) => value !== role.value) })} /><span>{role.label}</span></label>)}</div></fieldset></div>)}</div><button type="button" className="primary-button" onClick={() => void save()}>حفظ إعدادات القائمة</button>{saved && <p className="inline-message">تم حفظ إعدادات القائمة</p>}</section>;
}

// AMIRA-SYS V36-R2 — Display-only formatting for existing ticket notes.
// Storage, permissions, transfer history and optional note fields are unchanged.
type AmiraNoteView = {
  key: string;
  kind: "base" | "customer" | "programming";
  title: string;
  text: string;
  actor?: string;
  timestamp?: string;
};

function parseAmiraTicketNotes(raw: string): AmiraNoteView[] {
  const text = String(raw || "").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  // Existing V36-R1 backend appends: [direction — employee — ISO timestamp] note.
  // Preserve all text; do not rewrite the database or modify the original note.
  const marker = /\[(تحويل إلى خدمة العملاء|إرجاع إلى الفني البرمجي)\s+—\s+(.+?)\s+—\s+(\d{4}-\d{2}-\d{2}T[^\]\r\n]+)\]\s*/g;
  const marks = Array.from(text.matchAll(marker));
  if (!marks.length) return [{ key: "base", kind: "base", title: "ملاحظات الشكوى الأساسية", text }];
  const records: AmiraNoteView[] = [];
  const initial = text.slice(0, marks[0].index || 0).trim();
  if (initial) records.push({ key: "base", kind: "base", title: "ملاحظات الشكوى الأساسية", text: initial });
  marks.forEach((mark, index) => {
    const begin = (mark.index || 0) + mark[0].length;
    const next = marks[index + 1];
    const end = next ? (next.index || 0) : text.length;
    const body = text.slice(begin, end).trim();
    if (!body) return;
    const returning = mark[1] === "إرجاع إلى الفني البرمجي";
    records.push({
      key: `transfer-${index}`,
      kind: returning ? "programming" : "customer",
      title: returning ? "إرجاع إلى الفني البرمجي" : "تحويل إلى خدمة العملاء",
      text: body,
      actor: mark[2].trim(),
      timestamp: mark[3].trim(),
    });
  });
  return records;
}

function amiraNoteTimestamp(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ar-SY", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function TicketNoteHistory({ notes }: { notes: string }) {
  const entries = parseAmiraTicketNotes(notes);
  if (!entries.length) return <p className="amira-note-history__empty">لا توجد ملاحظات إضافية.</p>;
  const baseNotes = entries.filter((item) => item.kind === "base");
  const transferNotes = entries.filter((item) => item.kind !== "base").reverse();
  const card = (item: AmiraNoteView) => (
    <article className={`amira-note-history__card amira-note-history__card--${item.kind}`} key={item.key}>
      <div className="amira-note-history__head">
        <span className="amira-note-history__icon" aria-hidden="true"><FileText size={17} /></span>
        <strong className="amira-note-history__title">{item.title}</strong>
      </div>
      <p className="amira-note-history__body" dir="auto">{item.text}</p>
      {(item.actor || item.timestamp) && <div className="amira-note-history__meta">
        {item.actor && <span><UserCog size={14} aria-hidden="true" /> {item.actor}</span>}
        {item.timestamp && <time dateTime={item.timestamp}><Clock3 size={14} aria-hidden="true" /> {amiraNoteTimestamp(item.timestamp)}</time>}
      </div>}
    </article>
  );
  return <div className="amira-note-history" dir="rtl">
    {baseNotes.map(card)}
    {transferNotes.length > 0 && <div className="amira-note-history__divider">ملاحظات التحويل والإرجاع <small>الأحدث أولاً</small></div>}
    {transferNotes.map(card)}
  </div>;
}

// AMIRA EVIDENCE V38: safe client-side compression. Base64 is ~33% larger than the image bytes.
// Limit each encoded image to 950k characters, keeping both images plus JSON under ~2 MB.
const AMIRA_EVIDENCE_EACH_LIMIT = 950_000;
const AMIRA_EVIDENCE_PAIR_LIMIT = 2_000_000;
const amiraEvidenceEncodedLength = (value: string) => value.startsWith("data:image/") ? value.length : 0;
const amiraEvidenceKilobytes = (value: string) => {
  if (!value.startsWith("data:image/")) return 0;
  const comma = value.indexOf(",");
  return comma < 0 ? 0 : Math.ceil(((value.length - comma - 1) * 3) / 4 / 1024);
};
const amiraReadEvidenceDataURL = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ""));
  reader.onerror = () => reject(new Error("تعذّرت قراءة الصورة. حاول اختيارها من جديد."));
  reader.readAsDataURL(blob);
});
const amiraCompressEvidence = async (file: File): Promise<string> => {
  if (file.type && !file.type.startsWith("image/")) throw new Error("يجب اختيار صورة، وليس ملفاً آخر.");
  if (file.size > 40 * 1024 * 1024) throw new Error("الصورة الأصلية كبيرة جداً. اختر نسخة أصغر من 40 ميغابايت.");
  // Keep already-small standard web images lossless; re-encode large photos/screenshots only.
  if (file.size <= 680_000 && ["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    const original = await amiraReadEvidenceDataURL(file);
    if (original.length <= AMIRA_EVIDENCE_EACH_LIMIT) return original;
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("تعذّر فتح الصورة بهذا التنسيق. جرّب JPG أو PNG."));
      image.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 60_000_000) {
      throw new Error("أبعاد الصورة غير مدعومة، يرجى اختيار لقطة شاشة بحجم أصغر.");
    }
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("المتصفح لا يدعم ضغط الصور على هذا الجهاز.");
    // Prioritize readability of signal/speed-test numbers over aggressive resizing.
    for (const maxSide of [2600, 2300, 2000, 1800, 1600, 1400, 1200]) {
      const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.94, 0.88, 0.82, 0.76]) {
        let candidate = canvas.toDataURL("image/webp", quality);
        if (!candidate.startsWith("data:image/webp")) candidate = canvas.toDataURL("image/jpeg", quality);
        if (candidate.startsWith("data:image/") && candidate.length <= AMIRA_EVIDENCE_EACH_LIMIT) return candidate;
      }
    }
    throw new Error("تعذّر ضغط الصورة مع الحفاظ على وضوحها. قصّ الجزء المهم من الصورة ثم حاول مجدداً.");
  } finally {
    URL.revokeObjectURL(url);
  }
};

// AMIRA V39 PHOTO-HOOK FIX: photo zoom owns its React hooks independently.
// Mount/unmount is safe when the ticket or evidence image changes.
function AmiraEvidenceZoom({ src, label }: { src: string; label: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);
  return <>
    <button type="button" className="amira-evidence-zoom" onClick={() => setOpen(true)} aria-label={`تكبير صورة ${label}`} title="اضغط لتكبير الصورة"><img src={src} alt={label} /><span>تكبير الصورة</span></button>
    {open && <div className="amira-evidence-lightbox" onClick={() => setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label={`عرض صورة ${label}`} className="amira-evidence-lightbox__content" onClick={(event) => event.stopPropagation()}>
        <div className="amira-evidence-lightbox__head"><strong>{label}</strong><button type="button" className="secondary-button" onClick={() => setOpen(false)} aria-label="إغلاق الصورة"><X size={19} /> إغلاق</button></div>
        <img src={src} alt={label} />
      </div>
    </div>}
  </>;
}

function TicketDrawer({ ticket, onClose, onAdvance, onUpdate, onDelete, onReopen, canReopenArchive, technicians, lockedBy, currentRole, currentUserName, currentUserId }: { ticket: Ticket | null; onClose: () => void; onReopen: (t: Ticket, reason: string) => Promise<boolean>; canReopenArchive: boolean; onAdvance: (t: Ticket, technician?: string, updates?: Partial<Pick<Ticket, "phone" | "result" | "diagnosis" | "notes" | "status" | "location" | "dishPhoto" | "speedPhoto" | "selfHandled">> & { transferNote?: string }, nextStage?: Stage) => void; onUpdate: (t: Ticket, updates: Partial<Pick<Ticket, "technician" | "name" | "phone" | "nationalId" | "package" | "subject" | "notes" | "location">>) => void; onDelete: (t: Ticket) => void; technicians: string[]; lockedBy: string | null; currentRole: string; currentUserName: string; currentUserId: number }) {
  const [archiveReopenReason, setArchiveReopenReason] = useState("");
  const [archiveReopenBusy, setArchiveReopenBusy] = useState(false);
  const [archiveReopenConfirm, setArchiveReopenConfirm] = useState(false);
  const [assignedTechnician, setAssignedTechnician] = useState("");
  const [results, setResults] = useState(["قيد الفحص", "موعد صيانة", "تم الإصلاح", "لم يتم الإصلاح"]);
  const [diagnoses, setDiagnoses] = useState(["ضبط إشارة الصحن", "خلل بالراوتر", "تغيير الكبل"]);
  const [postponementReasons, setPostponementReasons] = useState(["تم التأجيل من قبل الزبون", "تعذر الوصول"]);
  const [inspectionResult, setInspectionResult] = useState(""); const [technicalDiagnosis, setTechnicalDiagnosis] = useState(""); const [postponementReason, setPostponementReason] = useState(""); const [customerDecision, setCustomerDecision] = useState(""); const [returnNote, setReturnNote] = useState(""); const [programmingTransferNote, setProgrammingTransferNote] = useState(""); const [customerLocation, setCustomerLocation] = useState(""); const [customerPhone, setCustomerPhone] = useState(""); const [dishPhoto, setDishPhoto] = useState(""); const [speedPhoto, setSpeedPhoto] = useState(""); const [editing, setEditing] = useState(false); const [editName, setEditName] = useState(""); const [editPhone, setEditPhone] = useState(""); const [editNotes, setEditNotes] = useState(""); const [editLocation, setEditLocation] = useState("");
// AMIRA V38 HOOK FIX: hooks must precede early return.
  const [amiraEvidenceProcessing, setAmiraEvidenceProcessing] = useState({ dish: false, speed: false });
  const [amiraEvidenceError, setAmiraEvidenceError] = useState("");
  const [amiraEvidenceOriginalSizes, setAmiraEvidenceOriginalSizes] = useState<{dish:number|null;speed:number|null}>({dish:null,speed:null});
  const amiraEvidenceReadSeq = useRef({ dish: 0, speed: 0 });
  useEffect(() => { if (!ticket) return; setArchiveReopenReason(""); setArchiveReopenConfirm(false); setArchiveReopenBusy(false); setAssignedTechnician(ticket.technician || ""); setInspectionResult(ticket.result || ""); setTechnicalDiagnosis(ticket.diagnosis === "—" ? "" : ticket.diagnosis || ""); setPostponementReason(""); setCustomerDecision(""); setReturnNote(""); setProgrammingTransferNote(""); setCustomerLocation(ticket.location || ""); setCustomerPhone(ticket.phone || ""); setDishPhoto(ticket.dishPhoto || ""); setSpeedPhoto(ticket.speedPhoto || ""); amiraEvidenceReadSeq.current.dish++; amiraEvidenceReadSeq.current.speed++; setAmiraEvidenceProcessing({dish:false,speed:false}); setAmiraEvidenceError(""); setAmiraEvidenceOriginalSizes({dish:null,speed:null}); setEditing(false); setEditName(ticket.name); setEditPhone(ticket.phone); setEditNotes(ticket.notes); setEditLocation(ticket.location || ""); const load = async (key:string, fallback:string[], apply:(items:string[])=>void) => { try { const r=await apiFetch(`/api/option-lists?key=${key}`); const d=await r.json() as {options?:OptionItem[]}; if(d.options?.length) apply(d.options.map((item)=>item.label)); else apply(fallback); } catch { apply(fallback); } }; void load("inspection_results",results,setResults); void load("technical_diagnoses",diagnoses,setDiagnoses); void load("postponement_reasons",postponementReasons,setPostponementReasons); }, [ticket?.id]);
  if (!ticket) return null;
  const steps: { id: Stage; label: string; icon: typeof Home }[] = [{ id: "customer", label: "استقبال الشكوى", icon: Headphones }, { id: "programming", label: "الفحص التقني", icon: Radio }, { id: "installation_manager", label: "مدير المركبين", icon: UserCog }, { id: "field", label: "فني التركيب", icon: Wrench }, { id: "review", label: "التدقيق والإغلاق", icon: Check }];
  const order = ["customer", "programming", "installation_manager", "field", "review", "archived"];
  const current = order.indexOf(ticket.stage);
  const systemController = ["admin", "manager", "custom"].includes(currentRole);
  const isCustomerService = ["customer_service_maintenance", "customer_service_installations"].includes(currentRole);
  const canEditOwnTicket = isCustomerService && ticket.createdBy === currentUserId && ticket.stage === "customer";
  const canAdvanceTicket = systemController || (ticket.stage === "programming" && currentRole === "programming_technician") || (ticket.stage === "customer" && isCustomerService) || (ticket.stage === "installation_manager" && currentRole === "installation_manager") || (ticket.stage === "field" && ["field_technician", "installation_manager"].includes(currentRole)) || (ticket.stage === "review" && (currentRole === "installation_manager" || isCustomerService));
  const evidenceEditor = ticket.stage === "field" && (currentRole === "field_technician" || currentRole === "installation_manager");
  const readEvidence = async (file: File | undefined, apply: (value: string) => void, key: "dish" | "speed") => {
    if (!file) return;
    const seq = ++amiraEvidenceReadSeq.current[key];
    setAmiraEvidenceProcessing((v) => ({ ...v, [key]: true }));
    setAmiraEvidenceError("");
    try {
      const compressed = await amiraCompressEvidence(file);
      if (amiraEvidenceReadSeq.current[key] === seq) { apply(compressed); setAmiraEvidenceOriginalSizes((v) => ({...v,[key]:file.size})); }
    } catch (error) {
      if (amiraEvidenceReadSeq.current[key] === seq) setAmiraEvidenceError(error instanceof Error ? error.message : "تعذّر ضغط الصورة");
    } finally {
      if (amiraEvidenceReadSeq.current[key] === seq) setAmiraEvidenceProcessing((v) => ({ ...v, [key]: false }));
    }
  };
  const amiraEvidenceTotal = amiraEvidenceEncodedLength(dishPhoto) + amiraEvidenceEncodedLength(speedPhoto);
  const amiraEvidenceOverflow = amiraEvidenceTotal > AMIRA_EVIDENCE_PAIR_LIMIT;
  const amiraEvidenceBusy = amiraEvidenceProcessing.dish || amiraEvidenceProcessing.speed;
  const repairedByProgramming = ticket.stage === "customer" && ticket.result === "تم الإصلاح";
  const actionBlocked = (ticket.stage === "review" && (!ticket.dishPhoto || !ticket.speedPhoto)) || (ticket.stage === "field" && (amiraEvidenceBusy || amiraEvidenceOverflow)) || (ticket.stage === "installation_manager" && !assignedTechnician) || (ticket.stage === "programming" && (!inspectionResult || !technicalDiagnosis)) || (ticket.stage === "customer" && !repairedByProgramming && (!customerDecision || (customerDecision === "dispatch" && (!customerLocation.trim() || !customerPhone.trim())))) || (ticket.stage === "field" && !postponementReason && (!dishPhoto || !speedPhoto));
  return (
    <div className="drawer-layer" role="dialog" aria-modal="true" aria-label={`تفاصيل الطلب ${ticket.id}`}>
      <button className="drawer-scrim" onClick={onClose} aria-label="إغلاق التفاصيل" />
      <aside className="ticket-drawer">
        <div className="drawer-head"><div><span className="ticket-id">{ticket.id}</span><h2>{ticket.subject}</h2></div><button className="icon-button" onClick={onClose}><X size={20} /></button></div>
        <div className="drawer-scroll">
          <div className="drawer-status"><span className={`status-pill ${statusClass[ticket.status] || "status-blue"}`}><i />{ticket.status}</span><span>آخر تحديث: {ticket.updated}</span></div>
          <div className="customer-card"><div className="avatar large">{ticket.name.charAt(0)}</div><div><h3>{ticket.name}</h3><a className="phone-link" href={phoneUrl(ticket.phone)} dir="ltr"><Phone size={14} /> {ticket.phone}</a></div><a className="secondary-button small" href={phoneUrl(ticket.phone)}><Phone size={15} /> اتصال</a></div>
          <section className="drawer-section customer-input-summary"><h3>معلومات أدخلتها خدمة العملاء</h3><div className="detail-grid"><div><span>الرقم الوطني</span><strong>{ticket.nationalId || "غير محدد"}</strong></div><div><span>رقم الهاتف</span><strong dir="ltr">{ticket.phone || "غير محدد"}</strong></div><div><span>الباقة</span><strong>{ticket.package || "غير محددة"}</strong></div><div><span>سرعة الباقة</span><strong>{ticket.speed || "غير محددة"}</strong></div><div><span>موضوع الطلب</span><strong>{ticket.subject || "غير محدد"}</strong></div><div><span>مكان الاتصال بالبرج</span><strong>{ticket.tower || "غير محدد"}</strong></div><div><span>موقع المشترك</span><strong>{ticket.location || "غير محدد"}</strong></div><div><span>تاريخ الإنشاء</span><strong>{ticket.created}</strong></div></div></section>
          {ticket.phone && <div className="location-card contact-card"><Phone size={19} /><div><span>رقم هاتف المشترك</span><strong dir="ltr">{ticket.phone}</strong></div><a href={phoneUrl(ticket.phone)}>اتصال</a></div>}
          {ticket.location && <div className="location-card"><MapPin size={19} /><div><span>موقع المشترك</span><strong>{ticket.location}</strong></div><a href={mapUrl(ticket.location)} target="_blank" rel="noreferrer">فتح الخريطة</a></div>}
          <section className="drawer-section"><h3>مسار الطلب</h3><div className="workflow-steps">{steps.map((s, i) => { const Icon = s.icon; const reached = i <= Math.min(current, 3); return <div key={s.id} className={reached ? "reached" : ""}><span><Icon size={16} /></span><b>{s.label}</b>{i < steps.length - 1 && <i />}</div>; })}</div></section>
          <section className="drawer-section"><h3>تفاصيل الشكوى وملاحظات خدمة العملاء</h3><TicketNoteHistory notes={ticket.notes} /></section>
          {canEditOwnTicket && <section className="drawer-section assignment-box"><h3>تعديل الطلب الذي أنشأته</h3>{editing ? <><label><span>اسم المشترك</span><input value={editName} onChange={(event) => setEditName(event.target.value)} /></label><label><span>رقم الهاتف</span><input value={editPhone} onChange={(event) => setEditPhone(event.target.value)} dir="ltr" /></label><label><span>الموقع</span><input value={editLocation} onChange={(event) => setEditLocation(event.target.value)} dir="ltr" /></label><label><span>الملاحظات</span><textarea value={editNotes} onChange={(event) => setEditNotes(event.target.value)} rows={3} /></label><div className="settings-actions"><button type="button" className="primary-button" onClick={() => { onUpdate(ticket, { name: editName.trim(), phone: editPhone.trim(), location: editLocation.trim(), notes: editNotes.trim() }); setEditing(false); }}>حفظ التعديل</button><button type="button" className="secondary-button" onClick={() => setEditing(false)}>إلغاء</button></div></> : <div className="settings-actions"><button type="button" className="secondary-button" onClick={() => setEditing(true)}>تعديل البيانات</button></div>}</section>}
          {currentRole === "admin" && <section className="drawer-section assignment-box admin-danger-zone"><h3>إجراء مدير النظام</h3><p>سيصل طلب الحذف إلى قائمة الموافقات، ولا يُحذف الطلب إلا بعد اعتماده.</p><button type="button" className="secondary-button" onClick={() => onDelete(ticket)}>طلب حذف الطلب</button></section>}
          {ticket.stage === "customer" && (isCustomerService || systemController) && <section className="drawer-section assignment-box"><h3>قرار خدمة العملاء</h3>{repairedByProgramming ? <p>تم الإصلاح من قبل الفني البرمجي. راجع النتيجة ثم اعتمد إغلاق الطلب وأرشفته.</p> : <><p>اختر التحويل للصيانة الميدانية عند الحاجة، أو أغلق الطلب وأرشفه إن لم يعد بحاجة لها.</p><select value={customerDecision} onChange={(event) => setCustomerDecision(event.target.value)}><option value="">اختر الإجراء</option><option value="dispatch">بحاجة صيانة ميدانية — تحويل لمدير المركبين</option><option value="close">لا يحتاج صيانة ميدانية — إغلاق وأرشفة</option></select>{customerDecision === "dispatch" && <div className="dispatch-contact-fields"><strong>بيانات مطلوبة قبل التحويل</strong><label><span>رقم هاتف المشترك <b>*</b></span><input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder="09XX XXX XXX" inputMode="tel" dir="ltr" /></label><label><span>موقع المشترك <b>*</b></span><input value={customerLocation} onChange={(event) => setCustomerLocation(event.target.value)} placeholder="36.162862, 37.155840 أو رابط/عنوان الموقع" dir="ltr" /></label></div>}</>}</section>}
          {ticket.stage === "customer" && (isCustomerService || ["admin", "manager"].includes(currentRole)) &&
            <section className="drawer-section assignment-box amira-transfer-card amira-transfer-card--return">
              <div className="amira-transfer-card__heading">
                <span className="amira-transfer-card__icon"><Radio size={19} /></span>
                <div><h3>إعادة الطلب إلى الفني البرمجي</h3><p>أضف توضيحاً للفني البرمجي عند الحاجة، أو أعد الطلب مباشرةً.</p></div>
                <span className="amira-transfer-card__optional">اختياري</span>
              </div>
              <label className="amira-transfer-card__field">
                <span>سبب الإرجاع / ملاحظات التحويل</span>
                <textarea rows={4} maxLength={1000} value={returnNote} onChange={(event) => setReturnNote(event.target.value)} placeholder="مثلاً: يرجى إعادة فحص الاتصال… أو اترك الملاحظات فارغة" />
                <span className="amira-transfer-card__foot"><span>يمكن إرجاع الطلب بدون تعبئة الملاحظات.</span><b>{returnNote.length} / 1000</b></span>
              </label>
              {!lockedBy && <button className="secondary-button" type="button" onClick={() => onAdvance(ticket, undefined, { status: "بانتظار إعادة الفحص البرمجي", transferNote: returnNote.trim() }, "programming")}><Radio size={18} /> إرجاع إلى الفني البرمجي</button>}
            </section>}
          {currentRole === "installation_manager" && ["installation_manager", "field"].includes(ticket.stage) && <section className="drawer-section assignment-box"><h3>{ticket.stage === "field" ? "تغيير فني التركيب" : "تعيين فني التركيب"}</h3><p>{ticket.stage === "field" ? "يمكنك نقل الطلب إلى فني تركيب آخر في أي وقت." : "اختر فني التركيب الذي سيستلم هذا الطلب، أو نفّذه بنفسك."}</p><select value={assignedTechnician} onChange={(event) => setAssignedTechnician(event.target.value)}><option value="">اختر فني التركيب</option>{technicians.map((technician) => <option key={technician} value={technician}>{technician}</option>)}</select>{ticket.stage === "field" && <button type="button" className="secondary-button" disabled={!assignedTechnician || assignedTechnician === ticket.technician} onClick={() => onUpdate(ticket, { technician: assignedTechnician })}>حفظ تغيير الفني</button>}</section>}
          {ticket.stage === "programming" && (currentRole === "programming_technician" || systemController) ? <section className="drawer-section assignment-box"><h3>الفحص والتشخيص</h3><label><span>نتيجة الفحص</span><select value={inspectionResult} onChange={(event)=>setInspectionResult(event.target.value)}><option value="">اختر النتيجة</option>{results.map((item)=><option key={item}>{item}</option>)}</select></label><label><span>تشخيص القسم التقني</span><select value={technicalDiagnosis} onChange={(event)=>setTechnicalDiagnosis(event.target.value)}><option value="">اختر التشخيص</option>{diagnoses.map((item)=><option key={item}>{item}</option>)}</select></label></section> : <section className="drawer-section result-section"><h3>الفحص والتشخيص</h3><div><span>نتيجة الفحص</span><strong>{ticket.result}</strong></div><div><span>تشخيص القسم التقني</span><strong>{ticket.diagnosis}</strong></div></section>}
          {ticket.stage === "programming" && (currentRole === "programming_technician" || systemController) &&
            <section className="drawer-section assignment-box amira-transfer-card amira-transfer-card--to-customer">
              <div className="amira-transfer-card__heading">
                <span className="amira-transfer-card__icon"><FileText size={19} /></span>
                <div><h3>ملاحظات التحويل إلى خدمة العملاء</h3><p>رسالة إضافية من الفني البرمجي توضح نتيجة المتابعة أو المطلوب من خدمة العملاء.</p></div>
                <span className="amira-transfer-card__optional">اختياري</span>
              </div>
              <label className="amira-transfer-card__field">
                <span>ملاحظات الفني البرمجي لخدمة العملاء</span>
                <textarea rows={4} maxLength={1000} value={programmingTransferNote} onChange={(event) => setProgrammingTransferNote(event.target.value)} placeholder="مثلاً: يرجى التواصل مع المشترك للتأكد من عودة الخدمة… ويمكن تركه فارغاً" />
                <span className="amira-transfer-card__foot"><span>لن تمنع الملاحظات الفارغة تحويل الطلب.</span><b>{programmingTransferNote.length} / 1000</b></span>
              </label>
            </section>}
          {ticket.stage === "field" && <section className="drawer-section assignment-box"><h3>سبب التأجيل <small>اختياري</small></h3><select value={postponementReason} onChange={(event)=>setPostponementReason(event.target.value)}><option value="">تمت الصيانة — لا يوجد تأجيل</option>{postponementReasons.map((item)=><option key={item}>{item}</option>)}</select></section>}
          {(evidenceEditor || ticket.stage === "review" || ticket.stage === "archived") && <section className="drawer-section evidence"><h3>صور إثبات الصيانة</h3>{ticket.stage === "review" && <p>افتح الصورتين لمراجعة إشارة الصحن وسرعة العميل قبل اعتماد الأرشفة.</p>}{evidenceEditor && <p>صورتان إلزاميتان: إشارة الصحن ونتيجة سرعة العميل. يتم ضغط الصورتين تلقائياً، ويجب ألا يتجاوز حجمهما الإجمالي عند الإرسال 2 ميغابايت.</p>}<div className="evidence-grid">{([['dish','إشارة الصحن',ticket.stage === 'review' || ticket.stage === 'archived' ? (ticket.dishPhoto || '') : dishPhoto,setDishPhoto,ImageIcon],['speed','سرعة العميل',ticket.stage === 'review' || ticket.stage === 'archived' ? (ticket.speedPhoto || '') : speedPhoto,setSpeedPhoto,Activity]] as const).map(([key,label,value,setValue,Icon])=><div key={key} className={value ? "evidence-ready" : ""}>{value ? <AmiraEvidenceZoom src={value} label={label} /> : <Icon />}<span>{label}</span>{evidenceEditor && <label className="secondary-button small"><input type="file" accept="image/*" hidden onChange={(event)=>{ void readEvidence(event.target.files?.[0],setValue,key); event.target.value = ""; }} />{value ? "استبدال الصورة" : "رفع الصورة"}</label>}{value && value.startsWith("data:image/") && <small>{amiraEvidenceOriginalSizes[key] !== null ? `قبل: ${Math.ceil((amiraEvidenceOriginalSizes[key] || 0) / 1024)} ك.ب. · ` : ""}بعد الضغط: {amiraEvidenceKilobytes(value)} ك.ب.</small>}{!evidenceEditor && !value && <small>لم تُرفع</small>}</div>)}</div>{evidenceEditor && <p className="inline-message" role="status">{amiraEvidenceBusy ? "جارٍ ضغط الصورة تلقائياً... " : ""}الحجم الإجمالي بعد الضغط: {Math.ceil(amiraEvidenceTotal / 1024)} ك.ب. من أصل 2000 ك.ب.</p>}{evidenceEditor && (amiraEvidenceError || amiraEvidenceOverflow) && <p className="inline-message" role="alert">{amiraEvidenceError || "الحجم الإجمالي للصورتين تجاوز الحد المسموح، يرجى إعادة اختيار الصورتين ليُعاد ضغطهما."}</p>}</section>}
          {ticket.stage === "archived" && <div className="archive-note"><Archive size={19} /><div><strong>طلب مؤرشف</strong><span>سيتم حذف صور الإثبات تلقائياً بعد 20 يوماً.</span>{Number(ticket.reopenCount || 0) > 0 && <small>تمت إعادة فتح الطلب {Number(ticket.reopenCount)} مرة سابقاً</small>}{canReopenArchive && <div style={{marginTop:12}}><button type="button" className="primary-button" disabled={archiveReopenBusy} onClick={() => setArchiveReopenConfirm(true)}><RefreshCw size={17} /> إعادة فتح وتحويل للفني البرمجي</button></div>}{archiveReopenConfirm && canReopenArchive && <div className="amira-reopen-controls" style={{marginTop:12,display:"grid",gap:10}}><label><span>سبب إعادة فتح الطلب (اختياري)</span><textarea rows={3} maxLength={1000} value={archiveReopenReason} onChange={(e) => setArchiveReopenReason(e.target.value)} placeholder="مثلاً: عادت مشكلة الإنترنت عند المشترك" /></label><span>سيُعاد الطلب بنفس رقمه إلى الفني البرمجي، مع حفظ سجل الأرشفة السابق.</span><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" className="primary-button" disabled={archiveReopenBusy} onClick={() => { setArchiveReopenBusy(true); void onReopen(ticket, archiveReopenReason).then((ok) => {if(!ok)setArchiveReopenBusy(false);}); }}>تأكيد إعادة الفتح</button><button type="button" className="secondary-button" disabled={archiveReopenBusy} onClick={() => setArchiveReopenConfirm(false)}>إلغاء</button></div></div>}</div></div>}
        </div>
        {lockedBy && <div className="inline-message">قيد التعديل من {lockedBy} — العرض للقراءة فقط.</div>}{ticket.stage !== "archived" && <div className="drawer-actions"><button className="secondary-button" onClick={onClose}>إغلاق</button>{!lockedBy && canAdvanceTicket && <>{ticket.stage === "installation_manager" && <button className="secondary-button" type="button" onClick={() => onAdvance(ticket, currentUserName, { selfHandled: 1, status: "قيد التنفيذ" }, "field")}>سأنفذها بنفسي</button>}<button className="primary-button" disabled={actionBlocked} onClick={() => { if (ticket.stage === "programming") { onAdvance(ticket, undefined, { result: inspectionResult, diagnosis: technicalDiagnosis, status: "بانتظار متابعة خدمة العملاء", transferNote: programmingTransferNote.trim() }, "customer"); return; } if (ticket.stage === "customer") { const closeDirectly = ticket.result === "تم الإصلاح"; onAdvance(ticket, undefined, !closeDirectly && customerDecision === "dispatch" ? { phone: customerPhone.trim(), location: customerLocation.trim() } : { status: "مغلق" }, !closeDirectly && customerDecision === "dispatch" ? "installation_manager" : "archived"); return; } onAdvance(ticket, assignedTechnician, ticket.stage === "field" ? postponementReason ? { status: "بانتظار رد المشترك", notes: `${ticket.notes}${ticket.notes ? " — " : ""}سبب التأجيل: ${postponementReason}` } : { dishPhoto, speedPhoto, status: "تمت الزيارة وتم الحل" } : undefined); }}>{ticket.stage === "review" ? <><Check size={18} /> اعتماد وأرشفة</> : ticket.stage === "programming" ? <><Headphones size={18} /> تحويل لخدمة العملاء</> : ticket.stage === "customer" ? repairedByProgramming || customerDecision === "close" ? <><Archive size={18} /> إغلاق وأرشفة</> : <><UserCog size={18} /> حفظ الرقم والموقع وتحويل لمدير المركبين</> : ticket.stage === "installation_manager" ? <><Wrench size={18} /> إرسال لفني التركيب</> : ticket.stage === "field" && postponementReason ? <><ChevronLeft size={18} /> حفظ التأجيل</> : <><Check size={18} /> إرسال الصور للمراجعة</>}</button></>}</div>}
      </aside>
    </div>
  );
}

/**
 * The UI is a convenience gate, not an authorization boundary. The backend must
 * continue to enforce /api/amira-align/me and /api/amira-align/towers rights.
 */
function AmiraAlignMapPermissionGate({ userId }: { userId: number }) {
  const [access, setAccess] = useState<"checking" | "allowed" | "denied">("checking");
  useEffect(() => {
    const controller = new AbortController();
    setAccess("checking");
    fetch("/api/amira-align/me", {
      credentials: "same-origin", cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Not authorized");
      const data = await response.json();
      if (!controller.signal.aborted) setAccess(data?.permissions?.can_view === true ? "allowed" : "denied");
    }).catch(() => { if (!controller.signal.aborted) setAccess("denied"); });
    return () => controller.abort();
  }, [userId]);

  if (access === "checking") return <section className="panel form-section" role="status">جاري التحقق من صلاحية خريطة الأبراج…</section>;
  if (access === "denied") return <section className="panel form-section" role="alert">لا تملك صلاحية مشاهدة AMIRA ALIGN، أو تعذّر التأكد من الصلاحيات.</section>;
  return <Suspense fallback={<section className="panel form-section" role="status">جاري تحميل خريطة الأبراج…</section>}>
    <AmiraAlignMap />
  </Suspense>;
}

// AMIRA WHATSAPP ADMIN V1 — UI is rendered only for admin; server independently enforces session + role.
type AmiraWaStatus = { status: string; number: string | null; groupId: string | null; enabled: boolean; lastError?: string | null };
type AmiraWaGroup = { id: string; name: string };
function AmiraWhatsAppAdmin() {
  const [state, setState] = useState<(AmiraWaStatus & {
    fieldGroupId?: string | null;
    fieldEnabled?: boolean;
  }) | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [groups, setGroups] = useState<AmiraWaGroup[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState("");
  const [selectedFieldGroup, setSelectedFieldGroup] = useState("");
  const request = async (action: string, body?: Record<string, unknown>) => {
    const response = await apiFetch(`/api/amira-whatsapp/${action}`, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store", credentials: "same-origin"
    });
    const data = await response.json() as Record<string, any>;
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "تعذر الاتصال بخدمة واتساب");
    return data;
  };
  const refresh = async () => {
    try {
      const next = await request("status") as AmiraWaStatus & {
        fieldGroupId?: string | null;
        fieldEnabled?: boolean;
      };
      setState(next); setSelectedGroup(next.groupId || "");
      setSelectedFieldGroup(next.fieldGroupId || "");
      if (next.status === "qr") {
        const code = await request("qr");
        setQr(code.available && typeof code.image === "string" ? code.image : null);
      } else setQr(null);
    } catch (error) { setMessage(error instanceof Error ? error.message : "خدمة واتساب غير متاحة"); }
  };
  useEffect(() => {
    let alive = true;
    const read = async () => { if (alive) await refresh(); };
    void read();
    const timer = window.setInterval(() => void read(), 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);
  const action = async (name: string, body: Record<string, unknown>, success: string) => {
    setBusy(true); setMessage("");
    try { await request(name, body); setMessage(success); await refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "تعذر تنفيذ العملية"); }
    finally { setBusy(false); }
  };
  const loadGroups = async () => {
    setBusy(true); setMessage("");
    try { const data = await request("groups"); setGroups(Array.isArray(data.groups) ? data.groups : []); }
    catch(error) { setMessage(error instanceof Error ? error.message : "تعذر تحميل المجموعات"); }
    finally { setBusy(false); }
  };
  return <section className="panel form-section" dir="rtl" style={{maxWidth: 900, marginInline: "auto"}}>
    <div className="section-title"><div><span className="section-kicker">Admin only</span><h2>إدارة واتساب</h2></div><Smartphone size={24}/></div>
    <p>ربط رقم الإرسال واختيار مجموعة الاستقبال. لا يتم إرسال إشعارات الطلبات تلقائياً قبل تفعيل الربط الخلفي واختباره.</p>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:16}}>
      <div className="panel" style={{padding:16}}><strong>حالة الاتصال</strong><p>{state?.status || "جاري الفحص"}</p><strong>رقم الإرسال</strong><p dir="ltr">{state?.number || "غير متصل"}</p></div>
      <div className="panel" style={{padding:16}}><strong>رمز الربط QR</strong><div style={{textAlign:"center",padding:12}}>{qr ? <img src={qr} width={245} height={245} style={{maxWidth:"100%",background:"white",padding:8}} alt="رمز QR لربط واتساب"/> : <p>يظهر تلقائياً عند انتظار ربط رقم جديد</p>}</div></div>
    </div>
    <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:16}}>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void refresh()}>تحديث الحالة</button>
      <button type="button" className="secondary-button" disabled={busy || state?.status !== "connected"} onClick={() => void loadGroups()}>تحميل المجموعات</button>
      <button type="button" className="secondary-button danger-button" disabled={busy || !state || ["starting","reconnecting","qr"].includes(state.status)} onClick={() => { if (window.confirm("فصل رقم واتساب الحالي والبدء بربط رقم جديد؟")) void action("logout", {}, "تم طلب فصل الرقم؛ انتظر ظهور QR جديد"); }}>تبديل / فصل الرقم</button>
    </div>
    <label style={{display:"block",marginTop:16}}><span>مجموعة الاستقبال</span><select value={selectedGroup} onChange={e=>setSelectedGroup(e.target.value)}><option value="">اختر مجموعة</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
    <button type="button" className="primary-button" disabled={busy || state?.status !== "connected" || !selectedGroup || selectedGroup === state?.groupId} onClick={() => void action("group", {groupId:selectedGroup}, "تم حفظ المجموعة؛ الإرسال التلقائي متوقف حتى يتم اختباره")}>حفظ المجموعة</button>
    <p>المجموعة المحددة: {groups.find(g=>g.id===state?.groupId)?.name || (state?.groupId ? "محفوظة" : "لم يتم تحديد مجموعة")}</p>
    <label style={{display:"flex",alignItems:"center",gap:10,marginTop:14}}><input type="checkbox" checked={state?.enabled === true} disabled={busy || state?.status!=="connected" || !state.groupId} onChange={e=>void action("enabled",{enabled:e.target.checked}, e.target.checked ? "تم حفظ خيار التفعيل (لا توجد رسائل تلقائية موصولة بعد)" : "تم إيقاف الإرسال")}/> <span>السماح بالإرسال بعد اكتمال التكامل والاختبار</span></label>

    <div className="panel" style={{padding:18,marginTop:24}}>
      <h3>🛠️ المجموعة الثانية — الصيانة الميدانية</h3>
      <p>إشعارات مدير المركبين وفني التركيب والمراجعة والأرشفة الميدانية.</p>

      <label style={{display:"block",marginTop:14}}>
        <span>اختيار مجموعة الصيانة الميدانية</span>
        <select
          value={selectedFieldGroup}
          onChange={e=>setSelectedFieldGroup(e.target.value)}
        >
          <option value="">اختر مجموعة</option>
          {groups.filter(g=>g.id!==state?.groupId).map(g=>
            <option key={g.id} value={g.id}>{g.name}</option>
          )}
        </select>
      </label>

      <button
        type="button"
        className="primary-button"
        disabled={busy || state?.status!=="connected" ||
          !selectedFieldGroup ||
          selectedFieldGroup===state?.fieldGroupId ||
          selectedFieldGroup===state?.groupId}
        onClick={()=>void action(
          "field-group",
          {groupId:selectedFieldGroup},
          "تم حفظ مجموعة الصيانة الميدانية"
        )}
      >
        حفظ المجموعة الثانية
      </button>

      <p>
        المجموعة المحفوظة:
        {" "}
        {groups.find(g=>g.id===state?.fieldGroupId)?.name ||
          (state?.fieldGroupId ? "محفوظة" : "لم يتم تحديد مجموعة")}
      </p>

      <label style={{display:"flex",alignItems:"center",gap:10,marginTop:14}}>
        <input
          type="checkbox"
          checked={state?.fieldEnabled===true}
          disabled={busy || state?.status!=="connected" ||
            !state?.fieldGroupId ||
            state.fieldGroupId===state.groupId}
          onChange={e=>void action(
            "field-enabled",
            {enabled:e.target.checked},
            e.target.checked
              ? "تم تفعيل إشعارات الصيانة الميدانية"
              : "تم إيقاف إشعارات الصيانة الميدانية"
          )}
        />
        <span>تفعيل إشعارات الصيانة الميدانية</span>
      </label>
      <p>إشعارات الصيانة الميدانية تُرسل فقط إلى المجموعة الثانية. يجب اختيار مجموعة مختلفة عن الأولى.</p>
    </div>
    {state?.lastError && <p role="alert">خطأ الخدمة: {state.lastError}</p>}
    {message && <p role="status" className="inline-message">{message}</p>}
  </section>;
}

export function TechnoFiberApp({ initialView = "dashboard" }: { initialView?: View }) {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [view, setView] = useState<View>(initialView);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [dashboardSnapshot, setDashboardSnapshot] = useState<DashboardSnapshot | null>(null);
  const [dashboardError, setDashboardError] = useState("");
  const dashboardRequestId = useRef(0);
  const [installations, setInstallations] = useState<Installation[]>([]);
  const [technicians, setTechnicians] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [lockedBy, setLockedBy] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [inbox, setInbox] = useState<AppNotification[]>([]);
  const [incomingAlerts, setIncomingAlerts] = useState<AmiraRoleAlert[]>([]);
  const [darkMode, setDarkMode] = useState(false);
  const [toast, setToast] = useState("");
  const [customNavigation, setCustomNavigation] = useState<CustomNavigationItem[]>([]);
  const [currentRole, setCurrentRole] = useState("admin");
  const [currentBranch, setCurrentBranch] = useState("الإدارة العامة");
  const [branches, setBranches] = useState<Array<{ id: number; name: string; logo_url?: string | null; primary_color?: string }>>([]);
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [currentUser, setCurrentUser] = useState<AuthUser>({ id: 0, username: "admin", name: "مدير النظام", role: "admin" });
  const [coreNavigation, setCoreNavigation] = useState<CoreNavigationConfig>(initialCoreNavigationConfig);
  const [showPwaSplash, setShowPwaSplash] = useState(false);
  const knownNotificationIds = useRef<Set<number>>(new Set());
  const selectedBranch = selectedBranchId ? branches.find((branch) => String(branch.id) === selectedBranchId) : undefined;
  const branchLogo = selectedBranch?.logo_url || (!['admin', 'manager'].includes(currentRole) ? currentUser.branch_logo_url : undefined) || undefined;
  const branchColor = selectedBranch?.primary_color || (!['admin', 'manager'].includes(currentRole) ? currentUser.branch_primary_color : undefined) || '#0675ff';

  const api = async <T,>(path: string, options?: RequestInit): Promise<T> => {
    const response = await apiFetch(`/api/${path}`, { credentials: "same-origin", ...options, headers: { "content-type": "application/json", ...(options?.headers || {}) } });
    const text = await response.text();
    let data: T & { error?: string };
    try { data = JSON.parse(text) as T & { error?: string }; }
    catch { throw new Error("خدمة الحفظ غير مفعّلة على رابط التجربة حالياً"); }
    if (!response.ok) throw new Error(data.error || "تعذر الاتصال بالخادم");
    return data;
  };

  // عدادات جميع مراحل طلبات الفرع، منفصلة عن قائمة العمل المقيّدة بدور الموظف.
  const loadDashboard = async (branchId = selectedBranchId) => {
    const sequence = ++dashboardRequestId.current;
    try {
      const data = await api<{ dashboard: DashboardSnapshot }>(`dashboard-summary${branchId ? `?branch_id=${encodeURIComponent(branchId)}` : ""}`);
      if (sequence !== dashboardRequestId.current) return;
      setDashboardSnapshot(data.dashboard);
      setDashboardError("");
    } catch (error) {
      if (sequence !== dashboardRequestId.current) return;
      setDashboardSnapshot(null); // ممنوع إظهار عدادات ناقصة كأنها إجمالي الفرع.
      setDashboardError(error instanceof Error ? error.message : "تعذر تحميل إحصائيات الفرع");
    }
  };
  const loadTickets = async () => {
    const data = await api<{ tickets: Ticket[] }>(`tickets${selectedBranchId ? `?branch_id=${encodeURIComponent(selectedBranchId)}` : ""}`);
    setTickets(data.tickets);
  };
  const loadInstallations = async () => {
    const data = await api<{ installations: Installation[] }>(`daily-installations${selectedBranchId ? `?branch_id=${encodeURIComponent(selectedBranchId)}` : ""}`);
    setInstallations(data.installations);
  };
  const loadBranches = async () => { const data = await api<{ branches: Array<{ id: number; name: string; logo_url?: string | null; primary_color?: string }> }>("branches"); setBranches(data.branches); };
  const openTicket = async (ticket: Ticket) => { try { await api(`tickets/${ticket.id}/lock`, { method: "POST" }); setLockedBy(null); } catch (error) { setLockedBy(error instanceof Error ? error.message.replace("الطلب قيد التعديل من ", "") : "مستخدم آخر"); } setSelected(ticket); };
  const closeTicket = () => { if (selected && !lockedBy) api(`tickets/${selected.id}/lock`, { method: "DELETE" }).catch(() => undefined); setSelected(null); setLockedBy(null); };
  const loadTechnicians = async () => {
    const data = await api<{ technicians: Array<{ name: string }> }>("field-technicians");
    setTechnicians(data.technicians.map((technician) => technician.name));
  };
  const loadInbox = async (announceNew = false) => {
    const data = await api<{ notifications: AppNotification[] }>("notifications");
    const newUnread = announceNew ? data.notifications.filter((item) => !knownNotificationIds.current.has(item.id)) : [];
    knownNotificationIds.current = new Set(data.notifications.map((item) => item.id));
    setInbox(data.notifications);
    // The server's /api/notifications result is already scoped to this account/role/branch.
    // Do not filter out any role on the client. Only newly arrived IDs should ring.
    if (newUnread.length) {
      setIncomingAlerts(previous => {
        const queued = new Set(previous.map(item => item.id));
        return [...previous, ...newUnread.filter(item => !queued.has(item.id)).slice(0, 25).map(item => ({
          id: item.id, title: item.title, body: item.body, ticket_id: item.ticket_id
        }))];
      });
      if (notifications) {
        const chosen = window.localStorage.getItem(`tf_notification_tone_${currentUser.id}`) || "urgent";
        const tone: NotificationTone = (["classic", "soft", "digital", "urgent"].includes(chosen) ? chosen : "urgent") as NotificationTone;
        playNotificationTone(tone); // Requires a previous user interaction on some browsers.
      }
    }
  };
  const loadCustomNavigation = async () => { const data = await api<{ items: CustomNavigationItem[] }>("navigation-items"); setCustomNavigation(data.items); };
  const loadCoreNavigation = async () => { const data = await api<{ settings: Record<string, string> }>("settings"); setCoreNavigation((current) => Object.fromEntries(navItems.map((item) => { let allowedRoles = current[item.id].allowedRoles; try { allowedRoles = JSON.parse(data.settings[`nav_roles_${item.id}`] || "[]") as string[]; } catch { /* keep current roles */ } return [item.id, { label: data.settings[`nav_label_${item.id}`] || current[item.id].label, visible: data.settings[`nav_visible_${item.id}`] === undefined ? current[item.id].visible : data.settings[`nav_visible_${item.id}`] === "true", allowedRoles }]; })) as CoreNavigationConfig); };

  useEffect(() => {
    api<{ user: AuthUser }>("auth/me")
      .then(async (data) => { knownNotificationIds.current.clear(); setIncomingAlerts([]); setCurrentUser(data.user); setCurrentRole(data.user.role); setSelectedBranchId(""); setCurrentBranch(["admin","manager"].includes(data.user.role) ? "الإدارة العامة — جميع الفروع" : data.user.branch_name || "الفرع الرئيسي"); setLoggedIn(true); await Promise.all([loadTickets(), loadDashboard(), loadInstallations(), loadTechnicians(), loadInbox(), loadCustomNavigation(), loadCoreNavigation(), loadBranches()]); })
      .catch(() => setLoggedIn(false));
  }, []);

  useEffect(() => {
    if (!currentUser.id) return;
    const enabled = window.localStorage.getItem(`tf_notifications_enabled_${currentUser.id}`) === "true";
    setNotifications(enabled && (!("Notification" in window) || Notification.permission === "granted"));
  }, [currentUser.id]);

  useEffect(() => {
    const installed = window.matchMedia?.("(display-mode: standalone)").matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!installed) return;
    setShowPwaSplash(true);
    const timer = window.setTimeout(() => setShowPwaSplash(false), 1250);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--red', branchColor);
    return () => document.documentElement.style.removeProperty('--red');
  }, [branchColor]);

  // Independent 10s inbox polling continues even with an open ticket editor.
  useEffect(() => {
    if (!loggedIn || !currentUser.id) return;
    const poll = () => { void loadInbox(true).catch(() => undefined); };
    const timer = window.setInterval(poll, 10000);
    window.addEventListener("focus", poll);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", poll); };
  }, [loggedIn, currentUser.id, notifications]);


  // AMIRA LIVE V37: background-only refresh on authorized, anonymous server change hints.
  // Never replace an open ticket editor, reset form drafts, navigate, or reload the page.
  useEffect(() => {
    if (!loggedIn || !currentUser.id || demoMode) return;
    let active = true;
    let connected = false;
    let pending = false;
    let inFlight = false;
    let version: string | null = null;
    let debounce: number | undefined;

    const reload = async () => {
      if (!active || document.visibilityState === 'hidden') { pending = true; return; }
      if (inFlight) { pending = true; return; }
      inFlight = true;
      do {
        pending = false;
        await Promise.allSettled([
          loadTickets(), loadDashboard(selectedBranchId), loadInstallations(), loadInbox(true),
        ]);
      } while (active && pending && document.visibilityState !== 'hidden');
      inFlight = false;
    };
    const changed = () => {
      if (!active) return;
      if (debounce !== undefined) window.clearTimeout(debounce);
      debounce = window.setTimeout(() => { debounce = undefined; void reload(); }, 170);
    };
    const source = new EventSource(`${apiBaseUrl}/api/live/stream`, { withCredentials: true });
    source.addEventListener('amira-ready', () => { connected = true; changed(); });
    source.addEventListener('amira-change', changed);
    source.onerror = () => { connected = false; changed(); };
    // SSE may be blocked by proxies/mobile sleep. Poll ONLY a branch-scoped opaque
    // version while disconnected, not full tickets every few seconds.
    const fallback = window.setInterval(() => {
      if (!active || connected || document.visibilityState === 'hidden') return;
      void apiFetch('/api/live/version', { cache: 'no-store' }).then(async (response) => {
        if (!active || !response.ok) return;
        const data = await response.json() as { revision?: string };
        if (!active || typeof data.revision !== 'string') return;
        if (version !== null && data.revision !== version) changed();
        version = data.revision;
      }).catch(() => undefined);
    }, 3500);
    const foreground = () => { if (document.visibilityState !== 'hidden') changed(); };
    document.addEventListener('visibilitychange', foreground);
    window.addEventListener('focus', foreground);
    return () => {
      active = false;
      source.close();
      window.clearInterval(fallback);
      if (debounce !== undefined) window.clearTimeout(debounce);
      document.removeEventListener('visibilitychange', foreground);
      window.removeEventListener('focus', foreground);
    };
  }, [loggedIn, currentUser.id, selectedBranchId, notifications, demoMode]);

  // Fault alerts live in amira_fault_alerts, not public.notifications.
  // Poll the EXISTING authorized endpoint. Never write back to alert or ticket tables.
  useEffect(() => {
    if (!loggedIn || !currentUser.id) return;
    let cancelled = false;
    let working = false;
    const storageKey = `amira_fault_v32_seen_${currentUser.id}`;
    let seen: string[] = [];
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || "[]") as unknown;
      if (Array.isArray(saved)) seen = saved.filter((v): v is string => typeof v === "string").slice(-250);
    } catch { /* ignore bad local cache */ }
    const seenSet = new Set(seen);
    async function pollFaults() {
      if (working || cancelled) return;
      working = true;
      try {
        const response = await apiFetch("/api/amira-faults", { cache: "no-store" });
        if (!response.ok) return; // Authorization remains server-side, including branch grants.
        const payload = await response.json() as { alerts?: AmiraFaultAlert[] };
        if (cancelled || !Array.isArray(payload.alerts)) return;
        const recent = payload.alerts.filter((a) => {
          if (!a.active || !/^\d+$/.test(String(a.id))) return false;
          const elapsed = Date.now() - Date.parse(a.last_notified_at || "");
          return Number.isFinite(elapsed) && elapsed >= -60000 && elapsed <= 60 * 60000;
        });
        const fresh = recent.filter((a) => !seenSet.has(`${a.id}:${a.notice_count}`));
        if (!fresh.length) return;
        for (const item of fresh) seenSet.add(`${item.id}:${item.notice_count}`);
        try { window.localStorage.setItem(storageKey, JSON.stringify(Array.from(seenSet).slice(-250))); }
        catch { /* storage may be disabled */ }
        if (cancelled) return;
        setIncomingAlerts((previous) => {
          const queued = new Set(previous.map((item) => item.id));
          return [...previous, ...fresh.filter((item) => !queued.has(-Number(item.id))).slice(0, 10).map((item) => ({
            id: -Number(item.id),
            title: "تنبيه عطل جماعي — " + item.tower,
            body: `${item.category_label} • ${item.complaints} شكاوى`
          }))].slice(0, 30);
        });
        if (notifications) {
          const selected = window.localStorage.getItem(`tf_notification_tone_${currentUser.id}`);
          playNotificationTone((selected && ["classic", "soft", "digital", "urgent"].includes(selected) ? selected : "urgent") as NotificationTone);
        }
      } catch { /* do not interrupt the application when fault API is unavailable */ }
      finally { working = false; }
    }
    void pollFaults();
    const timer = window.setInterval(() => { void pollFaults(); }, 20000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [loggedIn, currentUser.id, notifications]);

  useEffect(() => {
    if (!loggedIn) return;
    // لا نحدّث بطاقة الطلب المفتوحة أثناء تعديلها حتى لا تضيع بيانات المستخدم.
    const refresh = () => { if (selected) return; void Promise.all([loadTickets(), loadDashboard(), loadInstallations(), loadTechnicians(), loadBranches(), loadCustomNavigation(), loadCoreNavigation()]).catch(() => undefined); };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [loggedIn, selectedBranchId, notifications, currentUser.id, selected]);

  useEffect(() => { if (loggedIn && ["admin", "manager"].includes(currentRole)) { loadTickets().catch(() => undefined); loadInstallations().catch(() => undefined); void loadDashboard(); } }, [selectedBranchId]);

  const navigate = (next: View) => { if (next === "whatsapp-admin" && currentRole !== "admin") return; setView(next); setSearch(""); if (next === "installations") loadTechnicians().catch(() => undefined); window.scrollTo({ top: 0, behavior: "smooth" }); };
  // Push notification deep-link: route to the authorized view, never expose the ticket via a new API.
  useEffect(() => {
    if (!loggedIn || !currentUser.id) return;
    const url = new URL(window.location.href);
    const ref = url.searchParams.get("ticket");
    if (!ref || !/^(TF|IN)-\d{1,12}$/.test(ref)) return;
    if (ref.startsWith("IN-")) setView("installations");
    else { setView("tickets"); setSearch(ref); }
    url.searchParams.delete("ticket");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [loggedIn, currentUser.id]);

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); };
  const createTicket = async (ticket: Ticket) => {
    try {
      const data = await api<{ ticket: Ticket }>("tickets", { method: "POST", body: JSON.stringify(ticket) });
      setTickets((current) => [data.ticket, ...current]);
      navigate("tickets");
      notify(`تم إنشاء الطلب ${data.ticket.id} وتحويله للفحص البرمجي`);
    } catch (error) {
      if (demoMode) {
        const localTicket = { ...ticket, id: `TF-${String(148 + tickets.length).padStart(4, "0")}`, updated: "الآن", created: "الآن" };
        setTickets((current) => [localTicket, ...current]);
        navigate("tickets");
        notify(`تم إنشاء الطلب ${localTicket.id} في وضع التجربة`);
        return;
      }
      notify(error instanceof Error ? error.message : "فشل إنشاء الطلب");
    }
  };
  const createInstallation = async (installation: Omit<Installation, "id" | "created" | "updated">) => {
    try {
      const data = await api<{ installation: Installation }>("daily-installations", { method: "POST", body: JSON.stringify(installation) });
      setInstallations((current) => [data.installation, ...current]);
      notify(`تمت إضافة التركيب ${data.installation.id} إلى الجدول اليومي`);
    } catch (error) {
      if (demoMode) {
        const localInstallation: Installation = { ...installation, id: `IN-${String(installations.length + 1).padStart(4, "0")}`, created: "الآن", updated: "الآن" };
        setInstallations((current) => [localInstallation, ...current]);
        notify(`تمت إضافة التركيب ${localInstallation.id} في وضع التجربة`);
        return;
      }
      notify(error instanceof Error ? error.message : "فشل حفظ التركيب");
    }
  };
  const updateTicket = async (ticket: Ticket, updates: Partial<Pick<Ticket, "technician" | "name" | "phone" | "nationalId" | "package" | "subject" | "notes" | "location">>) => {
    try {
      const data = await api<{ ticket: Ticket }>(`tickets/${ticket.id}`, { method: "PATCH", body: JSON.stringify(updates) });
      setTickets((current) => current.map((item) => item.id === ticket.id ? data.ticket : item));
      setSelected(data.ticket);
      notify(updates.technician ? "تم تغيير فني التركيب بنجاح" : "تم حفظ تعديل الطلب");
    } catch (error) { notify(error instanceof Error ? error.message : "فشل حفظ التعديل"); }
  };
  const deleteTicket = async (ticket: Ticket) => {
    if (!window.confirm(`هل تريد إرسال طلب حذف الطلب ${ticket.id} إلى مدير النظام؟`)) return;
    try {
      await api<{ ok: boolean }>("deletion-requests", { method: "POST", body: JSON.stringify({ itemType: "ticket", itemId: ticket.id }) });
      notify("تم إرسال طلب الحذف إلى مدير النظام");
    } catch (error) { notify(error instanceof Error ? error.message : "فشل إرسال طلب الحذف"); }
  };
  const reopenArchivedTicket = async (ticket: Ticket, reason: string): Promise<boolean> => {
    if (ticket.stage !== "archived") { notify("الطلب لم يعد مؤرشفاً"); return false; }
    try {
      const data = await api<{ ticket: Ticket }>(`tickets/${ticket.id}/reopen`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) });
      setTickets((current) => current.map((item) => item.id === ticket.id ? data.ticket : item));
      setSelected(null);
      await loadTickets();
      await loadDashboard();
      notify(`تمت إعادة فتح ${ticket.id} وتحويله للفني البرمجي`);
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "تعذر إعادة فتح الطلب");
      return false;
    }
  };
  const remindTicketOwner = async (ticket: Ticket) => {
    try {
      const result = await api<{ ok: boolean; destination: string }>(`tickets/${ticket.id}/remind`, { method: "POST" });
      notify(`تم إرسال تذكير إلى ${result.destination}`);
    } catch (error) { notify(error instanceof Error ? error.message : "تعذر إرسال التذكير"); }
  };
  const assignInstallation = async (installation: Installation, technician: string) => {
    try {
      const data = await api<{ installation: Installation }>(`daily-installations/${installation.id}`, { method: "PATCH", body: JSON.stringify({ technician, stage: "field" }) });
      setInstallations((current) => current.map((item) => item.id === installation.id ? data.installation : item));
      notify("تم تعيين فني التركيب");
    } catch (error) { notify(error instanceof Error ? error.message : "فشل تعيين الفني"); }
  };
  const deleteInstallation = async (installation: Installation) => {
    if (!window.confirm(`هل تريد إرسال طلب حذف التركيب ${installation.id} إلى مدير النظام؟`)) return;
    try { await api<{ ok: boolean }>("deletion-requests", { method: "POST", body: JSON.stringify({ itemType: "installation", itemId: installation.id }) }); notify("تم إرسال طلب الحذف إلى مدير النظام"); }
    catch (error) { notify(error instanceof Error ? error.message : "فشل إرسال طلب الحذف"); }
  };
  const advanceTicket = async (ticket: Ticket, assignedTechnician?: string, updates?: Partial<Pick<Ticket, "phone" | "result" | "diagnosis" | "notes" | "status" | "location" | "dishPhoto" | "speedPhoto" | "selfHandled">> & { transferNote?: string }, nextStage?: Stage) => {
    const next: Record<Stage, Stage> = { programming: "customer", customer: "installation_manager", installation_manager: "field", field: "review", review: "archived", archived: "archived" };
    const stage = nextStage || next[ticket.stage];
    const updated = { ...ticket, ...updates, technician: assignedTechnician || ticket.technician, stage, status: stage === "archived" ? "مغلق" : updates?.status || ticket.status, updated: "الآن" };
    try {
      const data = await api<{ ticket: Ticket }>(`tickets/${ticket.id}`, { method: "PATCH", body: JSON.stringify({ stage: updated.stage, status: updated.status, ...(assignedTechnician !== undefined ? { technician: updated.technician } : {}), ...(updates?.phone !== undefined ? { phone: updated.phone } : {}), ...(updates?.result !== undefined ? { result: updated.result } : {}), ...(updates?.diagnosis !== undefined ? { diagnosis: updated.diagnosis } : {}), ...(updates?.notes !== undefined ? { notes: updated.notes } : {}), ...(updates?.location !== undefined ? { location: updated.location } : {}), ...(updates?.transferNote !== undefined ? { transferNote: updates.transferNote } : {}), ...(updates?.dishPhoto !== undefined ? { dishPhoto: updated.dishPhoto } : {}), ...(updates?.speedPhoto !== undefined ? { speedPhoto: updated.speedPhoto } : {}), ...(updates?.selfHandled !== undefined ? { selfHandled: updated.selfHandled } : {}) }) });
      setTickets((current) => current.map((t) => t.id === ticket.id ? data.ticket : t));
      setSelected(null);
      await loadTickets();
      notify(data.ticket.stage === "archived" ? "تم إغلاق الطلب وأرشفته بنجاح" : `تم تحويل الطلب إلى ${stageLabel(data.ticket.stage)}`);
    } catch (error) {
      if (demoMode) {
        setTickets((current) => current.map((t) => t.id === ticket.id ? updated : t));
        setSelected(updated.stage === "archived" ? null : updated);
        notify("تم تعديل الطلب في وضع التجربة");
        return;
      }
      notify(error instanceof Error ? error.message : "فشل تعديل الطلب");
    }
  };

  const pendingCount = tickets.filter((ticket) => {
    if (["admin", "manager", "custom"].includes(currentRole)) return ticket.stage !== "archived";
    if (currentRole === "programming_technician") return ticket.stage === "programming";
    if (currentRole === "installation_manager") return ["installation_manager", "review"].includes(ticket.stage);
    if (currentRole === "field_technician") return ticket.stage === "field";
    if (currentRole === "customer_service_maintenance" || currentRole === "customer_service_installations") return ["customer", "review"].includes(ticket.stage);
    return ["programming", "customer", "installation_manager", "field", "review"].includes(ticket.stage);
  }).length;

  if (loggedIn === null) return <div className="boot-screen"><RefreshCw className="spin" /><span>جاري الاتصال بالنظام...</span></div>;
  if (!loggedIn) return <LoginScreen onLogin={async (username, password, remember) => {
    try {
      const login = await api<{ user: AuthUser }>("auth/login", { method: "POST", body: JSON.stringify({ username, password, remember }) });
      knownNotificationIds.current.clear(); setIncomingAlerts([]);
      setCurrentUser(login.user);
      setCurrentRole(login.user.role);
      setSelectedBranchId(""); setCurrentBranch(["admin","manager"].includes(login.user.role) ? "الإدارة العامة — جميع الفروع" : login.user.branch_name || "الفرع الرئيسي");
      setLoggedIn(true); await Promise.all([loadTickets(), loadDashboard(), loadInstallations(), loadTechnicians(), loadInbox(), loadCustomNavigation(), loadCoreNavigation(), loadBranches()]); return null;
    } catch (error) {
      return error instanceof Error ? error.message : "فشل تسجيل الدخول";
    }
  }} />;

  return (
    <div className={`app-shell ${darkMode ? "dark-mode" : ""}`} dir="rtl">
      {showPwaSplash && <div className="pwa-splash" aria-label="جاري فتح AMIRA-SYS"><img src="/techno-fiber-app-icon-512.png" alt="AMIRA-SYS" /><strong>AMIRA-SYS</strong><span>نظام إدارة الصيانة</span></div>}
      <Sidebar view={view} onNavigate={navigate} open={sidebarOpen} onClose={() => setSidebarOpen(false)} customItems={customNavigation} userRole={currentRole} coreConfig={coreNavigation} user={currentUser} pendingCount={pendingCount} branchLogo={branchLogo} onLogout={() => { void (async () => { try { await detachAmiraPushOnLogout(); } finally { await api("auth/logout", { method: "POST" }).finally(() => { window.localStorage.removeItem(`tf_notifications_enabled_${currentUser.id}`); setNotifications(false); knownNotificationIds.current.clear(); setIncomingAlerts([]); setLoggedIn(false); }); } })(); }} />
      <main className="app-main">
        <PageHeader view={view} onMenu={() => setSidebarOpen(true)} notifications={notifications} onNotifications={() => { void (async () => {
          // Page sounds and Web Push both require explicit opt-in on each device.
          let message = "";
          try { message = await activateAmiraPush(); }
          catch (error) { message = error instanceof Error ? error.message : "تعذر تفعيل الإشعارات"; }
          if ("Notification" in window && Notification.permission === "granted") {
            window.localStorage.setItem(`tf_notifications_enabled_${currentUser.id}`, "true");
            setNotifications(true);
            playNotificationTone((window.localStorage.getItem(`tf_notification_tone_${currentUser.id}`) || "urgent") as NotificationTone);
          }
          // On a second click, send the existing backend's own test Push to registered devices.
          if (notifications && "Notification" in window && Notification.permission === "granted") {
            try {
              const result = await api<{ sent: number; failed: number }>("amira-push/test", { method: "POST" });
              notify(`تم إرسال اختبار Push إلى ${result.sent} جهاز، وفشل ${result.failed}`);
              return;
            } catch (error) {
              notify(error instanceof Error ? error.message : "تعذر إرسال Push التجريبي");
              return;
            }
          }
          notify(message || "تم تحديث إعدادات إشعارات هذا الجهاز");
        })(); }} darkMode={darkMode} onToggleDarkMode={() => setDarkMode((value) => !value)} inbox={inbox} onReadAll={() => { api("notifications/read-all", { method: "PATCH" }).catch(() => undefined); setInbox((items) => items.map((item) => ({ ...item, is_read: 1 }))); }} branchName={currentBranch} branches={branches} selectedBranchId={selectedBranchId} onBranchChange={(value) => { setSelectedBranchId(value); setCurrentBranch(value ? branches.find((branch) => String(branch.id) === value)?.name || "الفرع المحدد" : "الإدارة العامة — جميع الفروع"); }} canSwitchBranches={["admin", "manager"].includes(currentRole)} branchLogo={branchLogo} />
        <div className="page-content">
          {view === "dashboard" && (dashboardSnapshot
            ? <Dashboard snapshot={dashboardSnapshot} tickets={tickets} navigate={navigate} openTicket={openTicket} />
            : <section className="panel form-section" role="status">{dashboardError || "جاري تحميل إحصائيات الفرع…"}</section>)}
          {view === "align-map" && <AmiraAlignMapPermissionGate userId={currentUser.id} />}
          {view === "faults" && <AmiraFaultCenter />}
          {["tickets", "pending", "completed", "archive"].includes(view) && <TicketTable tickets={tickets} variant={view} onOpen={openTicket} onRemind={remindTicketOwner} search={search} setSearch={setSearch} isAdmin={["admin","manager"].includes(currentRole)} canRemind={["customer_service_maintenance", "customer_service_installations", "admin"].includes(currentRole)} />}
          {view === "installations" && <DailyInstallations installations={installations} technicians={technicians} onCreate={createInstallation} onAssign={assignInstallation} onDelete={deleteInstallation} canAssignTechnician={["admin", "manager", "installation_manager"].includes(currentRole)} isAdmin={currentRole === "admin"} currentUserId={currentUser.id} />}
          {view === "new-ticket" && <NewTicket onCreate={createTicket} />}
          {view === "profile" && <Profile user={currentUser} />}
          {view === "accounts" && <Accounts />}
          {view === "audit" && <AuditLog />}
          {view === "deletion-requests" && currentRole === "admin" && <DeletionRequestsSettings />}
          {view === "whatsapp-admin" && currentRole === "admin" && <AmiraWhatsAppAdmin />}
          {view === "settings" && currentRole === "admin" && <><AdminSettings /><DeletionRequestsSettings /><SubjectsSettings /><StatusSettings /><OptionListSettings listKey="inspection_results" title="نتائج الفحص" placeholder="مثال: تم الإصلاح" defaults={["قيد الفحص","موعد صيانة","تم الإصلاح","لم يتم الإصلاح"]} /><OptionListSettings listKey="technical_diagnoses" title="تشخيص القسم التقني" placeholder="مثال: خلل بالراوتر" defaults={["ضبط إشارة الصحن","خلل بالراوتر","تغيير الكبل"]} /><OptionListSettings listKey="postponement_reasons" title="أسباب التأجيل" placeholder="مثال: الزبون غير موجود" defaults={["تم التأجيل من قبل الزبون","تعذر الوصول"]} /><BranchSettings /><CustomFieldsSettings /><NavigationSettings items={customNavigation} onChange={setCustomNavigation} /><CoreNavigationSettings config={coreNavigation} onChange={setCoreNavigation} /></>}
        </div>
      </main>
      <AmiraVoipAlerts queue={incomingAlerts}
         onDismiss={() => setIncomingAlerts(items => items.slice(1))}
         onOpen={(item) => {
           setIncomingAlerts(items => items.slice(1));
           if (item.id < 0) navigate("faults");
           else if (item.ticket_id?.startsWith("IN-")) navigate("installations");
           else { navigate("tickets"); if (item.ticket_id) setSearch(item.ticket_id); }
         }} />
      <TicketDrawer ticket={selected} technicians={technicians} onClose={closeTicket} onAdvance={advanceTicket} onUpdate={updateTicket} onDelete={deleteTicket} onReopen={reopenArchivedTicket} canReopenArchive={Boolean(coreNavigation.archive?.visible && (!coreNavigation.archive.allowedRoles.length || coreNavigation.archive.allowedRoles.includes(currentRole)))} lockedBy={lockedBy} currentRole={currentRole} currentUserName={currentUser.name} currentUserId={currentUser.id} />
      <div className={`toast ${toast ? "visible" : ""}`}><CheckCircle2 size={19} />{toast}</div>
    </div>
  );
}
