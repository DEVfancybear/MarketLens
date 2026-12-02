# Next tasks

Last updated: 2026-12-02.

## Immediate (P0)

1. Bring the production API back (Cloudflare 530) by running `.un-backend-production.ps1` on
   the production host; it also applies migration 0043 (drops `user_settings.smc`). — Low
2. With live data, compare MarketLens against tradingview.com/chart side by side and fix remaining
   pixel gaps: chart legend (description, interval, change/%), watchlist row metrics and details
   section, alert price line on the chart (capturing the reference needs an alert on the user's
   TradingView account, so ask first). Menus/dialogs/panels were done 2026-12-02. — Medium
3. Fix `tsconfig.test.json` node10 module resolution (architecture test). `node16` breaks the
   CommonJS test build because lightweight-charts is ESM-only; needs an ESM test build or a
   bundled test runner. — Medium
1. Confirm GitHub Actions is green for the latest `master` commit. — Low
2. Run `.\run-backend-production.ps1` on the production host with the managed worker disabled and
   confirm local/public health gates pass. — Low

## Upcoming (P1)

1. Re-enable the managed MT5 worker: restore worker install/readiness tooling from git history,
   set `EXECUTION_MT5_MANAGED_WORKER_ENABLED=true`, pass the disposable Demo-account gate before any
   Live/funded onboarding. — High
2. Production smoke checks for frontend/API after deployment; verify audit/event persistence across
   restarts. — Medium

## Blocked

- Managed MT5 activation: blocked by the decision to keep mt5_vm off.
- Native Binance: deliberately disabled until a separate security/reconciliation design exists.
