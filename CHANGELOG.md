# Changelog

All notable changes to **WISP NetGuard** will be documented in this file.

## [0.1.0] - 2026-12-13 (Phase 1: Foundation)
### Added
- Monorepo initialized with frozen LibreNMS `26.9.1.1` snapshot in `backend/`.
- `WispServiceProvider`, isolated `WispCore` and `Support` module migrations, and `wisp:init` Artisan command.
- Spatie RBAC roles (`wisp-admin`, `wisp-noc`, `wisp-support`, `wisp-field-tech`) and permissions.
- Sanctum auth APIs (`/api/wisp/auth/login`, `/me`, `/logout`), `/api/wisp/health`, `/api/wisp/dashboard/summary`, and minimal `/api/wisp/tech/tree`.
- Custom Next.js App Router + PWA frontend with white-label theme variables and `AR (RTL) / EN / TR` localization.
- Dedicated simplified Field Technician page (`/tech`) showing only device tree, online/offline state, and last seen before offline.
- Production `Docker Compose` (`amd64/arm64`), Nginx proxy, MariaDB tuning, and GitHub Actions CI pipeline.
