# Market data, WebSocket, MT5 and backend

Key files: `frontend/src/store/marketDataStore.ts`,
`services/market-data/MarketDataService.ts` + `providers/*`, `hooks/useMarketData.ts`,
`backend/` (Go API), `bridge/mt5_stream/mt5_server.py` (MT5 sidecar).

### Allow both dev origins in CORS
- Symptom: live WebSocket returned 403 in the browser preview.
- Cause: the API allowed only `http://localhost:3000`, but the preview and Playwright use
  `http://127.0.0.1:3000`.
- Do: start the local API with
  `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`.

### MT5 candles come from rates/history, never from ticks
- Do: MT5 ticks are bid/ask snapshots (`TICK_ONLY.mt5 = false` in `MarketDataService.ts`);
  do not synthesize candles from them. Only tick-only providers (OANDA, TwelveData) build
  candles locally through `CandleEngine`.

### One store, one connection per symbol
- Do: all providers fan events into `marketDataStore`; `MarketDataService.subscribe` dedupes by
  `subscriptionKey`. Never open a second socket or store for a symbol (project rule).

### Production API down looks like a frontend bug
- Symptom: empty chart plus "MT5 symbol catalog failed" toast on the live site.
- Cause: `api.tradingterminal.io.vn` returned Cloudflare 530 (origin down).
- Do: check the API before debugging the UI; for local work run the Go API + sidecar (see
  `tooling.md`).

### Daily Chg/Chg% is last minus the previous session close, never minus the previous tick
- Symptom: watchlist XAU showed +0.01% while TradingView showed +2.6%; every MT5 row hovered
  around 0.00%.
- Cause: `Mt5Provider` computed `change` from the previous tick. TradingView's Chg is
  `last - close of the previous daily session`.
- Do: MT5 quotes leave `change`/`changePct` NaN; `MarketDataService.applyDailyChange` fills
  them from the newest finished D1 bar (`services/market-data/dailyChange.ts`), refetched
  when the next D1 bar finishes. Show "—" while the reference loads. A remaining gap of a
  few tenths of a percent versus TradingView is the broker: Exness D1 closes at 00:00
  server time, OANDA on TradingView at 17:00 New York, so the previous close differs.
- Where: `dailyChange.ts`, `MarketDataService.ts`, `tests/watchlist/dailyChange.test.ts`.
  Added: 2026-12-03.

### Do not trust broker currency metadata for metals
- Symptom: `XAUUSD247m` grouped under Forex, flag-only logo, no pip digit.
- Cause: Exness reports it with `currency_base: "USD"` under a `Forex` path.
- Do: `marketSymbolFromMt5` takes the base from a metal code prefix (XAU/XAG/XPT/XPD) before
  the broker's field. Symbol search ranks shorter ticker-prefix hits first so `XAUUSD`
  picks `XAUUSDm`, not the 24/7 variant.
- Where: `services/market-data/symbols.ts`, `tests/watchlist/symbolCatalog.test.ts`.
  Added: 2026-12-03.
