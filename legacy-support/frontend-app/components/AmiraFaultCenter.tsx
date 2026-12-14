"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, BellRing, RefreshCw, RadioTower, CheckCircle2 } from "lucide-react";
import "./AmiraFaultCenter.css";

export type AmiraFaultAlert = {
  id: number | string;
  tower: string;
  category: string;
  category_label: string;
  complaints: number;
  active: boolean;
  branch_id: number | null;
  first_seen_at: string;
  last_seen_at: string;
  last_notified_at: string;
  archived_at: string | null;
  notice_count: number;
};
type FaultResult = {
  alerts: AmiraFaultAlert[];
  threshold: number;
  window_minutes: number;
  cooldown_minutes: number;
  push_status?: string;
};
function timeLabel(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString("ar", { dateStyle: "short", timeStyle: "short" }) : "—";
}
export function AmiraFaultCenter() {
  const [data, setData] = useState<FaultResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/amira-faults", { credentials: "same-origin", cache: "no-store" });
      if (r.status === 403 || r.status === 401) throw new Error("لا تملك صلاحية مشاهدة تحليل الأعطال.");
      if (!r.ok) throw new Error(`تعذر قراءة التنبيهات (HTTP ${r.status})`);
      const json = await r.json() as FaultResult;
      if (!Array.isArray(json.alerts)) throw new Error("استجابة غير صالحة من السيرفر");
      setData(json);
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر الاتصال بالخادم"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(timer);
  }, [load]);
  const active = data?.alerts.filter(a => a.active) || [];
  const archived = data?.alerts.filter(a => !a.active) || [];
  const items = showArchived ? archived : active;
  return <section className="amira-fault-center" dir="rtl">
    <div className="amira-fault-head">
      <div><h2><RadioTower size={22} /> تحليل الأعطال الجماعية</h2>
        <p>فحص آلي للشكاوى المتطابقة حسب الفرع والبرج وموضوع الطلب. لا يغيّر طلبات الصيانة.</p></div>
      <button type="button" onClick={() => void load()}><RefreshCw size={17}/> تحديث</button>
    </div>
    {error && <p className="amira-fault-error" role="alert">{error}</p>}
    {loading && !data ? <p>جاري قراءة الأعطال...</p> : data && <>
      <div className="amira-fault-stats">
        <div><small>نشطة</small><strong>{active.length}</strong></div>
        <div><small>مؤرشفة</small><strong>{archived.length}</strong></div>
        <div><small>شرط الكشف</small><strong>{data.threshold} شكاوى / {data.window_minutes} دقيقة</strong></div>
        <div><small>إعادة التنبيه</small><strong>{data.cooldown_minutes} دقيقة</strong></div>
      </div>
      <div className="amira-fault-status">إعداد Push للخادم: {data.push_status === 'configured' ? 'مهيأ (لا يعني ضمان التسليم)' : data.push_status === 'not_configured' ? 'غير مهيأ' : 'غير مؤكد من إصدار الـAPI الحالي'}</div>
      <div className="amira-fault-tabs">
        <button type="button" className={!showArchived ? "chosen" : ""} onClick={() => setShowArchived(false)}>الأعطال النشطة ({active.length})</button>
        <button type="button" className={showArchived ? "chosen" : ""} onClick={() => setShowArchived(true)}>السجل المؤرشف ({archived.length})</button>
      </div>
      {items.length === 0 ? <p className="amira-fault-empty"><CheckCircle2 size={20}/> {showArchived ? "لا توجد تنبيهات مؤرشفة" : "لا توجد أعطال جماعية نشطة حالياً"}</p> :
        <div className="amira-fault-list">{items.map((item) => <article key={String(item.id)} className="amira-fault-item">
          <div className="amira-fault-item-title"><AlertTriangle size={18} /><strong>{item.tower}</strong><span>{item.active ? 'نشط' : 'مؤرشف'}</span></div>
          <p>{item.category_label}</p>
          <div className="amira-fault-item-meta"><span>الشكاوى: {item.complaints}</span><span>بداية: {timeLabel(item.first_seen_at)}</span><span>آخر ظهور: {timeLabel(item.last_seen_at)}</span><span><BellRing size={14}/> مرات التنبيه: {item.notice_count}</span></div>
        </article>)}</div>}
    </>}
  </section>;
}
