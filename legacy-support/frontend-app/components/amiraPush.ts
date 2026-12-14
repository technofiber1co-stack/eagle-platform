/** Opt-in Web Push registration, scoped to currently signed-in account. */
const PREFIX = "/api/amira-push";
function decodeVapid(key: string): Uint8Array<ArrayBuffer> {
  const data = atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "="));
  return Uint8Array.from(data, ch => ch.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
}

async function pushJSON(url: string, data: unknown) {
  const res = await fetch(url, { method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `Push API HTTP ${res.status}`);
  return json;
}

export async function activateAmiraPush(): Promise<string> {
  if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "التنبيهات داخل الموقع تعمل، لكن هذا الجهاز أو المتصفح لا يدعم Web Push.";
  }
  // Browser permission must be requested in response to a user-initiated click.
  const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") throw new Error("اسمح بالإشعارات من إعدادات المتصفح حتى تصلك بالخلفية.");
  let status: { enabled?: boolean; allowed?: boolean; publicKey?: string };
  try {
    const res = await fetch(PREFIX + "/status", { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    status = await res.json();
  } catch { return "تم تفعيل إشعارات الصفحة؛ خدمة Push الخلفية غير متاحة على السيرفر حالياً."; }
  if (!status.enabled) return "تم تفعيل إشعارات الصفحة؛ خدمة Push الخلفية معطلة على السيرفر.";
  if (!status.allowed) return "تم تفعيل إشعارات الصفحة؛ حسابك غير مسموح له باشتراك Push الخلفي حالياً.";
  if (!status.publicKey) return "تم تفعيل إشعارات الصفحة؛ مفتاح VAPID العام غير متوفر.";
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const activeReg = await navigator.serviceWorker.ready;
  let subscription = await activeReg.pushManager.getSubscription() ||
    await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeVapid(status.publicKey) });
  // Preserve ownership: the server never silently transfers an endpoint between users.
  // A shared browser may still have the *previous* user's stale subscription.
  try {
    await pushJSON(PREFIX + "/subscribe", subscription.toJSON());
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('حساب آخر')) throw error;
    await subscription.unsubscribe(); // Invalidates the old device endpoint before registering this account.
    subscription = await activeReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeVapid(status.publicKey) });
    await pushJSON(PREFIX + "/subscribe", subscription.toJSON());
  }
  return "تم تفعيل Web Push على هذا الجهاز. ستصلك إشعارات حسابك المسموحة عند إغلاق الصفحة.";
}

export async function detachAmiraPushOnLogout(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const subscription = await reg?.pushManager.getSubscription();
    if (!subscription) return;
    try { await pushJSON(PREFIX + "/unsubscribe", { endpoint: subscription.endpoint }); } catch { /* local unsubscribe still protects this device */ }
    await subscription.unsubscribe();
  } catch { /* do not prevent logout */ }
}
