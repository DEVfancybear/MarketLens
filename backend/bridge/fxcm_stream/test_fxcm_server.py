import asyncio
import json
import unittest
from datetime import datetime, timezone

import numpy as np

from bridge import feed_protocol, feed_workers
from bridge.fxcm_stream import fxcm_server as f


def rates(rows):
    """ForexConnect bar array (same dtype as ForexConnect.get_history)."""
    data = np.zeros(len(rows), np.dtype([
        ("Date", "M8[ns]"),
        ("BidOpen", "f8"), ("BidHigh", "f8"), ("BidLow", "f8"), ("BidClose", "f8"),
        ("AskOpen", "f8"), ("AskHigh", "f8"), ("AskLow", "f8"), ("AskClose", "f8"),
        ("Volume", "i4"),
    ]))
    for index, (seconds, o, h, l, c, v) in enumerate(rows):
        data[index]["Date"] = np.datetime64(seconds, "s")
        data[index]["BidOpen"], data[index]["BidHigh"] = o, h
        data[index]["BidLow"], data[index]["BidClose"] = l, c
        data[index]["Volume"] = v
    return data


class ConversionTests(unittest.TestCase):
    def test_symbol_name_drops_slash_and_spaces(self):
        self.assertEqual(f.symbol_name("EUR/USD"), "EURUSD")
        self.assertEqual(f.symbol_name("USOil"), "USOIL")
        self.assertEqual(f.symbol_name("Bund "), "BUND")

    def test_epoch_seconds_reads_numpy_and_naive_utc(self):
        self.assertEqual(f.epoch_seconds(np.datetime64(1797215580, "s").astype("M8[ns]")), 1797215580)
        self.assertEqual(f.epoch_seconds(datetime(2026, 12, 14, 0, 0)), 1797206400)
        self.assertEqual(f.epoch_millis(datetime(2026, 12, 14, 0, 0, 0, 250000)), 1797206400250)

    def test_candles_use_bid_prices_sorted(self):
        candles = f.candles_from_rates(rates([(120, 2, 3, 1, 2.5, 7), (60, 1, 2, 0.5, 1.5, 4)]))
        self.assertEqual([c["time"] for c in candles], [60, 120])
        self.assertEqual(candles[1], {"time": 120, "open": 2, "high": 3, "low": 1, "close": 2.5, "volume": 7})

    def test_aggregate_three_minutes_from_one_minute(self):
        one = [
            {"time": 180, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "volume": 1},
            {"time": 240, "open": 1.5, "high": 3, "low": 1, "close": 2, "volume": 2},
            {"time": 360, "open": 2, "high": 2.5, "low": 1.8, "close": 2.2, "volume": 3},
        ]
        self.assertEqual(f.aggregate_candles(one, 180), [
            {"time": 180, "open": 1, "high": 3, "low": 0.5, "close": 2, "volume": 3},
            {"time": 360, "open": 2, "high": 2.5, "low": 1.8, "close": 2.2, "volume": 3},
        ])

    def test_ticks_after_since_newest_limit(self):
        data = np.zeros(3, np.dtype([("Date", "M8[ns]"), ("Bid", "f8"), ("Ask", "f8")]))
        for index, ms in enumerate((1000, 2000, 3000)):
            data[index]["Date"] = np.datetime64(ms, "ms")
            data[index]["Bid"], data[index]["Ask"] = 1 + index, 2 + index
        ticks = f.ticks_from_history("EURUSD", data, 1000, 1)
        self.assertEqual(len(ticks), 1)
        self.assertEqual(ticks[0]["time_msc"], 3000)
        self.assertEqual(ticks[0]["source"], "fxcm")

    def test_catalog_entry_uses_smallest_price_step(self):
        entry = f.catalog_entry({
            "instrument": "EUR/USD", "digits": 5, "point_size": 0.0001,
            "instrument_type": 1, "bid": 1.0784, "ask": 1.07854, "contract_currency": "EUR",
        })
        self.assertEqual(entry["name"], "EURUSD")
        self.assertEqual(entry["path"], "FXCM\\Forex\\EUR/USD")
        self.assertAlmostEqual(entry["point"], 0.00001)
        self.assertEqual(entry["spread"], 14)
        self.assertEqual((entry["currency_base"], entry["currency_profit"]), ("EUR", "USD"))

    def test_catalog_entry_metal_and_index(self):
        gold = f.catalog_entry({"instrument": "XAU/USD", "digits": 2, "instrument_type": 3})
        self.assertEqual(gold["path"], "FXCM\\Metals\\XAU/USD")
        index = f.catalog_entry({"instrument": "US30", "digits": 2, "instrument_type": 2, "contract_currency": "USD"})
        self.assertEqual(index["path"], "FXCM\\Indices\\US30")
        self.assertEqual(index["currency_profit"], "USD")

    def test_offer_tick_rounds_to_digits(self):
        tick = f.offer_tick({"instrument": "EUR/USD", "bid": 1.0784, "ask": 1.0785399999999998,
                             "time_msc": 1797215615000, "digits": 5})
        self.assertEqual(tick["ask"], 1.07854)
        self.assertEqual(tick["timestamp"], 1797215615)
        self.assertIsNone(f.offer_tick({"instrument": "EUR/USD", "bid": 0, "ask": 1, "time_msc": 1}))


class SessionPricingTests(unittest.TestCase):
    """ForexConnect hands back float64 prices; bars and backfill ticks leave
    rounded to the offer's digits, like the live ticks."""

    def make_session(self, history):
        session = f.FxcmSession.__new__(f.FxcmSession)
        session._lock = __import__("threading").Lock()
        session._offers = {"EURUSD": {"digits": 5}}
        session._instruments = {"EURUSD": "EUR/USD"}
        session._history = lambda *_args: history
        return session

    def test_bars_round_to_offer_digits(self):
        session = self.make_session(rates([(900, 1.08852, 1.0887200000000001, 1.08806, 1.0882599999999998, 5)]))
        candle = session.bars("EURUSD", "15m", 1, 0, 0)[0]
        self.assertEqual((candle["high"], candle["close"]), (1.08872, 1.08826))

    def test_aggregated_bars_round_to_offer_digits(self):
        session = self.make_session(rates([(60, 1.1, 1.1000000000000003, 1.1, 1.1, 1), (120, 1.1, 1.1, 1.1, 1.2000000000000002, 1)]))
        candle = session.bars("EURUSD", "3m", 1, 0, 0)[0]
        self.assertEqual((candle["high"], candle["close"]), (1.1, 1.2))

    def test_backfill_ticks_round_to_offer_digits(self):
        rows = np.zeros(1, np.dtype([("Date", "M8[ns]"), ("Bid", "f8"), ("Ask", "f8")]))
        rows[0]["Date"] = np.datetime64(2, "s")
        rows[0]["Bid"], rows[0]["Ask"] = 1.0784000000000002, 1.0785399999999998
        tick = self.make_session(rows).ticks_since("EURUSD", 1000, 10)[0]
        self.assertEqual((tick["bid"], tick["ask"]), (1.0784, 1.07854))


class Row:
    def __init__(self, instrument, offer_id, status, time_seconds=60):
        self.instrument, self.offer_id, self.subscription_status = instrument, offer_id, status
        self.bid, self.ask, self.time = 1.1, 1.2, datetime.fromtimestamp(time_seconds, timezone.utc)
        self.digits, self.point_size, self.instrument_type = 5, 0.0001, 1
        self.contract_currency, self.trading_status = "", "O"


class SubscribeAllTests(unittest.TestCase):
    """FXCM_SUBSCRIBE_ALL: disabled offers are switched on after login and
    join the catalog as their offer rows turn T."""

    def test_disabled_offer_ids_skip_subscribed_rows(self):
        rows = [Row("EUR/USD", "1", "T"), Row("CAD/JPY", "18", "D"), Row("US30", "2", "V"), Row("GALA.hk", "81005", "D")]
        self.assertEqual(f.disabled_offer_ids(rows), ["18", "81005"])

    def test_new_subscribed_offer_announces_catalog_change_once(self):
        offers, catalog_changes = [], []
        session = f.FxcmSession.__new__(f.FxcmSession)
        session._lock = __import__("threading").Lock()
        session._offers, session._instruments = {}, {}
        session._on_offer = offers.append
        session._on_catalog = lambda: catalog_changes.append(True)
        session._cfg = type("Cfg", (), {"include_shares": False})()
        session._on_offer_row(None, "18", Row("CAD/JPY", "18", "D"))
        self.assertEqual((offers, catalog_changes), ([], []))
        session._on_offer_row(None, "18", Row("CAD/JPY", "18", "T", 60))
        session._on_offer_row(None, "18", Row("CAD/JPY", "18", "T", 61))
        self.assertEqual((offers, len(catalog_changes)), (["CADJPY", "CADJPY"], 1))
        self.assertEqual(session.resolve("CAD/JPY"), "CADJPY")

    def test_logs_in_again_once_after_subscribing(self):
        # The open session never lists most newly subscribed offers; a new
        # login does. An offer FXCM keeps refusing must not loop logins.
        threading = __import__("threading")
        session = f.FxcmSession.__new__(f.FxcmSession)
        session._cfg = type("Cfg", (), {"subscribe_all": True, "reconnect_min_seconds": 0.01,
                                          "reconnect_max_seconds": 0.01})()
        session._stop, session._lost, session._connected = threading.Event(), threading.Event(), threading.Event()
        session._reloaded_after_subscribe = False
        session._on_state = lambda _connected: None
        session.last_error = ""
        logins = []
        session._login = lambda: logins.append(True)
        session._logout = lambda: None

        def subscribe():
            if len(logins) >= 2:
                session._stop.set()
            return True

        session._subscribe_disabled_offers = subscribe
        session.run_forever()
        self.assertEqual(len(logins), 2)

    def test_share_cfds_stay_out_of_the_catalog_unless_included(self):
        session = f.FxcmSession.__new__(f.FxcmSession)
        session._lock = __import__("threading").Lock()
        session._offers, session._instruments = {}, {}
        session._on_offer, session._on_catalog = (lambda _name: None), None
        share = Row("GOOG.us", "4001", "T")
        share.instrument_type = f.SHARE_INSTRUMENT_TYPE
        session._cfg = type("Cfg", (), {"include_shares": False})()
        session._on_offer_row(None, "", Row("EUR/USD", "1", "T"))
        session._on_offer_row(None, "", share)
        self.assertEqual([item["name"] for item in session.catalog()], ["EURUSD"])
        self.assertEqual(session.resolve("GOOG.us"), "")
        session._cfg = type("Cfg", (), {"include_shares": True})()
        session._on_offer_row(None, "", share)
        self.assertEqual([item["name"] for item in session.catalog()], ["EURUSD", "GOOG.US"])

    def test_catalog_resends_after_new_offers_settle(self):
        bridge = f.Bridge.__new__(f.Bridge)
        bridge._dirty_lock = __import__("threading").Lock()
        bridge._catalog_changed_at = 0.0
        self.assertFalse(bridge.take_settled_catalog_change(100.0))
        bridge._catalog_changed_at = 100.0
        self.assertFalse(bridge.take_settled_catalog_change(100.0 + f.CATALOG_SETTLE_SECONDS / 2))
        self.assertTrue(bridge.take_settled_catalog_change(100.0 + f.CATALOG_SETTLE_SECONDS))
        self.assertFalse(bridge.take_settled_catalog_change(200.0))

    def test_subscribe_all_defaults_on_and_can_be_turned_off(self):
        import os
        keys = {"FXCM_USERNAME": "u", "FXCM_PASSWORD": "p"}
        saved = {key: os.environ.get(key) for key in list(keys) + ["FXCM_SUBSCRIBE_ALL", "FXCM_HISTORY_WORKERS"]}
        original = f.default_env_files
        f.default_env_files = lambda: []
        try:
            os.environ.update(keys)
            os.environ.pop("FXCM_SUBSCRIBE_ALL", None)
            self.assertTrue(f.Config.from_env().subscribe_all)
            self.assertFalse(f.Config.from_env().include_shares)
            self.assertEqual(f.Config.from_env().history_workers, 4)
            os.environ["FXCM_HISTORY_WORKERS"] = "20"
            self.assertEqual(f.Config.from_env().history_workers, 8)
            os.environ.pop("FXCM_HISTORY_WORKERS")
            os.environ["FXCM_SUBSCRIBE_ALL"] = "false"
            self.assertFalse(f.Config.from_env().subscribe_all)
        finally:
            f.default_env_files = original
            for key, value in saved.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value

    def test_off_main_thread_request_warning_is_filtered(self):
        noisy = __import__("logging").LogRecord("root", 30, "", 0, "Calling the send_request method is not from the main thread. x", None, None)
        other = __import__("logging").LogRecord("root", 30, "", 0, "FXCM subscription refused", None, None)
        log_filter = f.OffMainThreadRequestFilter()
        self.assertEqual((log_filter.filter(noisy), log_filter.filter(other)), (False, True))


class FakeSession:
    def __init__(self, bars):
        self._bars = bars
        self.calls = []
        self.history_workers = feed_workers.PriorityWorkerPool(1, "fake-history")
        self.tick_seconds = 0

    def resolve(self, symbol):
        name = f.symbol_name(symbol)
        return name if name == "EURUSD" else ""

    def bars(self, name, timeframe, limit, before, around):
        self.calls.append((name, timeframe, limit, before, around))
        return list(self._bars)

    def tick_time(self, _name):
        return self.tick_seconds

    def tick(self, _name):
        return None

    def catalog(self):
        return [{"name": "EURUSD"}]


class BridgeHistoryTests(unittest.TestCase):
    def make_bridge(self, bars):
        bridge = f.Bridge.__new__(f.Bridge)
        bridge.session = FakeSession(bars)
        bridge.stream = set()
        bridge.cfg = None
        return bridge

    def answer(self, bridge, **message):
        request = feed_protocol.parse_history_request(dict({"type": "history.request", "id": "h1"}, **message))
        return json.loads(asyncio.get_event_loop().run_until_complete(bridge.history_message(request)))

    def test_latest_window_proves_freshness_against_offer_time(self):
        bars = [{"time": 60 * i, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1} for i in range(1, 4)]
        bridge = self.make_bridge(bars)
        bridge.session.tick_seconds = 200
        payload = self.answer(bridge, symbol="EUR/USD", timeframe="1m", limit=3)
        self.assertEqual(payload["symbol"], "EURUSD")
        self.assertEqual(payload["source"], "fxcm")
        self.assertTrue(payload["freshness_known"])
        self.assertFalse(payload["stale"])
        self.assertEqual(payload["last_bar_time"], 180)

        bridge.session.tick_seconds = 400
        stale = self.answer(bridge, symbol="EURUSD", timeframe="1m", limit=3, refresh=True)
        self.assertTrue(stale["stale"])
        self.assertTrue(stale["refresh_exhausted"])

    def test_before_page_trims_probe_bar(self):
        bars = [{"time": 60 * i, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1} for i in range(1, 5)]
        bridge = self.make_bridge(bars)
        payload = self.answer(bridge, symbol="EURUSD", timeframe="1m", limit=3, before=300)
        self.assertEqual([c["time"] for c in payload["candles"]], [120, 180, 240])
        self.assertTrue(payload["has_more"])
        self.assertNotIn("freshness_known", payload)

    def test_errors_are_answered(self):
        bridge = self.make_bridge([])
        self.assertEqual(self.answer(bridge, symbol="EURUSD", timeframe="2m")["error"], "unsupported timeframe: 2m")
        self.assertEqual(
            self.answer(bridge, symbol="EURUSD", timeframe="1m", before=5, around=6)["error"],
            "before and around cannot be used together",
        )

    def test_around_resolves_first_bar_at_target(self):
        bars = [{"time": t, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1} for t in (60, 120, 300)]
        payload = self.answer(self.make_bridge(bars), symbol="EURUSD", timeframe="1m", limit=3, around=200)
        self.assertEqual(payload["requested_time"], 200)
        self.assertEqual(payload["resolved_time"], 300)


class EnvFileTests(unittest.TestCase):
    def test_env_file_does_not_override_process_environment(self):
        import os
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / ".env"
            path.write_text("# c\nFXCM_TEST_A='one'\nexport FXCM_TEST_B=two\nFXCM_TEST_C=three\n", encoding="utf-8")
            os.environ["FXCM_TEST_C"] = "kept"
            try:
                f.load_env_files([path, Path(folder) / "missing"])
                self.assertEqual(os.environ["FXCM_TEST_A"], "one")
                self.assertEqual(os.environ["FXCM_TEST_B"], "two")
                self.assertEqual(os.environ["FXCM_TEST_C"], "kept")
            finally:
                for key in ("FXCM_TEST_A", "FXCM_TEST_B", "FXCM_TEST_C"):
                    os.environ.pop(key, None)


if __name__ == "__main__":
    unittest.main()
