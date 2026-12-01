# Current progress

Last updated: 2026-12-01.

## Current milestone / phase

Production backend bring-up without the managed MT5 worker (mt5_vm temporarily off).

## Completed features

- Charting, drawing engine/tool registry, indicators, SMC overlays, alerts, push notifications.
- Backend-authoritative replay, authenticated resource sync, journal, analytics, simulated trading.
- Desktop/mobile surfaces, Vietnamese/English localization.
- Go/Rust durable execution commands, events, audit, copy routing, common MT5 EA, prop risk guard.
- Windows Credential Manager custody for managed broker credentials.

## In progress

- Starting production backend with `EXECUTION_MT5_MANAGED_WORKER_ENABLED=false`.

## Recently modified files (2026-12-01)

- `run-backend-production.ps1` — managed-worker toggle; install/receipt/readiness gated behind it.
- `backend/.env.example` — `EXECUTION_MT5_MANAGED_WORKER_ENABLED=false`.
- `AGENTS.md` — removed old-coder and codebase-memory mandates and the deploy-script section.
- `docs/ARCHITECTURE.md` — new consolidated architecture map.
- Removed: `tools/`, `.artifacts/`, `.codebase-memory/`, `.cbmignore`, `docs/agent-evidence/`,
  `docs/fixtures/`, historical/phase docs in `docs/`, `backend/docs/`, `frontend/docs/`.
