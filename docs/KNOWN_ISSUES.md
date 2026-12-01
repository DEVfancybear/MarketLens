# Known issues

Last updated: 2026-12-01.

## Limitations

- Managed MT5 worker (mt5_vm) is disabled in the production runner; managed broker connect/execution
  through the worker is unavailable until re-enabled. Common-EA execution is unaffected.
- `backend/bridge/mt5_vm` Python tests and `tools/`-based gauntlets reference scripts removed from
  the tree; they are not part of CI and will fail if run until the tooling is restored.
- Native Binance has domain values but no production transport (`NATIVE_ADAPTER_NOT_ENABLED`).
- External services (PostgreSQL, Cloudflare, Firebase, brokers, MT5 terminals) cannot be validated
  by repository tests.

## Technical debt

- Windows-only Rust managed-agent tests run only in the Windows artifact job.
- `docs/CHANGELOG.md` keeps long historical entries that reference removed docs/tools.

## Workarounds

- Scripted HTTP test server accepts only `BrokenPipe`, `ConnectionReset`, `ConnectionAborted` on
  intentional client disconnects; other I/O errors must fail.
- Older clones may still point `origin` at `DEVfancybear/tradingview.git`; update to
  `DEVfancybear/MarketLens`.
