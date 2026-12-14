# VortexOps — Production Deployment, RADIUS API & Migration Guide

## 1. Production Deployment (Linux Server / Docker Compose)

```bash
cd deploy
cp .env.example .env
# Edit DB passwords, TZ, RADIUS_API_BASE_URL, TELEGRAM/WHATSAPP credentials in .env

docker compose up -d --build
docker compose exec librenms php artisan migrate --force
docker compose exec librenms php artisan wisp:init
```

### Creating Initial Users & Roles
```bash
# Add Admin user via LibreNMS CLI and assign wisp-admin role
docker compose exec librenms lnms user:add admin -p StrongPass123 -r admin
```

> Roles available: `wisp-admin`, `wisp-noc`, `wisp-support`, `wisp-field-tech`.
> Users assigned `wisp-field-tech` are automatically routed to `/tech` and restricted strictly to the simplified Device Tree + Online/Offline + Last Seen view.

---

## 2. External RADIUS API Contract (API-Only Integration)

Set in `deploy/.env`:
```env
RADIUS_API_BASE_URL=https://radius.example.internal/api
RADIUS_API_TOKEN=your_bearer_token
RADIUS_API_TIMEOUT=5
```

Expected endpoint for `RadiusApiService`:
`GET {RADIUS_API_BASE_URL}/subscribers/{username}/sessions`

Expected JSON response:
```json
{
  "found": true,
  "online": true,
  "current_ip": "100.64.12.45",
  "nas_ip": "10.0.0.1",
  "calling_station_id": "AA:BB:CC:DD:EE:FF",
  "sessions": [
    {
      "start_time": "2026-12-14T10:00:00Z",
      "stop_time": null,
      "duration_sec": 18420,
      "framed_ip": "100.64.12.45",
      "nas_ip": "10.0.0.1",
      "calling_station_id": "AA:BB:CC:DD:EE:FF",
      "terminate_cause": null
    },
    {
      "start_time": "2026-12-14T08:15:00Z",
      "stop_time": "2026-12-14T09:59:10Z",
      "duration_sec": 6250,
      "framed_ip": "100.64.12.45",
      "nas_ip": "10.0.0.1",
      "terminate_cause": "Lost-Carrier"
    }
  ]
}
```

---

## 3. Legacy Support Data Migration (PostgreSQL -> MariaDB)

1. Preview row counts safely with `--dry-run`:
```bash
docker compose exec librenms php artisan support:migrate-from-postgres \
  --dsn="pgsql:host=<PG_HOST>;port=5432;dbname=techno_fiber" \
  --user=amira_user --password=<PG_PASS> --dry-run
```

2. Execute idempotent migration (omit `--dry-run`):
```bash
docker compose exec librenms php artisan support:migrate-from-postgres \
  --dsn="pgsql:host=<PG_HOST>;port=5432;dbname=techno_fiber" \
  --user=amira_user --password=<PG_PASS>
```

---

## 4. Optional Staging on MikroTik CCR2004 (ARM64 + External SSD)

When testing on a CCR2004 Linux container with an `ext4` external USB 3.0 SSD:
```bash
docker compose -f docker-compose.yml -f docker-compose.ccr2004.yml up -d --build
```
