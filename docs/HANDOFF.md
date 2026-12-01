# Handoff

Last updated: 2026-12-01.

## Current project state

- Branch: `master` (canonical repo `https://github.com/DEVfancybear/MarketLens`).
- Frontend, Go API, Rust execution gateway and MT5 market-data sidecar are implemented.
- The managed MT5 worker (`backend/bridge/mt5_vm`) is **temporarily disabled** in
  `run-backend-production.ps1` so the backend can be built and started without the worker
  install/receipt/readiness gates. Toggle: `EXECUTION_MT5_MANAGED_WORKER_ENABLED` in `backend/.env`
  (default false).
- Documentation was cut down to the project-memory set; the old-coder SPEC/EVIDENCE workflow,
  codebase-memory requirement, `tools/`, `.artifacts/`, `.codebase-memory/` and historical
  phase/evidence docs were removed (all recoverable from git history before this change).

## Session startup

1. `git status`, then read this file, `CURRENT_PROGRESS.md`, `NEXT_TASKS.md`.
2. Read `docs/ARCHITECTURE.md` and the source you will change.

## Verification baselines (same as CI)

```powershell
# frontend/
npm ci; npm run check:replay-client-boundary; npm run test:replay; npm run test:trade; npm run typecheck; npm run build
# backend/
go test ./...; go vet ./...
# backend/execution/
cargo fmt --all -- --check; cargo test --locked --workspace --all-targets
```

## Production

- Build/pull/migrate/restart from source: `.\run-backend-production.ps1` (no switches normally).
- The CI `backend-artifact` job still publishes a checksummed Windows artifact; the former
  `tools/deploy-backend.ps1` deploy script was removed with `tools/`.

## Known decisions

- Browser never receives broker/MT5 secrets or the Rust admin token.
- Go/PostgreSQL own durable state and authorization; Rust owns execution/risk/routing.
- Re-enabling the managed worker requires restoring `tools/Install-ProductionManagedWorker.ps1`
  and `tools/mt5-baremetal/` from git history, then setting the toggle to `true`.

## Important files

- `run-backend-production.ps1`, `build-production.ps1`, `backend/.env.example`
- `docs/ARCHITECTURE.md`, `backend/docs/*`, `frontend/docs/ARCHITECTURE.md`
- `.github/workflows/ci.yml`

## Recommended next action

Run `.\run-backend-production.ps1` on the production host and confirm it reaches
"Backend production is ready" with `Managed MT5 worker: disabled`.
