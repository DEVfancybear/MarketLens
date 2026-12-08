"""Offline unit tests for the vendored tv-live package.

No network: every WebSocket is replaced by a scripted fake. Run from backend/:

    python -m unittest bridge.tv_stream.test_tv_stream -v
"""

import json
import unittest
from unittest import mock

from bridge.tv_stream.replay import ReplayEngine
from bridge.tv_stream.stream import TvLiveStream


def frame(payload: str) -> str:
    return f"~m~{len(payload)}~m~{payload}"


def msg(m: str, p) -> str:
    return frame(json.dumps({"m": m, "p": p}, separators=(",", ":")))


def timescale(bars) -> str:
    return msg("timescale_update", ["cs_x", {"s1": {"s": [{"i": i, "v": v} for i, v in enumerate(bars)]}}])


class FakeWS:
    """Returns scripted chunks from recv(); records everything sent."""

    def __init__(self, chunks):
        self.chunks = list(chunks)
        self.sent = []
        self.recv_calls = 0
        self.closed = False
        self.connected = True

    def send(self, data):
        self.sent.append(data)

    def recv(self):
        self.recv_calls += 1
        if not self.chunks:
            raise AssertionError("recv() called after the scripted stream ended")
        return self.chunks.pop(0)

    def settimeout(self, _):
        pass

    def close(self):
        self.closed = True
        self.connected = False


BARS = [
    [1796700000.0, 1.0, 1.1, 0.9, 1.05, 10.0],
    [1796700060.0, 1.05, 1.2, 1.0, 1.15, 11.0],
    [1796700120.0, 1.15, 1.16, 1.1, 1.12, 12.0],
]


class HeartbeatTest(unittest.TestCase):
    def test_echoes_only_the_heartbeat_frame_from_a_mixed_chunk(self):
        s = TvLiveStream("BINANCE:BTCUSDT", "1m")
        s.ws = FakeWS([])
        data = msg("qsd", ["qs_x", {"n": "BINANCE:BTCUSDT", "s": "ok", "v": {"lp": 1.0}}])
        s._echo_heartbeats("~m~4~m~~h~2" + data)
        self.assertEqual(s.ws.sent, ["~m~4~m~~h~2"])

    def test_echoes_multi_digit_heartbeats_and_ignores_plain_data(self):
        s = TvLiveStream("FX:EURUSD", "1m")
        s.ws = FakeWS([])
        s._echo_heartbeats("~m~5~m~~h~12")
        s._echo_heartbeats(timescale(BARS))
        self.assertEqual(s.ws.sent, ["~m~5~m~~h~12"])

    def test_start_echoes_heartbeat_and_still_parses_data_in_same_chunk(self):
        s = TvLiveStream("FX:EURUSD", "1m")
        candles = []
        s.on_candle = lambda bar, _history: candles.append(bar)
        chunks = ["~m~4~m~~h~1" + timescale(BARS)]
        fake = FakeWS(chunks)

        def stop_after_chunks():
            chunk = FakeWS.recv(fake)
            if not fake.chunks:
                s._running = False  # last scripted chunk: let start() return
            return chunk

        fake.recv = stop_after_chunks
        with mock.patch("bridge.tv_stream.stream.create_connection", return_value=fake):
            s.start()
        self.assertIn("~m~4~m~~h~1", fake.sent)
        self.assertFalse(any(x == "2" for x in fake.sent), "legacy Socket.IO ping must not be sent")
        self.assertEqual([c["close"] for c in candles], [1.05, 1.15])


class ParseTest(unittest.TestCase):
    def test_emits_closed_bars_and_keeps_forming_bar_open(self):
        s = TvLiveStream("FX:EURUSD", "1m")
        candles = []
        s.on_candle = lambda bar, _history: candles.append(bar)
        s._parse(timescale(BARS))
        self.assertEqual([c["close"] for c in candles], [1.05, 1.15])
        self.assertEqual(s._current_bar[0], BARS[2][0])
        self.assertEqual(s.bar_count, 2)

    def test_duplicate_bars_are_not_emitted_twice(self):
        s = TvLiveStream("FX:EURUSD", "1m")
        candles = []
        s.on_candle = lambda bar, _history: candles.append(bar)
        s._parse(timescale(BARS))
        s._parse(timescale(BARS))
        self.assertEqual(len(candles), 2)


class ReplayLoaderTest(unittest.TestCase):
    def load(self, chunks):
        fake = FakeWS(chunks)
        eng = ReplayEngine("FX:EURUSD", "1m")
        with mock.patch("websocket.create_connection", return_value=fake):
            eng.load_from_websocket(n_bars=3)
        return eng, fake

    def test_stops_reading_at_series_completed(self):
        eng, fake = self.load([
            msg("series_loading", ["cs_x", "s1", "s1"]),
            timescale(BARS),
            msg("series_completed", ["cs_x", "s1", "streaming", "s1"]),
            # Anything after series_completed must not be read: FakeWS would
            # raise AssertionError if recv() were called a fourth time.
        ])
        self.assertEqual(len(eng.bars), 3)
        self.assertEqual(fake.recv_calls, 3)
        self.assertTrue(fake.closed)

    def test_stops_on_symbol_error_without_bars(self):
        eng, fake = self.load([
            msg("symbol_error", ["cs_x", "symbol_1", "invalid symbol"]),
        ])
        self.assertEqual(eng.bars, [])
        self.assertEqual(fake.recv_calls, 1)

    def test_bars_are_sorted_and_deduplicated(self):
        eng, _ = self.load([
            timescale([BARS[2], BARS[0]]),
            timescale([BARS[1], BARS[0]]),
            msg("series_completed", ["cs_x", "s1", "streaming", "s1"]),
        ])
        self.assertEqual([b["close"] for b in eng.bars], [1.05, 1.15, 1.12])


if __name__ == "__main__":
    unittest.main()
