"use client";
import { BellRing, X } from "lucide-react";
import "./AmiraVoipAlerts.css";

export type AmiraRoleAlert = {
  id: number;
  title: string;
  body: string;
  ticket_id?: string;
};

/** Call-style in-app alert. This is not a telephony call or native PushKit alert. */
export function AmiraVoipAlerts({ queue, onDismiss, onOpen }: {
  queue: AmiraRoleAlert[];
  onDismiss: () => void;
  onOpen: (item: AmiraRoleAlert) => void;
}) {
  const first = queue[0];
  if (!first) return null;
  return (
    <div className="amira-role-alert-overlay" role="presentation">
      <section className="amira-role-alert" role="alertdialog" aria-modal="false"
        aria-labelledby="amira-role-alert-title" aria-describedby="amira-role-alert-body" dir="rtl">
        <div className="amira-role-alert-top">
          <span className="amira-role-alert-ring"><BellRing size={29}/></span>
          <span className="amira-role-alert-eyebrow">AMIRA-SYS • تنبيه جديد</span>
          <button type="button" className="amira-role-alert-close" onClick={onDismiss} aria-label="إغلاق التنبيه"><X size={20}/></button>
        </div>
        <h2 id="amira-role-alert-title">{first.title}</h2>
        <p id="amira-role-alert-body">{first.body}</p>
        {first.ticket_id && <div className="amira-role-alert-ticket">الطلب: {first.ticket_id}</div>}
        {queue.length > 1 && <div className="amira-role-alert-remaining">بقي {queue.length - 1} إشعار آخر</div>}
        <div className="amira-role-alert-actions">
          <button type="button" className="amira-role-alert-open" onClick={() => onOpen(first)}>فتح الإشعار</button>
          <button type="button" className="amira-role-alert-dismiss" onClick={onDismiss}>لاحقاً</button>
        </div>
      </section>
    </div>
  );
}
