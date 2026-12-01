# Architecture

Last updated: 2026-12-01. Source code is authoritative; this page is a map.

## System

MarketLens is a bilingual trading workspace (charting, replay, alerts, journaling, analytics, risk
controls, multi-account MT5 execution) built as a monorepo:

```text
.github/workflows/ci.yml     CI: frontend, Go, Rust, Windows backend artifact
frontend/                    Next.js app (Vercel)
backend/
  cmd/api                    Go HTTP API / BFF
  cmd/migrate                Forward-only PostgreSQL migrations (embedded)
  cmd/mt5-stream             MT5 market-data consumer
  internal/                  Go domain, repository and HTTP packages
  migrations/                SQL schema history
  execution/                 Rust workspace: domain, engine, adapters, gateway, mt5-vm-agent
  bridge/mt5_ea              Common MT5 Expert Advisor (broker-neutral)
  bridge/mt5_stream          Python MT5 market-data sidecar (ws://127.0.0.1:8765)
  bridge/mt5_session         MT5 session helper
  bridge/mt5_vm              Managed MT5 worker helpers (TEMPORARILY DISABLED in production runner)
  docs/                      API, AUTH, CONFIGURATION, DATABASE, backend ARCHITECTURE
build-production.ps1         Builds Go/Rust artifacts and MT5 Python venv
run-backend-production.ps1   Canonical production runner (pull, build, migrate, restart, health)
docs/                        Project memory (this folder)
```

## Technology stack

- Frontend: Next.js 16, React 19, TypeScript strict, Jotai atoms, Lightweight Charts 5.
- Backend: Go API, PostgreSQL, Rust execution gateway, Python + MetaTrader5 package, MQL5 EA.
- Auth: Firebase identity exchanged for backend sessions; Firebase push notifications.

## State management and data flow (frontend)

State lives in Jotai stores under `frontend/src/store/` (`chartStore`, `alertStore`,
`marketDataStore`, ...). Authenticated resources (replay, watchlists, drawings, indicators, alerts,
journal, layouts, trade) are owned by the Go backend; localStorage is only an anonymous/cache
fallback. Details: [frontend/docs/ARCHITECTURE.md](../frontend/docs/ARCHITECTURE.md).

```text
MarketDataService -> providers (Binance, OANDA, FXCM, IC Markets, TwelveData, MT5 via backend)
  -> marketDataStore -> useMarketData() -> chartStore.candlesAtom -> useChartSeries() -> PriceChart
```

`services/market-data/candleSeries.ts` owns normalization, merge, realtime upsert and gap detection.

## WebSocket

One subscription per symbol through `MarketDataService`; providers stream realtime ticks/candles
that are upserted into the shared candle series. The MT5 sidecar exposes a loopback WebSocket
(8765) consumed by the Go backend, never by the browser directly.

## Drawing and alerts

Drawings, SMC, alert, position and replay overlays store time/price domain coordinates and project
them to pixels from the active chart context. The drawing engine uses a tool registry
(`components/chart/drawing/tools/ToolRegistry`) with per-tool adapters. The alert engine runs from
`GlobalRuntime`; alerts persist to the backend and fan out via push notifications.

## Trading and MT5

```text
Browser --session--> Go API/BFF --loopback admin--> Rust execution gateway --> PostgreSQL ledger
MT5 EA (per account) --HTTPS /execution-ea--> Go relay --loopback--> Rust EA listener
```

- Browser never sees the Rust admin token or supplies an owner ID; Go injects the owner.
- One MT5 terminal per account, all running the same common EA; EA pairs with a one-use token.
- Rust owns routing, sizing, risk validation and idempotent command lifecycle.
- Listeners: Go 8080 (public via proxy), Rust EA 8790 and admin 8791 (loopback only).
- Broker credentials for managed accounts live in Windows Credential Manager, never PostgreSQL.

### Managed MT5 worker (mt5_vm) — temporarily off

`run-backend-production.ps1` skips the managed-worker install, receipt and readiness gates unless
`EXECUTION_MT5_MANAGED_WORKER_ENABLED=true`. The supporting `tools/` scripts were removed from the
tree; restore them from git history (before this change) before re-enabling.
