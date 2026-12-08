# TradingView stream bridge (vendored tv-live)

Python package that reads OHLCV candles from TradingView's public chart feed
(`wss://data.tradingview.com`, anonymous `unauthorized_user_token`) and computes
indicators locally. Vendored from [tv-live](https://github.com/TMKSuite/tv-live)
v0.1.0 (MIT), commit `be8c4ff`, plus two local fixes listed below.

**Status: source only.** Nothing in MarketLens imports or starts this package yet:
no Go consumer, no API route, no frontend provider, and `run-backend-production.ps1`
does not provision or launch it. It is not a replacement for `bridge/mt5_stream`.

## Layout

| File | Purpose |
| --- | --- |
| `stream.py` | `TvLiveStream`: live chart-session WebSocket, heartbeat echo, reconnect |
| `replay.py` | `ReplayEngine`: one-shot history load + EMA-cross bar replay |
| `indicators.py` | EMA, SMA, ATR, RSI, MACD, Bollinger Bands, VWAP (Pine v5 formulas) |
| `brokers.py` | Exchange/broker prefix registry (`OANDA:`, `FX:`, `BINANCE:` …) |
| `cli.py` | `stream`, `replay`, `brokers`, `info` commands |
| `test_tv_stream.py` | Offline unit tests (scripted fake WebSocket, no network) |

## Install and run

From `backend/`:

```bash
python -m pip install -r bridge/tv_stream/requirements.txt

python -m bridge.tv_stream.cli stream OANDA:EURUSD 5m -i ema20,atr14
python -m bridge.tv_stream.cli replay OANDA:EURUSD 5m -n 500 -q
python -m bridge.tv_stream.cli brokers forex
```

Library use:

```python
from bridge.tv_stream.stream import TvLiveStream
from bridge.tv_stream.replay import ReplayEngine

eng = ReplayEngine("OANDA:EURUSD", "5m")
eng.load_from_websocket(n_bars=500)   # returns as soon as the server sends series_completed
```

## Tests

```bash
python -m unittest bridge.tv_stream.test_tv_stream -v
```

## Local changes vs upstream v0.1.0

1. **Heartbeat** (`stream.py`). Upstream sent a raw Socket.IO ping `"2"` every 30 s.
   TradingView answers `protocol_error: wrong data` and drops the socket, so a live
   stream reconnected every 30 s and lost about 3.5 s of data each time. The server's
   own heartbeat is `~m~N~m~~h~K` every ~10 s; the stream now echoes exactly that frame
   (only the frame: echoing a whole chunk that also carries data triggers
   `critical_error`). A 200 s soak test ran with zero disconnects.
2. **History load** (`replay.py`). `load_from_websocket` always waited ~20 s (up to
   ~50 s with the 30 s recv timeout). It now stops on `series_completed`, or on
   `symbol_error` / `series_error` / `critical_error`; 20 s is only an overall cap.
   500–2000 bars load in about 0.3–0.6 s.

## Measured behaviour (2026-12-08, anonymous feed)

- Update cadence about 1 per second per symbol when the market is active
  (`OANDA:EURUSD` can go quiet for 10+ s in the Asian session). MT5 polling here is 100 ms.
- `BINANCE:BTCUSDT` arrived a median of 0.5–1.0 s after Binance's own trade stream
  (p90 up to ~2.7 s).
- TradingView rejects the WebSocket handshake with **403** when `Origin` is a
  third-party site (e.g. `https://tradingterminal.io.vn`), so browsers cannot connect
  directly; any integration must run server-side.

## Caveats before wiring it up

- This is TradingView's internal, undocumented feed. Their terms prohibit automated
  access and redistribution; the protocol can change or the server IP can be blocked
  without notice. Prefer a licensed source (OANDA v20, TwelveData) for production.
- `stream.py` passes `headers=` to `websocket.create_connection`, whose keyword is
  `header=`, so the intended `Origin` is not sent (the library's default Origin is
  currently accepted). Kept as upstream for now.
- Older-history paging (`request_more_data`) is not implemented, so it cannot serve
  `history?before=` or `history/around` like the MT5 bridge does.
- Code comments and CLI output are in Polish, as upstream.
