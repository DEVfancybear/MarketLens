# FXCM market-data sidecar

Streams FXCM quotes and serves FXCM price history to the Go API over a loopback WebSocket, with
the same broker bridge protocol as the MT5 sidecar (`bridge/feed_protocol.py`). The Go API serves it
with the same service as MT5 (`internal/brokerfeed`) under `/api/v1/fxcm`; app symbol ids are
`FXCM:<NAME>` (`FXCM:EURUSD`), as TradingView names them.

```text
FXCM (ForexConnect, Trading Station account)
  -> bridge/fxcm_stream/fxcm_server.py   ws://localhost:8766
  -> Go API internal/brokerfeed (Feed "fxcm")
  -> /api/v1/fxcm/{symbols,ticks,history,history/around,stream}
```

The sidecar only reads prices and never sends an order. A new FXCM account subscribes to about
20 instruments; with `FXCM_SUBSCRIBE_ALL=true` (default) the sidecar turns every disabled offer
on after login (`SetSubscriptionStatus` T, stored on the account, 50 offers per request, then one more login
because the open session does not list them; only the first time), so the catalog is the whole offer list (517 on the demo). Share CFDs (393) are left out unless
`FXCM_INCLUDE_SHARES=true`: on the demo a closed share carries a weekend quote far from its
history (GOOG.us 1928.63 vs 264.76) and newer than the last bar, so the chart never proves the
window fresh; Asian shares have history days behind their live quote and `.ext` shares have
no history. The other 124 (forex 48, indices 14, commodities 19, bonds 10, metals 3, baskets 3,
crypto 27) match their history. Set it to `false` to keep the account's own
Trading Station subscription list.

History reads run on the shared priority pool (`bridge/feed_workers.py`) with
`FXCM_HISTORY_WORKERS` workers (default 4, max 8), each with its own price history communicator
and cache folder; the API reads the same variable and sends that many history requests at once.
Measured on the demo, 30 instruments requested together through the API: 1 worker 30.2 s,
4 workers 16.5 s (more than 4 did not help).

## Requirements

- An FXCM **Trading Station** account (demo works). MT4/MT5 FXCM accounts cannot log in through
  ForexConnect.
- 64-bit **Python 3.7**: ForexConnect 1.6.43 ships Windows wheels only for CPython 3.5-3.7. An
  embeddable `python-3.7.9-embed-amd64.zip` with pip (`get-pip.py` for 3.7) is enough; enable
  `import site` and `Lib\site-packages` in its `python37._pth`.

```powershell
C:\path\to\python37\python.exe -m pip install -r bridge\fxcm_stream\requirements.txt
```

## Configuration (`backend/.env`, never committed)

| Variable | Default | Description |
| --- | --- | --- |
| `FXCM_FEED_ENABLED` | `false` | Go API serves `/api/v1/fxcm`; the production runner starts the sidecar |
| `FXCM_USERNAME` / `FXCM_PASSWORD` | required | Trading Station login |
| `FXCM_CONNECTION` | `Demo` | `Demo` or `Real` |
| `FXCM_URL` | `http://www.fxcorporate.com/Hosts.jsp` | ForexConnect host descriptor |
| `FXCM_STREAM_HOST` / `FXCM_STREAM_PORT` | `localhost` / `8766` | Loopback WebSocket |
| `FXCM_BRIDGE_WS_URL` | `ws://localhost:8766` | Where the Go API connects |
| `FXCM_STREAM_PYTHON` | empty | Python 3.7 `python.exe` used by the production scripts |
| `FXCM_SYMBOLS` | empty | Bridge names to stream even without a browser |
| `FXCM_HISTORY_CACHE_DIR` | `%TEMP%\marketlens-fxcm-history` | ForexConnect's own history cache |
| `FXCM_STREAM_LOG_LEVEL` | `INFO` | Python logging level |

The sidecar reads `backend/.env` (then the repository's `.env.local` and `.env`) itself, without
overriding the process environment, so credentials never appear on a command line.

## Run locally

```powershell
C:\path\to\python37\python.exe backend\bridge\fxcm_stream\fxcm_server.py
```

## Data

- Prices are **bid** OHLC with FXCM tick volume, as FXCM charts on TradingView.
- Timeframes 1m, 5m, 15m, 30m, 1H, 2H, 4H, 1D, 1W, 1M are FXCM's own bars; 3m is built from 1m.
  FXCM's daily bar opens at 17:00 New York.
- A latest window carries the freshness proof against the instrument's newest offer time; a
  `before` page reads `limit + 1` bars for `has_more`; tick backfill reads FXCM `t1` history.

## Tests

```powershell
cd backend
C:\path\to\python37\python.exe -c "import sys; sys.path.insert(0,'.'); import unittest; unittest.main(module=None, argv=['t','bridge.fxcm_stream.test_fxcm_server'])"
```
