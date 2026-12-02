# Next tasks

Last updated: 2026-12-02.

## Immediate (P0)

1. Bring the production API back (Cloudflare 530) by running `.un-backend-production.ps1` on
   the production host; it also applies migration 0043 (drops `user_settings.smc`). — Low
2. With live data, compare MarketLens against tradingview.com/chart side by side and fix remaining
   pixel gaps: chart legend (description, interval, change/%), watchlist row metrics and details
   section, alert price line on the chart (capturing the reference needs an alert on the user's
   TradingView account, so ask first). Menus/dialogs/panels were done 2026-12-02. — Medium
1. Confirm GitHub Actions is green for the latest `master` commit. — Low
2. Run `.\run-backend-production.ps1` on the production host with the managed worker disabled and
   confirm local/public health gates pass. — Low

## Upcoming (P1)

1. GitHub visibility (after the API is back): add a 10-15 s GIF (draw Long/Short → Replay →
   order) and 4-6 screenshots to `docs/media/` and the top of both READMEs; enable private
   vulnerability reporting; drop the stale `smart-money-concepts`/`smc` repo topics (SMC was
   removed); publish a `v1.0.0` release; add a no-MT5 path that runs on public Binance data
   so `docker compose up` works for outsiders. — Medium

1. Re-enable the managed MT5 worker: restore worker install/readiness tooling from git history,
   set `EXECUTION_MT5_MANAGED_WORKER_ENABLED=true`, pass the disposable Demo-account gate before any
   Live/funded onboarding. — High
2. Production smoke checks for frontend/API after deployment; verify audit/event persistence across
   restarts. — Medium

## Blocked

- Managed MT5 activation: blocked by the decision to keep mt5_vm off.
- Native Binance: deliberately disabled until a separate security/reconciliation design exists.
