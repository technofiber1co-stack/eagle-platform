# Changelog

All notable changes to **WISP NetGuard** will be documented in this file.

## [1.0.0] - 2026-12-14 (Phase 5: Production Hardening & Release)
### Added
- Automated Laravel `Schedule` registration in `WispServiceProvider` (`wisp:sync-fast-poll-targets`, `wisp:evaluate-alerts`, `wisp:snapshot-metrics`, `wisp:poll-vendors`) and `wisp-scheduler` service in `deploy/docker-compose.yml`.
- One-time idempotent `support:migrate-from-postgres` Artisan command (`--dry-run` supported) for migrating legacy Node.js/PostgreSQL Support records.
- PHPUnit feature tests (`WispTopologyAndDependencyTest`, `WispSupportAndRadiusTest`).
- Production deployment runbook & exact RADIUS API contract in `docs/DEPLOYMENT_AND_MIGRATION.md`.

## [0.4.0] - 2026-12-14 (Phase 4: VortexOps Swiss-Radar UI, Integrated Support, RADIUS & Alerting)
### Added
- **VortexOps** visual identity (`#0B0C0E` Carbon + `#F97316` Signal Orange) combining **Swiss Hardware Precision** (44px command header, `Ctrl+K` palette, dot-grid, 36px high-density Split-Pane matrices, Oscilloscope strip) and **Spatial Radar HUD** (animated concentric radar map + floating HUD).
- Integrated `Support` module migrated from the active Node.js/PostgreSQL architecture (`support_tickets`, `support_installations`, `support_branches`, `support_work_items/events`, `support_custom_fields`, `support_ticket_locks` — manual ticketing only).
- API-only `RadiusApiService` (subscriber ticket linking + session history/durations/disconnect gaps/PPPoE IP for `Auto-Diagnose`).
- `AnalyticsService` (`One-Click Auto-Diagnose`, Power vs RF vs Congestion classifier, Flap Detection, Correlation Timeline, Capacity Planning, and 24h Site Heatmap).
- Graduated `AlertDispatcherService` (Dependency Suppression, confirmation hysteresis, escalation, Telegram/WhatsApp/Email/WebPush) and `/support` + `/analytics` frontend pages.

## [0.3.0] - 2026-12-13 (Phase 3: Multi-Vendor WISP Integration & Maps)
### Added
- `VendorIntegrations` module with `VendorDriverInterface`, `AbstractVendorDriver`, `RouterOsSocketClient` (binary API 8728/8729), and drivers for `MikroTik`, `Ubiquiti (UISP/airMAX)`, `Mimosa`, and `Cambium (cnMaestro/ePMP)`.
- Bi-directional diagnostics (`ping`, `traceroute`, `pppoe_lookup`) and guarded remediation actions (`reboot`, `bounce_poe`, `toggle_interface`) with mandatory `WispAuditLog`.
- `wisp_device_links` and `wisp_vendor_snapshots` tables + `/api/wisp/map/topology`, `/api/wisp/map/links`, and `/api/wisp/devices/{id}/vendor/*`.
- Interactive `/map` page (Logical SVG Topology + Geographic Tower/Backhaul Map) and 4-tab `DeviceSensorDrawer` (Sensors, Radio/Stations, Diagnostics/Actions, Topology/API Config).

## [0.2.0] - 2026-12-13 (Phase 2: PRTG Tree, Dependencies & Fast Live Poller)
### Added
- `TopologyEngine` module with `DependencyResolverService` (cycle-safe Root-Cause Suppression & Blast Radius) and `TreeBuilderService`.
- Eloquent models (`WispSite`, `WispDeviceMeta`, `WispAuditLog`) and `LiveStateService` (Redis live cache + target sync).
- Topology & live APIs (`/api/wisp/topology/tree`, `/devices/{id}/sensors`, `/devices/{id}/meta`, `/sites`, `/live/snapshot`, `/live/stream`).
- Async Python `wisp_fast_poller.py` worker (5-second fping polling for critical-tier devices + batched `last_reachable_at` preservation) and `fast-poller` container in `docker-compose.yml`.
- Frontend `/tree` PRTG-style explorer, `DeviceSensorDrawer` (wireless/system sensors, ports traffic, dependency editor), and 15s auto-refresh in `/tech`.

## [0.1.0] - 2026-12-13 (Phase 1: Foundation)
### Added
- Monorepo initialized with frozen LibreNMS `26.9.1.1` snapshot in `backend/`.
- `WispServiceProvider`, isolated `WispCore` and `Support` module migrations, and `wisp:init` Artisan command.
- Spatie RBAC roles (`wisp-admin`, `wisp-noc`, `wisp-support`, `wisp-field-tech`) and permissions.
- Sanctum auth APIs (`/api/wisp/auth/login`, `/me`, `/logout`), `/api/wisp/health`, `/api/wisp/dashboard/summary`, and minimal `/api/wisp/tech/tree`.
- Custom Next.js App Router + PWA frontend with white-label theme variables and `AR (RTL) / EN / TR` localization.
- Dedicated simplified Field Technician page (`/tech`) showing only device tree, online/offline state, and last seen before offline.
- Production `Docker Compose` (`amd64/arm64`), Nginx proxy, MariaDB tuning, and GitHub Actions CI pipeline.
