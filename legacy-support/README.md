# Legacy Support Platform Source Reference (Exported from Production Server)

This folder preserves the full active source code exported via SSH from the legacy Node.js + PostgreSQL support application, kept as reference and for bridge services (`whatsapp/`, `standalone/`, `frontend-app/`, `pages-worker/`).

In **VortexOps**, its core data model and ticket/installation workflow have been integrated cleanly into:
- Backend (Laravel 12 / MariaDB): `../backend/app/Modules/Support/` (plus `php artisan wisp:migrate-support-postgres` to import historical PostgreSQL rows)
- Frontend (Next.js 15): `../frontend/src/app/support/page.tsx`

## Contents
- `schema.sql` — PostgreSQL DDL schema dump (tables, sequences, constraints, triggers; no production row dumps)
- `standalone/` — Node.js / Express / TypeScript API server, DB migrations, follow-up & push modules
- `frontend-app/` — Legacy Next.js frontend source, CSS stylesheets, and `AmiraAlignMap` / `AmiraVoipAlerts` / `AmiraFaultCenter` components
- `pages-worker/` — Cloudflare Pages/Worker API router (`api.ts`, `entry.ts`)
- `whatsapp/` — Local `whatsapp-web.js` bridge service (`server.js`, `package.json`)
- `nginx/` — Legacy Nginx site snippet (`techno-fiber-local.conf`)

*(Editor `.backup-*` / `.before-*` scratch copies, `node_modules`, `.env`, and runtime WhatsApp session data were intentionally excluded.)*
