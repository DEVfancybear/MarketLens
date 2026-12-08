"""Silnik streamu danych z TradingView przez WebSocket.

Bezposrednie polaczenie z data.tradingview.com — ten sam protokol
co strona tradingview.com w przegladarce. Nie wymaga Desktop app.
"""

import json
import re
import random
import string
import time
import datetime
import threading
import pandas as pd
from websocket import create_connection

WS_URL = "wss://data.tradingview.com/socket.io/websocket?from=chart%2F&date="
WS_HEADERS = {"Origin": "https://www.tradingview.com"}

INTERVAL_MAP = {
    "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30",
    "45m": "45", "1h": "60", "2h": "120", "3h": "180", "4h": "240",
    "1d": "D", "1w": "W", "1M": "M",
}


class TvLiveStream:
    """Strumien danych swiecowych z TradingView.

    Uzycie:
        stream = TvLiveStream("FX:EURUSD", "5m")
        stream.on_candle = lambda bar, indicators: print(bar)
        stream.start()
    """

    def __init__(self, symbol: str, interval: str = "5m"):
        self.symbol = symbol.upper()
        self.interval_code = INTERVAL_MAP.get(interval, interval)
        self.ws = None
        self._seen_bars = set()
        self._current_bar = None
        self._bars_history = []
        self._last_known_ts = 0  # ostatni timestamp przed reconnectem
        self._running = False

        self.on_candle = None
        self.on_connect = None
        self.on_disconnect = None
        self.on_error = None

    # ─── WebSocket protocol ────────────────────────────────────

    def _generate_session(self, prefix):
        return prefix + "_" + "".join(
            random.choice(string.ascii_lowercase + string.digits) for _ in range(12))

    def _prepend_header(self, st):
        return f"~m~{len(st)}~m~{st}"

    def _send_message(self, func, args):
        msg = self._prepend_header(
            json.dumps({"m": func, "p": args}, separators=(",", ":")))
        self.ws.send(msg)

    # ─── Connection ────────────────────────────────────────────

    def _connect_and_subscribe(self, n_bars: int = 500):
        self.ws = create_connection(WS_URL, headers=WS_HEADERS, timeout=30)
        self._current_bar = None

        cs = self._generate_session("cs")
        self._send_message("set_auth_token", ["unauthorized_user_token"])
        self._send_message("chart_create_session", [cs, ""])
        self._send_message("resolve_symbol", [
            cs, "symbol_1",
            f'={{"symbol":"{self.symbol}"}}'
        ])
        self._send_message("create_series", [
            cs, "s1", "s1", "symbol_1", self.interval_code, n_bars
        ])

        if self.on_connect:
            self.on_connect(self.symbol, self.interval_code)

    def _echo_heartbeats(self, raw_chunk: str):
        """Odsyla serwerowi kazdy heartbeat ~h~N, ktory przyszedl w paczce.

        Serwer TV wysyla ~m~4~m~~h~N co ~10s i zrywa polaczenie, jesli klient
        go nie odesle. Heartbeat moze przyjsc w jednej paczce razem z danymi,
        dlatego odsylamy tylko sama ramke ~h~N (odeslanie calej paczki
        powoduje critical_error), a reszta paczki jest dalej parsowana.
        """
        for hb in re.findall(r'~m~\d+~m~(~h~\d+)', raw_chunk):
            self.ws.send(self._prepend_header(hb))

    # ─── Parsing ───────────────────────────────────────────────

    def _parse(self, raw_chunk: str):
        messages = re.findall(r'~m~\d+~m~({.+?})(?=~m~\d+~m~|$)', raw_chunk, re.DOTALL)
        for msg in messages:
            try:
                jm = json.loads(msg)
                if jm.get('m') != 'timescale_update':
                    continue
                sd = jm.get('p', [{}, {}])[1]
                if not sd or 's1' not in sd:
                    continue
                for item in sd['s1'].get('s', []):
                    if 'v' in item and len(item['v']) == 6:
                        self._process_bar(*item['v'])
            except (json.JSONDecodeError, KeyError, IndexError):
                continue

    def _process_bar(self, ts, o, h, l, c, v):
        if ts in self._seen_bars:
            return

        if self._current_bar and self._current_bar[0] != ts:
            prev_ts, prev_o, prev_h, prev_l, prev_c, prev_v = self._current_bar
            prev_dt = datetime.datetime.fromtimestamp(prev_ts)

            # Skip bars older than last known (prevents replay on reconnect)
            if prev_ts <= self._last_known_ts:
                self._seen_bars.add(prev_ts)
                self._current_bar = (ts, o, h, l, c, v)
                return

            bar = {
                'time': prev_dt,
                'open': prev_o, 'high': prev_h, 'low': prev_l,
                'close': prev_c, 'volume': prev_v,
                'symbol': self.symbol,
            }
            self._bars_history.append(bar)
            self._seen_bars.add(prev_ts)

            if self.on_candle:
                self.on_candle(bar, self._bars_history)

        self._current_bar = (ts, o, h, l, c, v)

    # ─── Public API ────────────────────────────────────────────

    def start(self, blocking: bool = True):
        """Uruchamia stream."""
        self._running = True
        try:
            self._connect_and_subscribe()

            while self._running:
                try:
                    raw = self.ws.recv()
                    self._echo_heartbeats(raw)
                    self._parse(raw)
                except Exception as e:
                    if self.on_disconnect:
                        self.on_disconnect(str(e))
                    if self._running:
                        # Zapisz ostatni znany timestamp przed reconnectem
                        if self._bars_history:
                            self._last_known_ts = self._bars_history[-1]['time'].timestamp()
                        time.sleep(3)
                        if len(self._seen_bars) > 100:
                            self._seen_bars = set(sorted(self._seen_bars)[-100:])
                        self._connect_and_subscribe()

        except KeyboardInterrupt:
            self.stop()
        except Exception as e:
            if self.on_error:
                self.on_error(str(e))
        finally:
            self.stop()

    def stop(self):
        """Zatrzymuje stream."""
        self._running = False
        if self.ws:
            try:
                self.ws.close()
            except Exception:
                pass

    def start_in_thread(self) -> threading.Thread:
        """Uruchamia stream w osobnym watku (nieblokujaco)."""
        t = threading.Thread(target=self.start, kwargs={"blocking": True}, daemon=True)
        t.start()
        return t

    @property
    def df(self) -> pd.DataFrame:
        """Zwraca DataFrame ze wszystkimi dotychczasowymi swiecami."""
        if not self._bars_history:
            return pd.DataFrame()
        return pd.DataFrame(self._bars_history)

    @property
    def last_candle(self) -> dict | None:
        """Zwraca ostatnia zamknieta swiece."""
        if self._bars_history:
            return self._bars_history[-1]
        return None

    @property
    def bar_count(self) -> int:
        """Liczba dotychczasowych zamknietych swiec."""
        return len(self._bars_history)
