# Next tasks

Last updated: 2026-12-04.

## Immediate (P0)

000. MT5 live candles (2026-12-04, frontend only, branch `fix/mt5-live-candles`): after it
     deploys, open XAUUSDm on tradingterminal.io.vn and confirm the last candle moves with every
     tick (15m legend close changes several times per 5 s, new 1m bar on its first tick) and a
     2-chart layout's inactive 1m pane keeps adding bars. Not verifiable on a second local dev
     port: the API's CORS rejects the tick WebSocket from any origin but :3000. - Low

00. After the user rebuilds the production backend: re-test the full date-range / Go to flow on
    tradingterminal.io.vn (1Y switches to 1D, ranges start at 00:00 exchange time, 4H allows a
    Go to time, 5Y/All load older history, Custom range, chip). The user will say when. - Low

0. Alerts after the 2026-12-04 rebuild (c5aa5bc) - verified live: accounts 200, browser
   closed "Every time" = one event every 60-61 s, event committed <= ~3 s after the tick,
   fan-out from a tab without push permission. iPhone push verified after installing the
   Home Screen web app: `sent: 3, devices: 4`, one unregistered token pruned, the user
   confirmed the iPhone received it. Wick-only touches verified on live ETHUSDm M1
   (browser closed): 9 of 9 touched levels fired on the exact first crossing tick,
   including two levels touched only by the M1 wick (crossDown 1543.7, crossUp 1546.7)
   and several touched for under a second. Done. "Price below", trendline ray alerts and
   one-event-per-alert with the tab open verified the same day. - Low
0a. MT5 tick backfill across API restarts: done and verified live 2026-12-04 (7c3af63).
0c. Ask the user to confirm the next closed-browser Discord/Telegram message shows
   Asia/Ho_Chi_Minh, not UTC (fixed 2026-12-04, frontend only). - Low
0b. Test push on a phone and a desktop Chrome with notifications allowed: one-time alert
   fired by the desktop tab must arrive on the phone (fan-out), and a worker-fired alert must
   pop up in a visible tab (foreground FCM). The in-app browser blocks notifications, so
   this was not covered on 2026-12-04. — Low

1. Bring the production API back (Cloudflare 530) by running `.\run-backend-production.ps1` on
   the production host; it also applies migration 0043 (drops `user_settings.smc`). — Low
2. With live data, compare MarketLens against tradingview.com/chart side by side and fix remaining
   pixel gaps: chart legend (description, interval, change/%) and the watchlist details widget.
   Menus/dialogs/panels were done 2026-12-02; the alert price line and the watchlist list
   2026-12-03. — Medium
1. Confirm GitHub Actions is green for the latest `master` commit. — Low
2. Run `.\run-backend-production.ps1` on the production host with the managed worker disabled and
   confirm local/public health gates pass. — Low

## Upcoming (P1)

1. Apply `.claude/skills/parity-workflow` to the remaining drawing groups one by one
   (Patterns/Elliott next, then Arrows, Annotations, Icons) - behaviour and settings dialogs.
   Trend tools (2026-12-02), Brushes, Shapes, the 10 Fibonacci tools and the 10
   Forecasting/Measurers tools (2026-12-03) are done; Ghost feed multi-point path is open (see
   KNOWN_ISSUES); Gann tools and Pitchfan stay hidden until a user asks; Text "Anchor drawing", light alert colours and the Long/Short stats/Lines/limit-order
   gaps were closed 2026-12-03. Double curve geometry and Curve coordinate order are pending
   (user decision). - High
2. Apply the lessons waiting in the side-session notes (`brushes-lessons.md`,
   `shapes-lessons.md`) to `.claude/skills/marketlens-lessons/references/` (those sessions could
   not edit `.claude/`). - Low
3. Investigate the intermittent `replayFirstDay.spec.ts` failure (see KNOWN_ISSUES). - Medium
2. Close the Trend tools gaps listed in KNOWN_ISSUES (vertical line Extend across panes,
   separate price/text font fields, colour-with-thickness control). - Medium

1. GitHub visibility: add a signed-in Replay screenshot to `docs/media/` and both READMEs
   (README GIF and screenshots were added 2026-12-04); enable private vulnerability
   reporting; publish a `v1.0.0` release; add a no-MT5 path that runs on public Binance data
   so `docker compose up` works for outsiders. — Medium

1. Re-enable the managed MT5 worker: restore worker install/readiness tooling from git history,
   set `EXECUTION_MT5_MANAGED_WORKER_ENABLED=true`, pass the disposable Demo-account gate before any
   Live/funded onboarding. — High
2. Production smoke checks for frontend/API after deployment; verify audit/event persistence across
   restarts. — Medium

## Blocked

- Managed MT5 activation: blocked by the decision to keep mt5_vm off.
- Native Binance: deliberately disabled until a separate security/reconciliation design exists.
