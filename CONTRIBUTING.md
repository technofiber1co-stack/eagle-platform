# Contributing & Git Workflow Standards

This repository follows a structured **Gitflow + Conventional Commits** workflow suitable for enterprise production deployments.

## Branching Model
- `main` — Production-ready, tagged releases only. Protected; requires passing CI and review.
- `develop` — Integration branch for upcoming releases.
- `feat/<scope>-<short-name>` — New features (branched from `develop`).
- `fix/<scope>-<short-name>` — Bug fixes.
- `chore/<short-name>` — Tooling, CI, dependency, or config updates.

## Commit Convention (Conventional Commits)
Format: `<type>(<scope>): <imperative summary>`

Types: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `chore`, `ci`, `build`.

Common scopes: `repo`, `backend`, `frontend`, `deploy`, `tech-ui`, `topology`, `poller`, `support`, `radius`.

Examples:
- `feat(poller): add fast 5-second live polling worker for critical devices`
- `feat(topology): implement root-cause suppression in dependency tree`
- `fix(tech-ui): preserve last_reachable_at before outage recovery`

## Repository Structure
- `backend/` — Frozen LibreNMS `26.9.1.1` base + custom `app/Modules/*` & `routes/wisp_api.php`.
- `frontend/` — Custom Next.js App Router + Tailwind + PWA interface (`ar` RTL / `en` / `tr`).
- `deploy/` — Production Docker Compose (`amd64` / `arm64`), Nginx reverse proxy, and DB configs.
