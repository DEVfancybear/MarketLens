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
