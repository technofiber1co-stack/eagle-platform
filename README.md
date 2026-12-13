# WISP NetGuard — Monitoring & Support Platform

منصة مراقبة وتشخيص ودعم فني مخصصة لشركات الإنترنت اللاسلكي (WISP)، مبنية على نسخة مستقرة من **LibreNMS (26.9.1.1)** مع طبقة Backend موسّعة (`PHP/Laravel + MariaDB + Redis`) وواجهة أمامية حديثة مخصصة بالكامل (`Next.js + TypeScript + Tailwind + PWA`).

## هيكل المستودع

- `backend/` — نواة LibreNMS 26.9.1.1 المجمّدة + إضافات WISP:
  - `app/Providers/WispServiceProvider.php`
  - `app/Modules/WispCore/` (Migrations، Seeder للأدوار، أوامر Artisan، وAPIs للـ Auth/Dashboard/Field Tech)
  - `app/Modules/Support/` (جداول نظام الدعم الفني المدمج)
  - `routes/wisp_api.php`
- `frontend/` — واجهة الويب والهاتف (`Next.js App Router + PWA`) بدعم اللغات: العربية (`RTL`)، الإنجليزية، والتركية:
  - `/` — لوحة NOC ومراقبة صحة الشبكة
  - `/tech` — واجهة فنيي الصيانة المبسطة (شجرة الأجهزة + يعمل/لا يعمل + تاريخ آخر وصول قبل الانطفاء)
  - `/login` — شاشة الدخول المخصصة
- `deploy/` — ملفات التشغيل الإنتاجي عبر Docker Compose (`amd64 / arm64`):
  - `docker-compose.yml` — البنية الإنتاجية الكاملة (`MariaDB`, `Redis`, `RRDcached`, `LibreNMS`, `Dispatcher`, `Syslog-ng`, `Next.js`, `Nginx`)
  - `docker-compose.ccr2004.yml` — ملف override اختياري للتجربة الأولية على حاوية Linux في `CCR2004`

## التشغيل السريع (على خادم Linux / Docker)

```bash
cd deploy
cp .env.example .env
# عدّل كلمات المرور في .env
docker compose up -d --build

# تشغيل ترحيل قاعدة البيانات وتهيئة أدوار WISP
docker compose exec librenms php artisan migrate --force
docker compose exec librenms php artisan wisp:init
```

وللتجربة المؤقتة على بيئة موارد محدودة (مثل حاوية Linux على `CCR2004` مع قرص خارجي):

```bash
docker compose -f docker-compose.yml -f docker-compose.ccr2004.yml up -d --build
```
