# VortexOps — WISP Observability, Spatial Radar & Support Platform

منصة **VortexOps** لمراقبة وتشخيص ودعم شبكات الإنترنت اللاسلكي (WISP)، مبنية على نواة **LibreNMS (26.9.1.1)** موسّعة بوحدات Laravel متكاملة وواجهة أمامية احترافية بتصميم **Swiss Hardware Precision + Spatial Radar HUD** (`Next.js + TypeScript + Tailwind + PWA`) باللغات العربية (`RTL`) والإنجليزية والتركية.

## هيكل المستودع

- `backend/` — نواة LibreNMS 26.9.1.1 المجمّدة + وحدات VortexOps:
  - `app/Modules/WispCore/` — الترحيلات الأساسية، الأدوار (`RBAC`)، واجهة الفنيين (`/tech/tree`)، وسجل التدقيق (`WispAuditLog`).
  - `app/Modules/TopologyEngine/` — شجرة PRTG الهرمية، كتم الأعطال التابعة (`Root-Cause Suppression`)، حساب `Blast Radius`، ومزامنة الفحص الحي `5s`.
  - `app/Modules/VendorIntegrations/` — تكامل ثنائي الاتجاه مع `MikroTik (REST + Binary API)`، `Ubiquiti (UISP + airMAX)`، `Mimosa`، و`Cambium`.
  - `app/Modules/Support/` — نظام التذاكر (`TF-*`)، التركيبات (`IN-*`)، الفروع، متابعة العمل، محوّل `RADIUS API`، وأمر الترحيل `support:migrate-from-postgres`.
  - `app/Modules/Diagnostics/` — محرك `Auto-Diagnose`، كشف التذبذب (`Flap Detection`)، `Correlation Timeline`، `Capacity Planning`، والمصفوفة الحرارية 24س.
  - `app/Modules/Alerting/` — محرك التنبيهات المتدرج (`Telegram / WhatsApp / Email / WebPush`).
  - `scripts/wisp_fast_poller.py` — خدمة Python غير متزامنة لفحص الأجهزة الحرجة كل 5 ثوانٍ.
- `frontend/` — واجهة `VortexOps` (`Next.js App Router + PWA`) تشمل: `/`, `/tree`, `/map`, `/support`, `/analytics`, `/tech`, `/login`.
- `deploy/` — بنية `Docker Compose` الإنتاجية الكاملة (`amd64 / arm64`) + `wisp-scheduler` + `fast-poller` + ملف `docker-compose.ccr2004.yml` الاختياري للتجربة.
- `docs/` — دليل التشغيل الإنتاجي، عقد `RADIUS API`، وترحيل البيانات التاريخية في [DEPLOYMENT_AND_MIGRATION.md](docs/DEPLOYMENT_AND_MIGRATION.md).
