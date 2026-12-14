import asyncio
import json
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from bridge import feed_protocol
from bridge.oanda_stream import oanda_server as o


def config(**overrides):
    values = dict(
        token="t", account_id="101-001-1-001", rest_url="http://127.0.0.1:1", stream_url="http://127.0.0.1:1",
        host="localhost", port=8767, symbols=(), reconnect_min_seconds=0.05, reconnect_max_seconds=0.1,
        history_workers=1,
    )
    values.update(overrides)
    return o.Config(**values)


def oanda_candle(seconds, o_, h, l, c, volume=1, ask=None):
    row = {"time": "%d.000000000" % seconds, "volume": volume, "complete": True,
           "bid": {"o": str(o_), "h": str(h), "l": str(l), "c": str(c)}}
    if ask is not None:
        row["ask"] = {"o": str(ask[0]), "h": str(ask[1]), "l": str(ask[2]), "c": str(ask[3])}
    return row


INSTRUMENTS = [
    {"name": "EUR_USD", "type": "CURRENCY", "displayName": "EUR/USD", "displayPrecision": 5,
     "tags": [{"type": "ASSET_CLASS", "name": "CURRENCY"}]},
    {"name": "XAU_USD", "type": "METAL", "displayName": "Gold", "displayPrecision": 3,
     "tags": [{"type": "ASSET_CLASS", "name": "METAL"}]},
    {"name": "US30_USD", "type": "CFD", "displayName": "US Wall St 30", "displayPrecision": 1,
     "tags": [{"type": "ASSET_CLASS", "name": "INDEX"}]},
    {"name": "BCO_USD", "type": "CFD", "displayName": "Brent Crude Oil", "displayPrecision": 3,
     "tags": [{"type": "ASSET_CLASS", "name": "COMMODITY"}]},
]


class FakeClient:
    """Serves candles of one series like OANDA: `count` newest before `end`,
    or first `count` from `start`."""

    def __init__(self, times, step=60):
        self.times = sorted(times)
        self.calls = []
        self.prices = []

    def candles(self, instrument, granularity, count=0, start=0, end=0, price_component="B"):
        self.calls.append((instrument, granularity, count, start, end, price_component))
        rows = self.times
        if start > 0:
            rows = [t for t in rows if t >= start][:count]
        else:
            if end > 0:
                rows = [t for t in rows if t < end]
            rows = rows[-count:]
        return [oanda_candle(t, 1.1, 1.2, 1.0, 1.15, 2, ask=(1.2, 1.3, 1.1, 1.25)) for t in rows]

    def pricing(self, instruments):
        self.calls.append(("pricing", tuple(instruments)))
        return self.prices

    def instruments(self):
        return INSTRUMENTS


def session_with(client):
    session = o.OandaSession(config(), lambda _name: None, lambda _connected: None, client=client)
    session.load_catalog(INSTRUMENTS)
    return session


class ConversionTests(unittest.TestCase):
    def test_symbol_names_follow_tradingview(self):
        self.assertEqual(o.symbol_name("EUR_USD"), "EURUSD")
        self.assertEqual(o.symbol_name("US30_USD"), "US30USD")
        self.assertEqual(o.symbol_name("eur/usd "), "EURUSD")

    def test_catalog_entries_classify_forex_metals_indices_commodities(self):
        entries = {e["name"]: e for e in (o.catalog_entry(item) for item in INSTRUMENTS)}
        eur = entries["EURUSD"]
        self.assertEqual(eur["path"], "OANDA\\Forex\\EUR/USD")
        self.assertEqual((eur["digits"], eur["currency_base"], eur["currency_profit"]), (5, "EUR", "USD"))
        self.assertAlmostEqual(eur["point"], 0.00001)
        self.assertEqual(entries["XAUUSD"]["path"], "OANDA\\Metals\\Gold")
        self.assertEqual(entries["XAUUSD"]["currency_base"], "XAU")
        index = entries["US30USD"]
        self.assertEqual(index["path"], "OANDA\\Indices\\US Wall St 30")
        # A CFD is quoted in its contract currency, never as a pair.
        self.assertEqual((index["currency_base"], index["currency_profit"]), ("USD", "USD"))
        self.assertEqual(entries["BCOUSD"]["path"], "OANDA\\Commodities\\Brent Crude Oil")

    def test_candles_use_bid_prices_and_unix_times(self):
        rows = [oanda_candle(120, "1.2", "1.3", "1.1", "1.25", 7), oanda_candle(60, 1, 2, 0.5, 1.5, 4),
                {"time": "180.0", "volume": 1, "bid": None}]
        candles = o.candles_from_oanda(rows)
        self.assertEqual([c["time"] for c in candles], [60, 120])
        self.assertEqual(candles[1], {"time": 120, "open": 1.2, "high": 1.3, "low": 1.1, "close": 1.25, "volume": 7.0})

    def test_quote_from_price_message(self):
        quote = o.quote_from_price({"type": "PRICE", "instrument": "EUR_USD", "time": "1797215615.250000000",
                                    "bids": [{"price": "1.07850"}], "asks": [{"price": "1.07864"}]})
        self.assertEqual(quote, {"bid": 1.0785, "ask": 1.07864, "time_msc": 1797215615250})
        self.assertIsNone(o.quote_from_price({"time": "1.0", "bids": []}))

    def test_backfill_replays_open_extremes_close_after_since(self):
        rows = [oanda_candle(100, 1.0, 1.4, 0.9, 1.3, ask=(1.1, 1.5, 1.0, 1.4)),
                oanda_candle(105, 1.3, 1.35, 1.1, 1.2)]
        ticks = o.backfill_ticks("EURUSD", rows, 100_000, 0, 5)
        # Rising bar: open (at since, dropped), low, high, close; falling: open, high, low, close.
        self.assertEqual([t["bid"] for t in ticks], [0.9, 1.4, 1.3, 1.35, 1.1, 1.2])
        self.assertEqual(ticks[0]["time_msc"], 101250)
        self.assertEqual(ticks[0]["ask"], 1.0)
        self.assertEqual(ticks[0]["source"], "oanda")
        self.assertTrue(all(a["time_msc"] < b["time_msc"] for a, b in zip(ticks, ticks[1:])))
        self.assertEqual(len(o.backfill_ticks("EURUSD", rows, 0, 2, 5)), 2)

    def test_config_reads_practice_urls_and_requires_credentials(self):
        import os
        saved = {key: os.environ.get(key) for key in ("OANDA_API_KEY", "OANDA_ACCOUNT_ID", "OANDA_PRACTICE")}
        original = o.default_env_files
        o.default_env_files = lambda: []
        try:
            os.environ.pop("OANDA_API_KEY", None)
            os.environ.pop("OANDA_ACCOUNT_ID", None)
            with self.assertRaises(ValueError):
                o.Config.from_env()
            os.environ.update({"OANDA_API_KEY": "k", "OANDA_ACCOUNT_ID": "a"})
            os.environ.pop("OANDA_PRACTICE", None)
            cfg = o.Config.from_env()
            self.assertEqual((cfg.rest_url, cfg.stream_url, cfg.port), (o.PRACTICE_REST_URL, o.PRACTICE_STREAM_URL, 8767))
            os.environ["OANDA_PRACTICE"] = "false"
            self.assertEqual(o.Config.from_env().rest_url, o.LIVE_REST_URL)
        finally:
            o.default_env_files = original
            for key, value in saved.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value


class SessionHistoryTests(unittest.TestCase):
    def test_latest_window_and_before_page_probe(self):
        client = FakeClient([60 * i for i in range(1, 11)])
        session = session_with(client)
        latest = session.bars("EURUSD", "1m", 3, 0, 0)
        self.assertEqual([c["time"] for c in latest], [480, 540, 600])
        self.assertEqual(client.calls[-1][:3], ("EUR_USD", "M1", 3))
        page = session.bars("EURUSD", "1m", 3, 480, 0)
        # limit + 1 bars strictly before the cursor (has_more probe).
        self.assertEqual([c["time"] for c in page], [240, 300, 360, 420])
        self.assertLess(client.calls[-1][4], 480)

    def test_pages_past_oanda_count_maximum(self):
        original = o.MAX_CANDLE_COUNT
        o.MAX_CANDLE_COUNT = 4
        try:
            client = FakeClient([60 * i for i in range(1, 21)])
            candles = session_with(client).bars("EURUSD", "1m", 10, 0, 0)
            self.assertEqual([c["time"] for c in candles], [60 * i for i in range(11, 21)])
            self.assertEqual(len([call for call in client.calls if call[1] == "M1"]), 3)
        finally:
            o.MAX_CANDLE_COUNT = original

    def test_three_minute_bars_are_built_from_one_minute(self):
        client = FakeClient([60 * i for i in range(1, 31)])
        candles = session_with(client).bars("EURUSD", "3m", 4, 0, 0)
        self.assertEqual([c["time"] for c in candles], [1260, 1440, 1620, 1800])
        self.assertEqual(candles[0]["volume"], 6.0)
        page = session_with(client).bars("EURUSD", "3m", 2, 1260, 0)
        # limit + 1 whole buckets strictly before the cursor.
        self.assertEqual([c["time"] for c in page], [720, 900, 1080])

    def test_around_reads_both_sides_of_the_target(self):
        client = FakeClient([60 * i for i in range(1, 21)])
        candles = session_with(client).bars("EURUSD", "1m", 4, 0, 600)
        self.assertEqual([c["time"] for c in candles], [480, 540, 600, 660])

    def test_prices_round_to_display_precision(self):
        client = FakeClient([60])
        client.candles = lambda *args, **kwargs: [oanda_candle(60, "1.1", "1.10000000000000003", "1.0", "1.2")]
        candle = session_with(client).bars("EURUSD", "1m", 1, 0, 0)[0]
        self.assertEqual(candle["high"], 1.1)

    def test_unknown_symbol_fails(self):
        with self.assertRaises(o.OandaError):
            session_with(FakeClient([])).bars("NOPE", "1m", 1, 0, 0)

    def test_tick_time_reads_pricing_for_a_symbol_nobody_streams(self):
        client = FakeClient([])
        client.prices = [{"instrument": "EUR_USD", "time": "1797215615.5", "bids": [{"price": "1.1"}],
                          "asks": [{"price": "1.2"}]}]
        session = session_with(client)
        self.assertEqual(session.tick_time("EURUSD"), 1797215615)
        # The quote just read proves the next windows without another request.
        self.assertEqual(session.tick_time("EURUSD"), 1797215615)
        self.assertEqual(len([call for call in client.calls if call[0] == "pricing"]), 1)
        self.assertEqual(session.tick("EURUSD")["bid"], 1.1)

    def test_backfill_reads_five_second_bid_ask_candles(self):
        now = int(time.time())
        client = FakeClient([now - 20, now - 15, now - 10])
        ticks = session_with(client).ticks_since("EURUSD", (now - 16) * 1000, 0)
        self.assertEqual(client.calls[-1][1], "S5")
        self.assertEqual(client.calls[-1][5], "BA")
        self.assertTrue(ticks and all(t["time_msc"] > (now - 16) * 1000 for t in ticks))


class StreamHandler(BaseHTTPRequestHandler):
    """Pricing stream: one PRICE line per instrument, then heartbeats."""

    requests = []

    def do_GET(self):  # noqa: N802
        query = parse_qs(urlsplit(self.path).query)
        StreamHandler.requests.append((urlsplit(self.path).path, query, self.headers.get("Authorization")))
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.end_headers()
        try:
            for index, instrument in enumerate(query["instruments"][0].split(",")):
                line = {"type": "PRICE", "instrument": instrument, "time": "%d.5" % (1797215600 + index),
                        "bids": [{"price": "1.1"}], "asks": [{"price": "1.2"}]}
                self.wfile.write((json.dumps(line) + "\n").encode())
                self.wfile.flush()
            while True:
                self.wfile.write(b'{"type":"HEARTBEAT","time":"1797215700.0"}\n')
                self.wfile.flush()
                time.sleep(0.05)
        except OSError:
            return

    def log_message(self, *_args):
        return


class StreamTests(unittest.TestCase):
    def test_stream_follows_the_stream_set(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), StreamHandler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        StreamHandler.requests = []
        quotes = []
        cfg = config(stream_url="http://127.0.0.1:%d" % server.server_port)
        session = o.OandaSession(cfg, quotes.append, lambda _connected: None, client=FakeClient([]))
        thread = threading.Thread(target=session.run_forever, daemon=True)
        thread.start()
        try:
            session.stream_changed({"EURUSD"})
            self.wait_for(lambda: "EURUSD" in quotes)
            session.stream_changed({"EURUSD", "XAUUSD"})
            self.wait_for(lambda: "XAUUSD" in quotes)
            path, query, auth = StreamHandler.requests[-1]
            self.assertEqual(path, "/v3/accounts/101-001-1-001/pricing/stream")
            self.assertEqual(query["instruments"], ["EUR_USD,XAU_USD"])
            self.assertEqual(auth, "Bearer t")
            self.assertEqual(session.tick("XAUUSD")["time_msc"], 1797215601500)
        finally:
            session.stop()
            thread.join(timeout=5)
            server.shutdown()
            server.server_close()
        self.assertFalse(thread.is_alive())

    def wait_for(self, condition, timeout=5.0):
        deadline = time.time() + timeout
        while time.time() < deadline:
            if condition():
                return
            time.sleep(0.02)
        self.fail("timed out")


class BridgeTests(unittest.TestCase):
    def make_bridge(self, client):
        bridge = o.Bridge(config(), client=client)
        bridge.session.load_catalog(INSTRUMENTS)
        return bridge

    def run_async(self, coroutine):
        return asyncio.run(coroutine)

    def test_latest_window_is_proven_by_the_pricing_time(self):
        client = FakeClient([60 * i for i in range(1, 4)])
        client.prices = [{"instrument": "EUR_USD", "time": "200.0", "bids": [{"price": "1.1"}], "asks": []}]
        bridge = self.make_bridge(client)
        request = feed_protocol.parse_history_request(
            {"type": "history.request", "id": "h1", "symbol": "EUR_USD", "timeframe": "1m", "limit": 3})
        payload = json.loads(self.run_async(bridge.history_message(request)))
        self.assertEqual((payload["source"], payload["symbol"]), ("oanda", "EURUSD"))
        self.assertTrue(payload["freshness_known"])
        self.assertFalse(payload["stale"])
        self.assertEqual(payload["last_bar_time"], 180)

    def test_stream_set_reaches_the_session(self):
        bridge = self.make_bridge(FakeClient([]))

        class Socket:
            async def send(self, _message):
                return None

        self.run_async(bridge.handle(Socket(), json.dumps({"type": "stream.set", "symbols": ["EURUSD", "NOPE"]})))
        self.assertEqual(bridge.session.wanted_instruments(), ["EUR_USD"])

    def test_backfill_answers_in_chunks(self):
        now = int(time.time())
        bridge = self.make_bridge(FakeClient([now - 10]))
        messages = self.run_async(bridge.backfill_messages({"id": "b1", "symbol": "EURUSD", "since": (now - 60) * 1000}))
        self.assertEqual(messages[-1]["done"], True)
        self.assertEqual(messages[0]["symbol"], "EURUSD")
        self.assertTrue(messages[0]["ticks"])


if __name__ == "__main__":
    unittest.main()
