<div align="center">

[🇻🇳 Tiếng Việt](README.md) · 🇬🇧 **English**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg">
  <img src="docs/media/logo-light.svg" alt="MarketLens logo" width="88" height="88">
</picture>

# MarketLens

### Open-source trading terminal: TradingView-style charts, Market Replay and multi-account MT5 execution

Analyze, rehearse, size risk, execute and review in one workspace.

[![Live](https://img.shields.io/badge/Live-tradingterminal.io.vn-00C853?style=flat-square)](https://tradingterminal.io.vn)
[![CI](https://github.com/DEVfancybear/MarketLens/actions/workflows/ci.yml/badge.svg)](https://github.com/DEVfancybear/MarketLens/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/DEVfancybear/MarketLens?style=flat-square)](https://github.com/DEVfancybear/MarketLens/stargazers)

![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Go](https://img.shields.io/badge/Go-00ADD8?style=flat-square&logo=go&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-000000?style=flat-square&logo=rust&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)

[**Try it live**](https://tradingterminal.io.vn) · [Features](#features) · [Architecture](#architecture) · [Run locally](#run-locally) · [Contributing](#contributing)

<img src="docs/media/demo.gif" alt="Drawing a Fib Retracement and a Long Position on live BTCUSD data, opening the pattern tools menu and the alerts panel" width="100%">

</div>

---

## What is MarketLens?

Traders usually analyze on one platform, practice on another, place orders in MetaTrader and
track results in a spreadsheet. MarketLens puts that whole loop into one web app:

**Draw the idea on the chart → rehearse it with Replay → plan it with a Long/Short Position → check
the risk → send it to one or many MT5 accounts → get alerted → review it in the journal and analytics.**

Charts are built on [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts)
with a layout and interactions that closely follow TradingView. Orders pass server-side risk checks
in a Rust gateway before they reach MetaTrader 5.

> If MarketLens is useful to you, please leave a ⭐. It is the fastest way to help others find it.

## Highlights

| | |
| --- | --- |
| 🖊️ **87 drawing tools** | Trendlines, channels, Fibonacci, Gann, pitchforks, Elliott waves, XABCD harmonics, Anchored VWAP, Volume Profile, Long/Short Position… |
| ⏪ **Market Replay** | Bar-by-bar playback of historical data with simulated trading during replay |
| 📐 **Long/Short Position → real order** | Drag entry, SL and TP on the chart, size by risk, then send the order |
| 🛡️ **Server-side risk checks** | A Rust gateway validates risk, routes copy trades and prevents duplicate orders |
| 👥 **Multiple MT5 accounts** | One common EA for any MT5 broker (FTMO, Exness…), each account with its own state and limits |
| 🔔 **Price and drawing alerts** | In-app, browser push, Telegram, Discord and webhooks, even after the tab is closed |
| 📓 **Journal and analytics** | P/L, win rate, profit factor, drawdown, expectancy, equity curve |
| 📜 **Pine-style indicator editor** | Write custom indicators and add them to the chart |
| 🌐 **Bilingual, desktop and mobile** | English and Vietnamese, with a dedicated phone layout |

## Screenshots

![BTCUSD 5-minute chart with EMA 21, Fib Retracement, Long Position and a watchlist](docs/media/terminal.png)

| Drawing tools | Indicators | Alerts |
| --- | --- | --- |
| ![Pattern tools menu: ABCD, XABCD, Head and Shoulders, Elliott](docs/media/drawing-tools.png) | ![Indicators, metrics and strategies dialog](docs/media/indicators.png) | ![Alert creation panel with notification channels](docs/media/alerts.png) |

All images are captured from the live app at [tradingterminal.io.vn](https://tradingterminal.io.vn) with real market data.

## Features

<details open>
<summary><b>Charting and analysis</b></summary>

- Multi-timeframe charts, chart tabs and layouts, templates and workspaces saved per account.
- Realtime data from **Binance, OANDA, FXCM, IC Markets, TwelveData and MT5**, with exactly one
  subscription per symbol.
- Indicator library, Pine-style indicator editor, watchlist and object tree.
- A UI frame modelled on TradingView Supercharts, with light and dark themes.

</details>

<details>
<summary><b>87 drawing tools</b></summary>

| Group | Tools |
| --- | --- |
| Lines | Trendline, Ray, Extended Line, Trend Angle, Horizontal Line and Ray, Vertical, Cross Line, Info Line |
| Channels | Parallel Channel, Flat Top/Bottom, Disjoint Channel, Regression Trend |
| Fibonacci | Retracement, Extension, Channel, Time Zone, Speed Fan, Speed Arcs, Circles, Spiral, Wedge, Trend-based Fib Time |
| Gann and pitchforks | Gann Fan, Gann Square, Gann Box, Pitchfork, Schiff, Modified Schiff, Inside Pitchfork, Pitchfan |
| Patterns | ABCD, XABCD, Triangle, Three Drives, Head & Shoulders, Elliott Impulse, Correction, Triangle, Double and Triple Combo |
| Projection and volume | Long and Short Position, Price/Date Range, Forecast, Bars Pattern, Ghost Feed, Anchored VWAP, Fixed and Anchored Volume Profile |
| Shapes and annotations | Rectangle, Rotated Rectangle, Circle, Ellipse, Triangle, Arc, Curve, Path, Polyline, Brush, Highlighter, Text, Note, Callout, Comment, Signpost, Flag, Arrow, Emoji, Table, Image… |

Drawing tools are covered by Playwright snapshot tests so their rendering stays stable between releases.

</details>

<details>
<summary><b>Replay, simulation and trading</b></summary>

- Backend-synchronized Market Replay, bar by bar, with simulated orders.
- Order ticket sizes positions from the amount at risk, with confirmation and client-side volume caps.
- One MQL5 Expert Advisor for every broker. The EA pairs with the backend through a one-use token,
  so broker passwords are never typed into the browser.
- The Rust gateway owns routing, sizing, risk validation and an idempotent command lifecycle per copy target.
- Demo and Live accounts follow the same path. Every failure stops the order (fail-closed).

</details>

<details>
<summary><b>Alerts, journal and analytics</b></summary>

- Alerts on price and on drawn geometric zones. A server-side evaluator keeps running after the browser closes.
- Delivery channels: in-app notifications, Firebase push, Telegram, Discord and webhooks.
- Trade journal and a performance analytics page with an equity curve.

</details>

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser · Next.js 16 / React 19"]
        UI[Chart · Drawing · Replay · Trade]
        MDS[MarketDataService]
    end
    subgraph Providers["Market data"]
        P[Binance · OANDA · FXCM<br/>IC Markets · TwelveData]
    end
    subgraph Backend["Backend"]
        GO[Go API / BFF :8080]
        RS[Rust execution gateway<br/>:8790 / :8791 loopback]
        PG[(PostgreSQL)]
        PY[Python MT5 sidecar :8765]
    end
    MT5[MetaTrader 5 + MarketLens EA<br/>one terminal per account]

    MDS <-- WebSocket --> P
    UI -- session --> GO
    GO --> PG
    GO -- loopback admin --> RS
    RS --> PG
    MT5 -- HTTPS /execution-ea --> GO
    PY -- ws loopback --> GO
```

- **Go** is the security boundary facing the browser: authentication, owner injection, CRUD, replay, alerts.
- **Rust** is the only execution authority: risk, routing and order state. Both Rust ports bind to
  loopback only.
- **The browser** never sees the admin token or broker passwords. Broker credentials for managed
  accounts live in Windows Credential Manager, never in PostgreSQL.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) ·
[frontend/docs/ARCHITECTURE.md](frontend/docs/ARCHITECTURE.md) ·
[backend/README.md](backend/README.md)

## Tech stack

| Area | Technology |
| --- | --- |
| Frontend | Next.js 16, React 19, strict TypeScript, Jotai, TanStack Query, Tailwind CSS, Lightweight Charts 5 |
| API | Go, PostgreSQL, forward-only migrations, sqlc |
| Execution | Rust workspace: `execution-domain`, `execution-engine`, `execution-adapters`, `execution-gateway` |
| MT5 | MQL5 Expert Advisor, Python sidecar using the `MetaTrader5` package |
| Auth and notifications | Firebase Auth exchanged for backend sessions, Firebase Cloud Messaging |
| Testing | Node test runner, Playwright (drawing snapshots), `go test`, `cargo test`, GitHub Actions |

## Run locally

### Quick start: frontend only

Requires **Node.js 22** or newer.

```bash
git clone https://github.com/DEVfancybear/MarketLens.git
cd MarketLens/frontend
npm install
npm run dev
# open http://localhost:3000
```

In this mode `npm run dev` proxies HTTP and WebSocket traffic to the hosted API at
`api.tradingterminal.io.vn`. You do not need Go, PostgreSQL or Rust to work on the UI, charts and
drawing tools. Once you sign in, actions use your real account on that server.

### Full backend

Requires **Go** (version in `backend/go.mod`), **PostgreSQL** and **stable Rust**.
The MT5 parts also need **Windows**, **Python** and **MetaTrader 5**.

```bash
# 1. Configuration
cp backend/.env.example backend/.env        # set DATABASE_URL, AUTH_JWT_SECRET, ...
cp frontend/.env.example frontend/.env.local

# 2. Go API
cd backend
make migrate-up
make run                                    # http://127.0.0.1:8080

# 3. Rust execution gateway (another terminal)
cd backend/execution
cargo run -p execution-gateway

# 4. Point the frontend at the local backend
#    add DEV_API_UPSTREAM=http://127.0.0.1:8080 to frontend/.env.local
cd frontend && npm run dev
```

Every environment variable is documented in [backend/docs/CONFIGURATION.md](backend/docs/CONFIGURATION.md).
To connect an MT5 account, see [backend/README.md](backend/README.md#mt5-account-setup).

### Tests

```bash
cd frontend && npm run typecheck && npm run lint && npm run test:drawing && npm run test:replay
cd backend && go test ./... && go vet ./...
cd backend/execution && cargo test --workspace
```

## Project structure

```text
frontend/                 Next.js app (chart, drawing, replay, trade, alerts, journal)
  src/components/chart/   Chart and drawing engine (ToolRegistry, renderer, interaction)
  src/services/           Market data, replay, alert engine, execution client
  src/store/              Jotai stores (chartStore, marketDataStore, alertStore, ...)
backend/
  cmd/                    api, migrate, mt5-stream
  internal/               Go domain, repository and HTTP packages
  migrations/             PostgreSQL schema history
  execution/              Rust workspace: domain, engine, adapters, gateway, mt5-vm-agent
  bridge/                 MT5 EA (MQL5) and Python sidecars
docs/                     Architecture, progress, roadmap, known issues, changelog
```

## Roadmap

Current and upcoming work is tracked in [docs/NEXT_TASKS.md](docs/NEXT_TASKS.md). Completed features
are in [docs/CURRENT_PROGRESS.md](docs/CURRENT_PROGRESS.md) and [docs/CHANGELOG.md](docs/CHANGELOG.md).
Known bugs are listed in [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md).

## Contributing

Contributions are welcome: bug reports, feature ideas, new drawing tools, new data providers or
documentation fixes.

1. Open an [issue](https://github.com/DEVfancybear/MarketLens/issues) describing the bug or idea.
2. Fork the repo, create a branch and open a pull request.
3. Before submitting, run `npm run typecheck` and the related tests. CI runs the frontend, Go and Rust checks.

Good places to start: add a provider in `frontend/src/services/market-data/providers/`, add a drawing
tool in `frontend/src/components/chart/drawing/tools/plugins/`, or improve translations.

## Security

If you find a vulnerability, please do not open a public issue. Report it privately through
[GitHub Security Advisories](https://github.com/DEVfancybear/MarketLens/security/advisories/new).
The security model is described in [docs/SECURITY.md](docs/SECURITY.md).

## Disclaimer

MarketLens is an analysis and execution tool, not investment advice, and it promises no profit.
Leveraged trading can lose capital. Try it on a Demo account before using a live account.

## License

Released under the [MIT License](LICENSE).

## Star history

[![Star History Chart](https://api.star-history.com/svg?repos=DEVfancybear/MarketLens&type=Date)](https://star-history.com/#DEVfancybear/MarketLens&Date)
