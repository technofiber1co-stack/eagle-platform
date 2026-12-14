// @ts-nocheck
// V26 JS behavior ported to React TSX. TypeScript type-hardening can follow without changing field behavior.
/**
 * AMIRA ALIGN v26 — React component for the existing React application.
 * No iframe, no global DOM mutations, no added navigation/sidebar, no backend changes.
 * Original V26: dark OSM streets, towers API, phone GPS/orientation,
 * heading and turn guidance, elevation/curvature warning (SRTM30m).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './AmiraAlignMap.css';

const RAD = Math.PI / 180;
const MAXLAT = 85.05112878;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const norm = (n) => ((n % 360) + 360) % 360;
const radians = (n) => n * RAD;
const positionOf = (lat, lon, zoom) => {
  const latitude = clamp(lat, -MAXLAT, MAXLAT);
  const n = 256 * 2 ** zoom;
  return { x: (lon + 180) / 360 * n,
    y: (1 - Math.log(Math.tan(Math.PI / 4 + radians(latitude) / 2)) / Math.PI) / 2 * n };
};
const fromPosition = (x, y, zoom) => {
  const n = 256 * 2 ** zoom;
  return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / RAD,
    lon: ((x / n * 360 + 180) % 360 + 360) % 360 - 180 };
};
const distBearing = (a, b) => {
  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);
  const la = radians(a.lat); const lb = radians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin(dLon / 2) ** 2;
  const distance = 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  const y = Math.sin(dLon) * Math.cos(lb);
  const x = Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dLon);
  return { distance, bearing: norm(Math.atan2(y, x) / RAD) };
};
const distText = (n) => n < 1000 ? `${Math.round(n)} م` : `${(n / 1000).toFixed(2)} كم`;
const validatedTower = (t) => {
  const lat = Number(t.latitude ?? t.lat), lon = Number(t.longitude ?? t.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180 || t.archived_at) return null;
  return { ...t, lat, lon, name: String(t.name || 'برج') };
};
const samplesAlong = (a, b, n) => {
  const toXYZ = (p) => { const la = radians(p.lat), lo = radians(p.lon); return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]; };
  const A = toXYZ(a), B = toXYZ(b);
  const dot = clamp(A.reduce((v, x, i) => v + x * B[i], 0), -1, 1);
  const angle = Math.acos(dot), s = Math.sin(angle);
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const v = s < 1e-8 ? A.map((x, j) => x * (1 - t) + B[j] * t)
      : A.map((x, j) => x * Math.sin((1 - t) * angle) / s + B[j] * Math.sin(t * angle) / s);
    return { lat: Math.atan2(v[2], Math.hypot(v[0], v[1])) / RAD,
      lon: Math.atan2(v[1], v[0]) / RAD };
  });
};
const blankTerrain = { type: 'neutral', message: 'اختر البرج وحدد موقعك وارتفاع الصحن. يعمل الفحص بالخلفية.', details: 'بيانات ارتفاعات تقريبية؛ لا تشمل المباني أو الأشجار.' };

export default function AmiraAlignMap() {
  const mapRef = useRef(null);
  const pointerRef = useRef(new Map());
  const gpsIdRef = useRef(null);
  const compassHandlerRef = useRef(null);
  const orientationTimerRef = useRef(null);
  const trackingRef = useRef(false);
  const positionRef = useRef(null);
  const chosenRef = useRef(null);
  const terrainCacheRef = useRef(new Map());
  const terrainSeqRef = useRef(0);
  const terrainAbortRef = useRef(null);
  const lastTerrainTimeRef = useRef(0);
  const lastFixRef = useRef(null);
  const latestHeadingRef = useRef(null);
  const aliveRef = useRef(true);

  const [size, setSize] = useState({ width: 720, height: 520 });
  const [center, setCenter] = useState({ lat: 36.2021, lon: 37.1601 });
  const [zoom, setZoom] = useState(12);
  const [towers, setTowers] = useState([]);
  const [chosen, setChosen] = useState(null);
  const [position, setPosition] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [heading, setHeading] = useState(null);
  const [headingTime, setHeadingTime] = useState(0);
  const [, setTick] = useState(0);
  const [tracking, setTracking] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dishHeight, setDishHeight] = useState(() => { try { return localStorage.getItem('amira-dish-height') || ''; } catch { return ''; } });
  const [notice, setNotice] = useState({ message: 'جاري تجهيز الخريطة والأبراج…', error: false });
  const [terrain, setTerrain] = useState(blankTerrain);
  const [tilesReady, setTilesReady] = useState(0);
  const [tilesFailed, setTilesFailed] = useState(0);

  useEffect(() => { trackingRef.current = tracking; }, [tracking]);
  useEffect(() => { chosenRef.current = chosen; }, [chosen]);
  const say = useCallback((message, error = false) => setNotice({ message, error }), []);

  const viewport = useMemo(() => {
    const w = size.width, h = size.height;
    const cp = positionOf(center.lat, center.lon, zoom);
    const left = cp.x - w / 2, top = cp.y - h / 2;
    const count = 2 ** zoom;
    const items = [];
    for (let y = Math.floor(top / 256) - 1; y <= Math.floor((top + h) / 256) + 1; y++) {
      if (y < 0 || y >= count) continue;
      for (let x = Math.floor(left / 256) - 1; x <= Math.floor((left + w) / 256) + 1; x++) {
        const wrapped = ((x % count) + count) % count;
        items.push({ key: `${zoom}:${x}:${y}`, url: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${y}.png`,
          x: x * 256 - left, y: y * 256 - top });
      }
    }
    return { items, cp };
  }, [center.lat, center.lon, size.width, size.height, zoom]);

  const toScreen = useCallback((lat, lon) => {
    const p = positionOf(lat, lon, zoom);
    const span = 256 * 2 ** zoom;
    let dx = p.x - viewport.cp.x;
    if (dx > span / 2) dx -= span;
    if (dx < -span / 2) dx += span;
    return { x: size.width / 2 + dx, y: size.height / 2 + p.y - viewport.cp.y };
  }, [size.width, size.height, viewport.cp, zoom]);

  const pan = useCallback((dx, dy) => {
    setCenter((old) => { const cp = positionOf(old.lat, old.lon, zoom); return fromPosition(cp.x - dx, cp.y - dy, zoom); });
  }, [zoom]);
  const zoomBy = useCallback((delta, pivot) => {
    const z = clamp(zoom + delta, 3, 18);
    if (z === zoom) return;
    const point = pivot || { x: size.width / 2, y: size.height / 2 };
    const cp = positionOf(center.lat, center.lon, zoom);
    const ref = fromPosition(cp.x + point.x - size.width / 2, cp.y + point.y - size.height / 2, zoom);
    const pp = positionOf(ref.lat, ref.lon, z);
    setCenter(fromPosition(pp.x - (point.x - size.width / 2), pp.y - (point.y - size.height / 2), z));
    setZoom(z);
  }, [center, size, zoom]);
  const fitAll = useCallback((list = towers, loc = position) => {
    if (!list.length) return;
    const pts = list.map((t) => ({ lat: t.lat, lon: t.lon }));
    if (loc) pts.push(loc);
    const s = Math.min(...pts.map((p) => p.lat)), n = Math.max(...pts.map((p) => p.lat));
    const w = Math.min(...pts.map((p) => p.lon)), e = Math.max(...pts.map((p) => p.lon));
    let bestZoom = 3;
    for (let z = 16; z >= 3; z--) {
      const ne = positionOf(n, e, z), sw = positionOf(s, w, z);
      if (Math.abs(ne.x - sw.x) < Math.max(size.width - 110, 100) && Math.abs(ne.y - sw.y) < Math.max(size.height - 130, 100)) { bestZoom = z; break; }
    }
    setCenter({ lat: (s + n) / 2, lon: (w + e) / 2 });
    setZoom(Math.min(bestZoom, 15));
  }, [towers, position, size]);
  const selectTower = useCallback((t) => {
    setChosen(t);
    if (!position) { setCenter({ lat: t.lat, lon: t.lon }); setZoom(14); }
    else {
      const userPixel = positionOf(position.lat, position.lon, zoom);
      const towerPixel = positionOf(t.lat, t.lon, zoom);
      if (Math.abs(userPixel.x - towerPixel.x) > size.width * .75 ||
          Math.abs(userPixel.y - towerPixel.y) > size.height * .70) fitAll([t], position);
      else setCenter({ lat: (t.lat + position.lat) / 2, lon: (t.lon + position.lon) / 2 });
    }
    lastFixRef.current = null;
  }, [position, zoom, size.width, size.height, fitAll]);

  const loadTowers = useCallback(async () => {
    try {
      const response = await fetch('/api/amira-align/towers', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      if (!(response.headers.get('content-type') || '').includes('json')) throw new Error('الخادم لم يرجع JSON. تحقق من تسجيل الدخول.');
      const data = await response.json();
      if (!response.ok) {
        const err = new Error(data.error || `خطأ API: ${response.status}`);
        err.status = response.status;
        throw err;
      }
      const list = (Array.isArray(data.towers) ? data.towers : []).map(validatedTower).filter(Boolean);
      if (!aliveRef.current) return;
      setTowers(list);
      setChosen((old) => list.find((t) => String(t.id) === String(old?.id)) || null);
      fitAll(list, position);
      say(list.length ? 'المس أي برج على الخريطة للبدء' : 'لا توجد أبراج. أضفها من إدارة الأبراج.');
    } catch (err) {
      if (!aliveRef.current) return;
      if (err.status === 401 || err.status === 403) {
        setTowers([]); setChosen(null);
        try { localStorage.removeItem('amira-align-towers-v1'); } catch { /* ignored */ }
        say('يلزم تسجيل الدخول وصلاحية مشاهدة الأبراج.', true);
        return;
      }
      // Do not resurrect cached tower coordinates on network/auth failure.
      setTowers([]); setChosen(null);
      say(String(err.message || err), true);
    }
  }, [fitAll, position, say]);

  // Initial load only; refresh stays manual. Do not restart on every GPS move/viewport update.
  const loadedInitialRef = useRef(false);
  useEffect(() => { if (loadedInitialRef.current) return; loadedInitialRef.current = true; loadTowers(); }, [loadTowers]);

  const locate = useCallback(() => {
    if (!navigator.geolocation) { say('GPS غير مدعوم', true); return; }
    say('جاري تحديد موقعك…');
    if (gpsIdRef.current !== null) navigator.geolocation.clearWatch(gpsIdRef.current);
    gpsIdRef.current = navigator.geolocation.watchPosition((p) => {
      if (!aliveRef.current) return;
      const loc = { lat: p.coords.latitude, lon: p.coords.longitude };
      if (!positionRef.current) {
        const tower = chosenRef.current;
        if (tower) fitAll([tower], loc);
        else setCenter(loc);
      } else if (trackingRef.current) setCenter(loc);
      positionRef.current = loc;
      setPosition(loc);
      setAccuracy(Math.round(p.coords.accuracy));
      say('تم تحديث موقعك');
    }, (e) => say(`GPS: ${e.message}`, true), { enableHighAccuracy: true, maximumAge: 4000, timeout: 20000 });
  }, [say, fitAll]);

  const compass = useCallback(async () => {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) { say('هذا المتصفح لا يوفر حساس اتجاه الهاتف.', true); return; }
    try {
      if (typeof DOE.requestPermission === 'function' && await DOE.requestPermission() !== 'granted') throw new Error('لم يتم منح إذن حساس الاتجاه.');
      if (compassHandlerRef.current) return;
      const onOrientation = (e) => {
        let value = null;
        if (Number.isFinite(e.webkitCompassHeading)) value = e.webkitCompassHeading;
        else if (e.absolute === true && Number.isFinite(e.alpha)) value = norm(360 - e.alpha);
        if (value == null || !aliveRef.current) return;
        latestHeadingRef.current = Date.now();
        setHeading(norm(value)); setHeadingTime(Date.now());
      };
      window.addEventListener('deviceorientationabsolute', onOrientation, true);
      window.addEventListener('deviceorientation', onOrientation, true);
      compassHandlerRef.current = onOrientation;
      say('تم طلب اتجاه الهاتف؛ وجه أعلى الهاتف للأمام.');
      orientationTimerRef.current = window.setTimeout(() => {
        if (!latestHeadingRef.current) say('لم تصل قراءة اتجاه موثوقة؛ يظهر اتجاه البرج من الشمال فقط.', true);
      }, 3500);
    } catch (err) { say(String(err.message || err), true); }
  }, [say]);

  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth || 720, height: el.clientHeight || 520 });
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 2500);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
    aliveRef.current = false;
    terrainSeqRef.current++;
    terrainAbortRef.current?.abort();
    if (gpsIdRef.current !== null) navigator.geolocation.clearWatch(gpsIdRef.current);
    if (compassHandlerRef.current) {
      window.removeEventListener('deviceorientationabsolute', compassHandlerRef.current, true);
      window.removeEventListener('deviceorientation', compassHandlerRef.current, true);
    }
    if (orientationTimerRef.current) clearTimeout(orientationTimerRef.current);
    };
  }, []);

  const onPointerDown = (e) => {
    if (e.target.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e) => {
    const pointers = pointerRef.current;
    if (!pointers.has(e.pointerId)) return;
    const old = pointers.get(e.pointerId);
    if (pointers.size === 1) pan(e.clientX - old.x, e.clientY - old.y);
    else if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(old.x - other.x, old.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (after > before * 1.32) zoomBy(1);
        if (after < before * .76) zoomBy(-1);
      }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const handleWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1 : -1, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [zoomBy]);

  const validHeight = dishHeight !== '' && Number.isFinite(Number(dishHeight)) && Number(dishHeight) >= 0 && Number(dishHeight) <= 200;
  const runTerrain = useCallback(async (forced = false) => {
    const seq = ++terrainSeqRef.current;
    terrainAbortRef.current?.abort();
    if (!chosen || !position) { setTerrain({ type: 'neutral', message: 'الفحص جاهز بعد اختيار البرج وتحديد موقعك.', details: 'تُقرأ الارتفاعات بالخلفية.' }); return; }
    const hm = Number(dishHeight), ht = Number(chosen.antenna_height_m);
    if (!validHeight) { setTerrain({ type: 'neutral', message: 'أدخل ارتفاع الصحن بين 0 و200 متر ليبدأ الفحص.', details: '' }); return; }
    if (chosen.antenna_height_m == null || chosen.antenna_height_m === '' || !Number.isFinite(ht) || ht < 0) {
      setTerrain({ type: 'neutral', message: 'ارتفاع أنتينا البرج غير مسجل؛ لا يمكن تقدير خط النظر.', details: 'أضف ارتفاع الأنتينا من إعدادات الأبراج.' }); return;
    }
    const distance = distBearing(position, chosen).distance;
    if (distance < 30 || distance > 50000) { setTerrain({ type: 'neutral', message: distance < 30 ? 'البرج قريب جداً؛ فحص التضاريس غير مناسب.' : 'المسافة أكبر من 50 كم؛ يلزم تحليل هندسي متخصص.', details: '' }); return; }
    const key = [position.lat, position.lon, chosen.lat, chosen.lon].map((v) => Math.round(v * 10000) / 10000).concat(hm, ht).join(':');
    const cached = terrainCacheRef.current.get(key);
    if (!forced && cached && Date.now() - cached.time < 3600000) { setTerrain(cached.value); return; }
    if (!forced && lastFixRef.current && lastFixRef.current.towerId === chosen.id &&
      distBearing(lastFixRef.current, position).distance < 75) return;
    const delay = Math.max(0, 1600 - (Date.now() - lastTerrainTimeRef.current));
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (seq !== terrainSeqRef.current || !aliveRef.current) return;
    lastTerrainTimeRef.current = Date.now();
    lastFixRef.current = { ...position, towerId: chosen.id };
    setTerrain({ type: 'pending', message: 'جاري فحص ارتفاعات الأرض في الخلفية…', details: 'المصدر: OpenTopoData / SRTM 30m.' });
    const points = samplesAlong(position, chosen, 33);
    const locations = points.map((p) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join('|');
    const controller = new AbortController(); terrainAbortRef.current = controller;
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`https://api.opentopodata.org/v1/srtm30m?locations=${encodeURIComponent(locations)}`, { signal: controller.signal, mode: 'cors', cache: 'no-store' });
      if (!response.ok) throw new Error(`Elevation HTTP ${response.status}`);
      const json = await response.json();
      if (json.status !== 'OK' || !Array.isArray(json.results) || json.results.length !== 33) throw new Error('Elevation invalid');
      const heights = json.results.map((r) => r.elevation);
      if (heights.some((v) => typeof v !== 'number' || !Number.isFinite(v))) throw new Error('No elevation coverage');
      const start = heights[0] + hm, end = heights[32] + ht, effectiveEarth = 6371000 * 4 / 3;
      let least = Infinity, leastAt = 0;
      for (let i = 1; i < 32; i++) {
        const f = i / 32;
        const bulge = distance * f * distance * (1 - f) / (2 * effectiveEarth);
        const clearance = start + (end - start) * f - (heights[i] + bulge);
        if (clearance < least) { least = clearance; leastAt = f; }
      }
      const rounded = Math.round(least * 10) / 10;
      const value = least <= 0
        ? { type: 'danger', message: `⚠ احتمال اعتراض تضاريس على المسار (الفارق التقريبي ${rounded} م).`, details: `عند نحو ${Math.round(leastAt * 100)}٪ من المسافة. هذه إشارة تحذير لا إثباتاً للعائق.` }
        : least < 5
          ? { type: 'warn', message: `⚠ المسار قريب من سطح الأرض (خلوص تقريبي ${rounded} م).`, details: 'قد تؤثر دقة الارتفاعات أو انحناء الأرض؛ يلزم فحص ميداني.' }
          : { type: 'pass', message: `لم يظهر اعتراض أرضي واضح بالنموذج (أقل خلوص ${rounded} م).`, details: 'هذه ليست شهادة خلو مسار: الأبنية والأشجار وفراغ فريسنل غير محسوبة.' };
      value.details += ' المصدر: OpenTopoData / SRTM 30m.';
      if (seq !== terrainSeqRef.current || !aliveRef.current) return;
      terrainCacheRef.current.set(key, { time: Date.now(), value });
      setTerrain(value);
    } catch (err) {
      if (seq !== terrainSeqRef.current || !aliveRef.current) return;
      setTerrain({ type: 'neutral', message: 'فحص التضاريس غير متاح حالياً — لا يمكن الحكم على العوائق.', details: 'تعذّر جلب الارتفاعات من OpenTopoData؛ قد توجد حدود استخدام أو قيود اتصال.' });
    } finally { clearTimeout(timer); }
  }, [chosen, position, dishHeight, validHeight]);

  useEffect(() => {
    const timer = setTimeout(() => { runTerrain(false); }, 1100);
    return () => { clearTimeout(timer); terrainSeqRef.current++; terrainAbortRef.current?.abort(); };
  }, [runTerrain]);
  const onDishHeight = (e) => {
    const v = e.target.value;
    setDishHeight(v);
    if (v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 200)) {
      say('ارتفاع الصحن يجب أن يكون من 0 إلى 200 متر.', true); return;
    }
    try { localStorage.setItem('amira-dish-height', v); } catch { /* ignored */ }
  };

  const geo = useMemo(() => chosen && position ? distBearing(position, chosen) : null, [chosen, position]);
  const headingValid = heading != null && Date.now() - headingTime < 7000;
  const delta = headingValid && geo ? ((geo.bearing - heading + 540) % 360) - 180 : null;
  const absDelta = delta == null ? null : Math.abs(delta);
  const guideText = !chosen ? 'حدد البرج من الخريطة' : !position ? 'اضغط زر موقعي ليظهر الاتجاه'
    : delta == null ? `البرج باتجاه ${Math.round(geo.bearing)}° من الشمال`
      : absDelta <= 12 ? '✓ البرج أمامك' : absDelta >= 165 ? '↻ البرج خلفك — استدر' : delta > 0 ? '↪ البرج على يمينك' : '↩ البرج على يسارك';
  const turnValue = !geo ? '—' : delta == null ? 'زاوية من الشمال' : absDelta <= 12 ? 'ممتاز' : `${Math.round(absDelta)}° ${delta > 0 ? 'يمين' : 'يسار'}`;
  const selectedPoint = chosen ? toScreen(chosen.lat, chosen.lon) : null;
  const myPoint = position ? toScreen(position.lat, position.lon) : null;
  const banner = chosen && position ? `${delta == null ? `اتجاه البرج ${Math.round(geo.bearing)}° من الشمال` : guideText + (absDelta > 12 ? ` · ${Math.round(absDelta)}°` : '')}` : '';
  const turnOn = () => {
    if (!chosen) { say('اختر البرج من الخريطة أولاً.', true); return; }
    setTracking(false);
    if (!position) locate();
    compass();
    say('وضع التوجيه: راقب السهم والتعليمات على الخريطة.');
  };
  const toggleTracking = () => {
    const next = !tracking;
    setTracking(next); trackingRef.current = next;
    if (next) { if (!position) locate(); else setCenter(position); }
  };

  return (
    <section className="amira-align-react" dir="rtl" aria-label="AMIRA ALIGN — خريطة توجيه الصحون">
      <div className="app">
        <header className="top"><div><strong>مساعد توجيه الصحن <small>v26 · React</small></strong><span>اختر البرج مباشرة من الخريطة</span></div><b className="logo">AS</b></header>
        <div className={`notice ${notice.error ? 'error' : ''}`} role="status">{notice.message}</div>
        <div className="layout">
          <section className="mapShell" aria-label="خريطة الأبراج">
            <div ref={mapRef} className="map" role="application" aria-label="خريطة داكنة قابلة للتحريك والتكبير"
              onPointerDown={onPointerDown} onPointerMove={onPointerMove}
              onPointerUp={(e) => pointerRef.current.delete(e.pointerId)}
              onPointerCancel={(e) => pointerRef.current.delete(e.pointerId)}
              onDoubleClick={(e) => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); zoomBy(1, { x: e.clientX - r.left, y: e.clientY - r.top }); }}>
              <div className="tileLayer" aria-hidden="true">
                {viewport.items.map((t) => <img className="tile" key={t.key} src={t.url} alt="" draggable="false"
                  loading="eager" decoding="async" referrerPolicy="strict-origin-when-cross-origin"
                  style={{ left: t.x, top: t.y }}
                  onLoad={() => setTilesReady((v) => v + 1)} onError={() => setTilesFailed((v) => v + 1)} />)}
              </div>
              <svg className="geoLayer" aria-hidden="true">{selectedPoint && myPoint && <line x1={myPoint.x} y1={myPoint.y} x2={selectedPoint.x} y2={selectedPoint.y} stroke="#38a9ff" strokeWidth="4" strokeDasharray="12 8" />}</svg>
              <div className="markerLayer">
                {towers.map((t) => {
                  const p = toScreen(t.lat, t.lon);
                  if (p.x < -50 || p.x > size.width + 50 || p.y < -50 || p.y > size.height + 50) return null;
                  return <button key={t.id} type="button" className={`marker ${chosen && String(chosen.id) === String(t.id) ? 'active' : ''}`}
                    style={{ left: p.x, top: p.y }} title={t.name} aria-label={`اختيار ${t.name}`} onClick={(e) => { e.stopPropagation(); selectTower(t); }}>▲</button>;
                })}
                {myPoint && <div className="mine" style={{ left: myPoint.x, top: myPoint.y }} />}
                {myPoint && headingValid && <div className="phoneArrow" style={{ left: myPoint.x, top: myPoint.y - 12, transform: `translate(-50%,-50%) rotate(${heading}deg)` }}>▲</div>}
              </div>
            </div>
            <div className="controls"><button type="button" onClick={locate} aria-label="حدد موقعي">⌖</button><button type="button" onClick={() => fitAll()} aria-label="جميع الأبراج">▣</button><button type="button" onClick={() => zoomBy(1)} aria-label="تكبير">+</button><button type="button" onClick={() => zoomBy(-1)} aria-label="تصغير">−</button></div>
            <div className="count">الأبراج: {towers.length}</div>
            <div className="mapStatus">{tilesReady ? `شوارع الخريطة: ${tilesReady} صورة ✓` : tilesFailed ? `تعذّر تحميل ${tilesFailed} صورة` : 'جاري تحميل الشوارع…'}</div>
            {banner && <div className="turnBanner">{banner}</div>}
            {(terrain.type === 'warn' || terrain.type === 'danger') && <div className={`terrainMapAlert ${terrain.type}`} role="status">{terrain.type === 'danger' ? '⚠ احتمال اعتراض تضاريس' : '⚠ خلوص التضاريس محدود'}</div>}
            <button type="button" className="followBtn" aria-pressed={tracking} onClick={toggleTracking}>{tracking ? '◎ متابعة مفعلة' : '◎ متابعة موقعي'}</button>
            <div className="credit">© OpenStreetMap contributors</div>
          </section>
          <section className={`panel ${collapsed ? 'is-collapsed' : ''}`}>
            <button type="button" className="handleBtn" aria-expanded={!collapsed} aria-label="طي أو توسيع التفاصيل"
              onClick={() => setCollapsed((v) => !v)}><span className="handle" /><span className="handleCaption">تفاصيل التوجيه {collapsed ? '⌃' : '⌄'}</span></button>
            <div className="panelHead"><div><small>البرج المحدد</small><h1>{chosen?.name || 'المس البرج على الخريطة'}</h1></div><span className="pill">{accuracy == null ? 'GPS غير محدد' : `GPS ±${accuracy} م`}</span></div>
            <div id="panelDetails">
              <div className="stats"><div><small>المسافة</small><b>{geo ? distText(geo.distance) : '—'}</b></div><div><small>اتجاه البرج</small><b>{geo ? `${Math.round(geo.bearing)}°` : '—'}</b></div><div><small>التوجيه</small><b>{turnValue}</b></div></div>
              <div className="compassRow"><div className="radar"><span className="north">ش</span><span className="needle" style={{ transform: `rotate(${geo ? (delta == null ? geo.bearing - 90 : delta - 90) : -90}deg)` }}>➤</span></div>
                <div className="guideText"><b>{guideText}</b><span>{headingValid ? `اتجاه الهاتف: ${Math.round(heading)}°` : 'اتجاه الهاتف: غير متاح'}</span><button type="button" className="smallBtn" onClick={compass}>تفعيل اتجاه الهاتف</button></div>
              </div>
              <label className="height">ارتفاع تركيب الصحن عن الأرض (متر)<input type="number" min="0" max="200" step="0.5" inputMode="decimal" placeholder="مثلاً 8" value={dishHeight} onChange={onDishHeight} /></label>
              <p className="subnote">ارتفاع أنتينا البرج: {chosen?.antenna_height_m == null ? 'غير محدد' : `${chosen.antenna_height_m} م`}</p>
              <div className="actions"><button type="button" className="primary" onClick={turnOn}>ابدأ التوجيه</button><button type="button" onClick={() => loadTowers()}>تحديث الأبراج</button></div>
              <div className="terrainBox" aria-live="polite"><div className="terrainTitle"><b>⛰ فحص تضاريس المسار</b><button type="button" className="terrainRefresh" onClick={() => { lastFixRef.current = null; runTerrain(true); }}>إعادة الفحص</button></div>
                <div className={`terrainStatus ${terrain.type}`}>{terrain.message}</div><small className="terrainDetails">{terrain.details}</small></div>
              <p className="foot">الخريطة تعرض اتجاهًا جغرافياً إلى البرج، وليست طريقاً للسيارات أو ضماناً لصفاء الإشارة. تحديد يمين/يسار يستلزم إذن حساس اتجاه الهاتف ومعايرته. فحص التضاريس تقريبي ولا يشمل الأبنية أو الأشجار أو منطقة فريسنل.</p>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
