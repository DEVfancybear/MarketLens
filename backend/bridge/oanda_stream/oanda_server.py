#!/usr/bin/env python3
"""OANDA market-data sidecar.

Reads OANDA's v20 REST API and pricing stream with the account's API token
(fxTrade Practice works) and serves the shared broker bridge protocol
(``bridge/feed_protocol.py`` through ``bridge/feed_server.py``) on a loopback
WebSocket. The Go API consumes it with the same service as MT5 and FXCM
(``internal/brokerfeed``) under ``/api/v1/oanda``, so OANDA gets the same
caches, coverage, freshness proofs and tick backfill, and the token never
leaves the server.

Prices are bid prices (MT5 and FXCM charts and every feed's alert ticks are
bid-based). Daily candles keep OANDA's trading day (17:00 New York), as
TradingView's OANDA charts; weeks start at that hour on Sunday. The sidecar only
reads prices; it never sends an order. Standard library only, besides the
``websockets`` server the MT5 sidecar already installs.
"""

from __future__ import annotations

import http.client
import json
import logging
import os
import socket
import ssl
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Tuple
from urllib.parse import quote, urlencode, urlsplit

if __package__ in (None, ""):
    # Run as a script (python bridge/oanda_stream/oanda_server.py).
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from bridge import feed_protocol, feed_server, feed_workers  # noqa: E402
from bridge.feed_protocol import env_bool, parse_symbols  # noqa: E402

LOG = logging.getLogger("oanda-stream")
SOURCE = "oanda"

PRACTICE_REST_URL = "https://api-fxpractice.oanda.com"
PRACTICE_STREAM_URL = "https://stream-fxpractice.oanda.com"
LIVE_REST_URL = "https://api-fxtrade.oanda.com"
LIVE_STREAM_URL = "https://stream-fxtrade.oanda.com"

# App timeframe -> OANDA candlestick granularity.
OANDA_GRANULARITIES: Dict[str, str] = {
    "1m": "M1",
    "5m": "M5",
    "15m": "M15",
    "30m": "M30",
    "1H": "H1",
    "2H": "H2",
    "4H": "H4",
    "1D": "D",
    "1W": "W",
    "1M": "M",
}
# OANDA has no 3-minute candles (M2 and M4 only): they are built from M1.
AGGREGATED_TIMEFRAMES: Dict[str, Tuple[str, int]] = {"3m": ("1m", 3)}
SUPPORTED_TIMEFRAMES = tuple(OANDA_GRANULARITIES) + tuple(AGGREGATED_TIMEFRAMES)
# Candle alignment: OANDA's trading day ends at 17:00 New York.
CANDLE_ALIGNMENT = {"dailyAlignment": "17", "alignmentTimezone": "America/New_York", "weeklyAlignment": "Sunday"}

# OANDA's largest `count` per candles request.
MAX_CANDLE_COUNT = 5000
# Tick backfill reads 5-second candles (OANDA has no tick history).
BACKFILL_GRANULARITY = "S5"
BACKFILL_BAR_SECONDS = 5
# A quote older than this (by arrival) is re-read for a freshness proof.
QUOTE_PROOF_MAX_AGE_SECONDS = 30.0
# The pricing stream sends a heartbeat every 5 s; a silent stream is dead.
STREAM_READ_TIMEOUT_SECONDS = 20.0
# A stream-set change waits this long for more changes before reconnecting,
# and stream connections are at least this far apart (OANDA limits new
# connections per second).
STREAM_RESTART_DEBOUNCE_SECONDS = 1.0
CATALOG_REFRESH_SECONDS = 6 * 3600.0
METAL_CODES = {"XAU", "XAG", "XPT", "XPD", "XCU"}
# OANDA ASSET_CLASS tags -> catalog folder (feeds the browser's asset class).
ASSET_CLASS_FOLDERS = {
    "CURRENCY": "Forex",
    "METAL": "Metals",
    "INDEX": "Indices",
    "COMMODITY": "Commodities",
    "BOND": "Bonds",
    "CRYPTOCURRENCY": "Crypto",
}


@dataclass(frozen=True)
class Config:
    token: str
    account_id: str
    rest_url: str
    stream_url: str
    host: str
    port: int
    symbols: Tuple[str, ...]
    reconnect_min_seconds: float
    reconnect_max_seconds: float
    history_workers: int = 4

    @classmethod
    def from_env(cls) -> "Config":
        load_env_files(default_env_files())
        token = os.getenv("OANDA_API_KEY", "").strip()
        account_id = os.getenv("OANDA_ACCOUNT_ID", "").strip()
        if not token or not account_id:
            raise ValueError("OANDA_API_KEY and OANDA_ACCOUNT_ID are required")
        practice = env_bool("OANDA_PRACTICE", True)
        config = cls(
            token=token,
            account_id=account_id,
            rest_url=os.getenv("OANDA_REST_URL", "").strip() or (PRACTICE_REST_URL if practice else LIVE_REST_URL),
            stream_url=os.getenv("OANDA_STREAM_URL", "").strip()
            or (PRACTICE_STREAM_URL if practice else LIVE_STREAM_URL),
            host=os.getenv("OANDA_STREAM_HOST", "localhost").strip(),
            port=int(os.getenv("OANDA_STREAM_PORT", "8767")),
            symbols=parse_symbols(os.getenv("OANDA_SYMBOLS", "")),
            reconnect_min_seconds=max(float(os.getenv("OANDA_RECONNECT_MIN_SECONDS", "1")), 0.5),
            reconnect_max_seconds=max(float(os.getenv("OANDA_RECONNECT_MAX_SECONDS", "60")), 1.0),
            history_workers=min(max(int(os.getenv("OANDA_HISTORY_WORKERS", "4")), 1), 8),
        )
        feed_protocol.require_loopback(config.host, "OANDA_STREAM_HOST")
        return config


default_env_files = feed_server.default_env_files
load_env_files = feed_server.load_env_files


# ---------------------------------------------------------------------------
# Pure conversions (unit tested without the network)
# ---------------------------------------------------------------------------


def symbol_name(instrument: str) -> str:
    """OANDA instrument ("EUR_USD", "US30_USD") -> bridge symbol ("EURUSD",
    "US30USD"), as TradingView names OANDA symbols."""
    return "".join(str(instrument).split()).replace("_", "").replace("/", "").upper()


def unix_seconds(raw: Any) -> float:
    """OANDA's UNIX datetime ("1700000000.123456789") in seconds; 0 if invalid."""
    try:
        return float(str(raw).strip())
    except (TypeError, ValueError):
        return 0.0


def price(raw: Any) -> float:
    try:
        value = float(str(raw).strip())
    except (TypeError, ValueError):
        return 0.0
    return value if value == value and value not in (float("inf"), float("-inf")) else 0.0


def catalog_entry(item: Dict[str, Any]) -> Dict[str, Any]:
    """An OANDA instrument -> catalog item (marketfeed.Symbol fields)."""
    instrument = str(item.get("name") or "")
    base, _, quote_currency = instrument.upper().partition("_")
    kind = str(item.get("type") or "").upper()
    asset_class = ""
    for tag in item.get("tags") or []:
        if str(tag.get("type") or "").upper() == "ASSET_CLASS":
            asset_class = str(tag.get("name") or "").upper()
            break
    if kind == "CURRENCY":
        folder = "Forex"
    elif kind == "METAL" or base in METAL_CODES:
        folder = "Metals"
    else:
        folder = ASSET_CLASS_FOLDERS.get(asset_class, "CFDs")
    display = str(item.get("displayName") or instrument.replace("_", "/"))
    digits = max(int(item.get("displayPrecision") or 0), 0)
    pair = folder in ("Forex", "Metals", "Crypto")
    # CFDs are quoted in their contract currency (US30_USD: USD), which the
    # browser must not read as a currency pair.
    contract = quote_currency or base
    return {
        "name": symbol_name(instrument),
        "path": "OANDA\\" + folder + "\\" + display,
        "description": display,
        "visible": True,
        "digits": digits,
        "point": 10.0 ** -digits if digits > 0 else 1.0,
        "spread": 0,
        # MT5 SYMBOL_TRADE_MODE_FULL; the bridge itself never trades.
        "trade_mode": 4,
        "currency_base": base if pair else contract,
        "currency_profit": quote_currency or contract,
        "currency_margin": base if pair else contract,
    }


def candles_from_oanda(rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """OANDA candlesticks (bid OHLC + tick volume) -> bridge candles, sorted."""
    candles: List[Dict[str, Any]] = []
    for row in rows or []:
        bid = row.get("bid") or {}
        at = int(unix_seconds(row.get("time")))
        values = [price(bid.get(key)) for key in ("o", "h", "l", "c")]
        if at <= 0 or min(values) <= 0:
            continue
        candles.append({
            "time": at,
            "open": values[0],
            "high": values[1],
            "low": values[2],
            "close": values[3],
            "volume": float(row.get("volume") or 0),
        })
    candles.sort(key=lambda candle: candle["time"])
    return candles


def merge_candles(*groups: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    by_time: Dict[int, Dict[str, Any]] = {}
    for group in groups:
        for candle in group:
            by_time[int(candle["time"])] = candle
    return [by_time[key] for key in sorted(by_time)]


def quote_from_price(message: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """A PRICE message (stream or pricing endpoint) -> {bid, ask, time_msc}."""
    bids = message.get("bids") or []
    asks = message.get("asks") or []
    bid = price(bids[0].get("price")) if bids else price(message.get("closeoutBid"))
    ask = price(asks[0].get("price")) if asks else price(message.get("closeoutAsk"))
    time_msc = int(round(unix_seconds(message.get("time")) * 1000))
    if bid <= 0 or time_msc <= 0:
        return None
    return {"bid": bid, "ask": ask if ask > 0 else bid, "time_msc": time_msc}


def backfill_ticks(name: str, rows: Iterable[Dict[str, Any]], since_ms: int, limit: int,
                   digits: int) -> List[Dict[str, Any]]:
    """5-second bid/ask candles -> ticks strictly after `since_ms`.

    OANDA keeps no tick history. Each 5-second candle's open, extreme prices
    and close are replayed in the order a bar most often trades them (open,
    the extreme against the bar's direction, the other extreme, close), so an
    alert level crossed inside the gap is crossed by the replay too.
    """
    ticks: List[Dict[str, Any]] = []
    previous = None
    for row in rows or []:
        bid, ask = row.get("bid") or {}, row.get("ask") or {}
        start_ms = int(round(unix_seconds(row.get("time")) * 1000))
        bids = [price(bid.get(key)) for key in ("o", "h", "l", "c")]
        asks = [price(ask.get(key)) for key in ("o", "h", "l", "c")]
        if start_ms <= 0 or min(bids) <= 0:
            continue
        rising = bids[3] >= bids[0]
        order = (0, 2, 1, 3) if rising else (0, 1, 2, 3)
        step = BACKFILL_BAR_SECONDS * 1000 // 4
        for slot, index in enumerate(order):
            time_msc = start_ms + slot * step
            if time_msc <= since_ms or bids[index] == previous:
                continue
            previous = bids[index]
            ask_price = asks[index] if asks[index] > 0 else bids[index]
            ticks.append(feed_protocol.tick_payload(SOURCE, name, bids[index], ask_price, time_msc))
    ticks.sort(key=lambda tick: tick["time_msc"])
    if limit > 0 and len(ticks) > limit:
        ticks = ticks[-limit:]
    return round_prices(ticks, digits, TICK_PRICES)


aggregate_candles = feed_server.aggregate_candles
round_prices = feed_server.round_prices
CANDLE_PRICES = feed_server.CANDLE_PRICES
TICK_PRICES = feed_server.TICK_PRICES


# ---------------------------------------------------------------------------
# OANDA v20 HTTP
# ---------------------------------------------------------------------------


class OandaError(RuntimeError):
    pass


class OandaClient:
    """Blocking v20 REST calls. Bounded by the session's worker pool; while
    OANDA answers 429 every call fails fast instead of piling up."""

    def __init__(self, cfg: Config, timeout: float = 20.0) -> None:
        self._cfg = cfg
        self._timeout = timeout
        self._lock = threading.Lock()
        self._blocked_until = 0.0

    def headers(self) -> Dict[str, str]:
        return {
            "Authorization": "Bearer " + self._cfg.token,
            "Accept-Datetime-Format": "UNIX",
            "Accept": "application/json",
            "Connection": "close",
        }

    def get(self, path: str, query: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        with self._lock:
            blocked = self._blocked_until - time.monotonic()
        if blocked > 0:
            raise OandaError("OANDA asked to back off for %.0fs (rate limit)" % blocked)
        url = urlsplit(self._cfg.rest_url)
        target = path + ("?" + urlencode(query) if query else "")
        connection = open_connection(url, self._timeout)
        try:
            connection.request("GET", target, headers=self.headers())
            response = connection.getresponse()
            body = response.read()
        except (OSError, http.client.HTTPException) as exc:
            raise OandaError("OANDA %s: %s" % (path, exc)) from exc
        finally:
            connection.close()
        if response.status == 429:
            wait = retry_after(response.getheader("Retry-After"))
            with self._lock:
                self._blocked_until = max(self._blocked_until, time.monotonic() + wait)
            raise OandaError("OANDA asked to back off (HTTP 429)")
        if response.status != 200:
            raise OandaError("OANDA %s: HTTP %d %s" % (path, response.status, error_message(body)))
        return json.loads(body.decode("utf-8"))

    def instruments(self) -> List[Dict[str, Any]]:
        body = self.get("/v3/accounts/" + quote(self._cfg.account_id, safe="") + "/instruments")
        return list(body.get("instruments") or [])

    def candles(self, instrument: str, granularity: str, count: int = 0, start: float = 0,
                end: float = 0, price_component: str = "B") -> List[Dict[str, Any]]:
        """Raw candlesticks. `count` goes with at most one of start/end
        (OANDA refuses all three); `start` is inclusive."""
        query: Dict[str, Any] = {"price": price_component, "granularity": granularity}
        query.update(CANDLE_ALIGNMENT)
        if count > 0 and not (start > 0 and end > 0):
            query["count"] = min(count, MAX_CANDLE_COUNT)
        if start > 0:
            query["from"] = "%.3f" % start
        if end > 0:
            query["to"] = "%.3f" % end
        body = self.get("/v3/instruments/" + quote(instrument, safe="") + "/candles", query)
        return list(body.get("candles") or [])

    def pricing(self, instruments: List[str]) -> List[Dict[str, Any]]:
        if not instruments:
            return []
        body = self.get(
            "/v3/accounts/" + quote(self._cfg.account_id, safe="") + "/pricing",
            {"instruments": ",".join(instruments)},
        )
        return list(body.get("prices") or [])


def open_connection(url: Any, timeout: float) -> http.client.HTTPConnection:
    if url.scheme == "https":
        return http.client.HTTPSConnection(url.hostname, url.port or 443, timeout=timeout,
                                           context=ssl.create_default_context())
    return http.client.HTTPConnection(url.hostname, url.port or 80, timeout=timeout)


def retry_after(raw: Optional[str]) -> float:
    try:
        seconds = float(raw or "")
    except ValueError:
        return 10.0
    return seconds if seconds > 0 else 10.0


def error_message(body: bytes) -> str:
    try:
        return str(json.loads(body.decode("utf-8")).get("errorMessage") or "")[:200]
    except (ValueError, AttributeError, UnicodeDecodeError):
        return body[:200].decode("utf-8", "replace").strip()


# ---------------------------------------------------------------------------
# Session
# ---------------------------------------------------------------------------


class OandaSession:
    """Catalog, quotes (pricing stream) and price history of one OANDA account.

    The catalog thread (`run_forever`) loads the instruments and keeps one
    pricing stream for the bridge's stream set, reconnecting it when the set
    changes. History and quote reads run on the shared priority worker pool.
    """

    def __init__(self, cfg: Config, on_quote: Callable[[str], None], on_state: Callable[[bool], None],
                 client: Optional[OandaClient] = None) -> None:
        self._cfg = cfg
        self._on_quote = on_quote
        self._on_state = on_state
        self.client = client or OandaClient(cfg)
        self._lock = threading.Lock()
        self._items: Dict[str, Dict[str, Any]] = {}
        self._instruments: Dict[str, str] = {}
        self._digits: Dict[str, int] = {}
        # name -> {bid, ask, time_msc, received}
        self._quotes: Dict[str, Dict[str, Any]] = {}
        self._wanted: Set[str] = set()
        self._wanted_changed = threading.Event()
        self._stop = threading.Event()
        self._connected = threading.Event()
        self._stream_socket: Optional[socket.socket] = None
        self.history_workers = feed_workers.PriorityWorkerPool(cfg.history_workers, "oanda-history")
        self.last_error = ""

    # -- state ------------------------------------------------------------

    @property
    def connected(self) -> bool:
        return self._connected.is_set()

    def catalog(self) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._items.values())
        return sorted((catalog_entry(item) for item in items), key=lambda entry: entry["name"])

    def load_catalog(self, items: List[Dict[str, Any]]) -> None:
        by_name: Dict[str, Dict[str, Any]] = {}
        for item in items:
            instrument = str(item.get("name") or "")
            if instrument:
                by_name[symbol_name(instrument)] = item
        with self._lock:
            self._items = by_name
            self._instruments = {name: str(item["name"]) for name, item in by_name.items()}
            self._digits = {name: max(int(item.get("displayPrecision") or 0), 0) for name, item in by_name.items()}

    def resolve(self, symbol: str) -> str:
        name = symbol_name(symbol)
        with self._lock:
            return name if name in self._instruments else ""

    def instrument(self, name: str) -> str:
        with self._lock:
            return self._instruments.get(name, "")

    def digits(self, name: str) -> int:
        with self._lock:
            return self._digits.get(name, 0)

    def tick(self, name: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            current = self._quotes.get(name)
            digits = self._digits.get(name, 0)
        if current is None:
            return None
        tick = feed_protocol.tick_payload(SOURCE, name, current["bid"], current["ask"], current["time_msc"])
        return round_prices([tick], digits, TICK_PRICES)[0]

    def store_quote(self, name: str, quote_value: Dict[str, Any]) -> bool:
        """Keep the newest quote; True when it changed."""
        with self._lock:
            current = self._quotes.get(name)
            if current is not None and quote_value["time_msc"] < current["time_msc"]:
                return False
            changed = current is None or (current["bid"], current["ask"]) != (quote_value["bid"], quote_value["ask"])
            self._quotes[name] = dict(quote_value, received=time.monotonic())
        return changed

    def tick_time(self, name: str) -> int:
        """Newest quote time (UTC seconds) for a latest window's freshness
        proof. A symbol nobody streams is read from the pricing endpoint, so its
        window is still provable (never left "unknown" forever)."""
        with self._lock:
            current = self._quotes.get(name)
        if current is not None and time.monotonic() - current["received"] <= QUOTE_PROOF_MAX_AGE_SECONDS:
            return int(current["time_msc"] // 1000)
        instrument = self.instrument(name)
        if not instrument:
            return 0
        try:
            prices = self.client.pricing([instrument])
        except OandaError as exc:
            LOG.warning("OANDA pricing failed symbol=%s: %s", name, exc)
            return int(current["time_msc"] // 1000) if current else 0
        for message in prices:
            value = quote_from_price(message)
            if value is not None and symbol_name(str(message.get("instrument") or "")) == name:
                self.store_quote(name, value)
                return int(value["time_msc"] // 1000)
        return 0

    # -- stream set ---------------------------------------------------------

    def stream_changed(self, names: Set[str]) -> None:
        """The bridge's stream set changed; the stream follows it."""
        with self._lock:
            if names == self._wanted:
                return
            self._wanted = set(names)
        self._wanted_changed.set()
        self._interrupt_stream()

    def wanted_instruments(self) -> List[str]:
        with self._lock:
            return sorted(self._instruments[name] for name in self._wanted if name in self._instruments)

    def _interrupt_stream(self) -> None:
        sock = self._stream_socket
        if sock is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    # -- connection -----------------------------------------------------------

    def stop(self) -> None:
        self._stop.set()
        self._wanted_changed.set()
        self._interrupt_stream()

    def run_forever(self) -> None:
        """Load the catalog (retrying), then keep the pricing stream."""
        delay = self._cfg.reconnect_min_seconds
        while not self._stop.is_set():
            try:
                items = self.client.instruments()
            except OandaError as exc:
                self.last_error = "OANDA catalog failed: " + str(exc)
                LOG.warning("%s; retrying in %.0fs", self.last_error, delay)
                if self._stop.wait(delay):
                    return
                delay = min(delay * 2, self._cfg.reconnect_max_seconds)
                continue
            self.load_catalog(items)
            LOG.info("OANDA instruments loaded count=%d", len(items))
            break
        if self._stop.is_set():
            return
        self.last_error = ""
        self._connected.set()
        self._on_state(True)
        catalog_loaded = time.monotonic()
        delay = self._cfg.reconnect_min_seconds
        last_connect = 0.0
        while not self._stop.is_set():
            if time.monotonic() - catalog_loaded > CATALOG_REFRESH_SECONDS:
                catalog_loaded = time.monotonic()
                try:
                    self.load_catalog(self.client.instruments())
                except OandaError as exc:
                    LOG.warning("OANDA catalog refresh failed: %s", exc)
            instruments = self.wanted_instruments()
            if not instruments:
                self._wanted_changed.wait(60.0)
                self._wanted_changed.clear()
                continue
            # Let a burst of stream-set changes settle into one connection.
            self._wanted_changed.clear()
            wait = STREAM_RESTART_DEBOUNCE_SECONDS - (time.monotonic() - last_connect)
            if wait > 0 and self._stop.wait(wait):
                return
            if self._wanted_changed.is_set():
                continue
            last_connect = time.monotonic()
            started = time.monotonic()
            error = self._stream(instruments)
            if self._stop.is_set():
                return
            if self._wanted_changed.is_set():
                delay = self._cfg.reconnect_min_seconds
                continue
            if time.monotonic() - started > 60:
                delay = self._cfg.reconnect_min_seconds
            self.last_error = "OANDA pricing stream: " + (error or "closed")
            LOG.warning("%s; reconnecting in %.0fs", self.last_error, delay)
            if self._stop.wait(delay):
                return
            delay = min(delay * 2, self._cfg.reconnect_max_seconds)

    def _stream(self, instruments: List[str]) -> str:
        """Read one pricing stream until it fails or is interrupted; returns
        the error text."""
        url = urlsplit(self._cfg.stream_url)
        path = "/v3/accounts/" + quote(self._cfg.account_id, safe="") + "/pricing/stream"
        target = path + "?" + urlencode({"instruments": ",".join(instruments), "snapshot": "true"})
        connection = open_connection(url, STREAM_READ_TIMEOUT_SECONDS)
        try:
            connection.connect()
            # Kept before the response: http.client hands the socket to the
            # response (connection.sock = None) when the server closes after it.
            # stream_changed()/stop() shut it down to end a blocking read.
            self._stream_socket = connection.sock
            if self._wanted_changed.is_set() or self._stop.is_set():
                return ""
            connection.request("GET", target, headers={
                "Authorization": "Bearer " + self._cfg.token,
                "Accept-Datetime-Format": "UNIX",
            })
            response = connection.getresponse()
            if response.status != 200:
                return "HTTP %d %s" % (response.status, error_message(response.read(512)))
            LOG.info("OANDA pricing stream connected instruments=%d", len(instruments))
            self.last_error = ""
            while not self._stop.is_set() and not self._wanted_changed.is_set():
                line = response.readline()
                if not line:
                    return "closed by OANDA"
                self.handle_stream_line(line)
            return ""
        except (OSError, http.client.HTTPException) as exc:
            return str(exc) or type(exc).__name__
        finally:
            self._stream_socket = None
            connection.close()

    def handle_stream_line(self, line: bytes) -> None:
        try:
            message = json.loads(line.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return
        if message.get("type") != "PRICE":
            return  # HEARTBEAT: the read timeout already proves liveness.
        name = symbol_name(str(message.get("instrument") or ""))
        value = quote_from_price(message)
        if value is not None and name and self.store_quote(name, value):
            self._on_quote(name)

    # -- history (blocking; run on the history_workers pool) ------------------

    def bars(self, name: str, timeframe: str, limit: int, before: int, around: int) -> List[Dict[str, Any]]:
        """Bars of a latest window, a strict-before page (limit + 1 probe) or a
        Go-to window around `around`, priced to the instrument's digits."""
        return round_prices(self._timeframe_bars(name, timeframe, limit, before, around),
                            self.digits(name), CANDLE_PRICES)

    def _timeframe_bars(self, name: str, timeframe: str, limit: int, before: int,
                        around: int) -> List[Dict[str, Any]]:
        instrument = self.instrument(name)
        if not instrument:
            raise OandaError("OANDA symbol not found: " + name)
        if timeframe in AGGREGATED_TIMEFRAMES:
            source, factor = AGGREGATED_TIMEFRAMES[timeframe]
            seconds = feed_protocol.TIMEFRAME_SECONDS[timeframe]
            granularity = OANDA_GRANULARITIES[source]
            if around > 0:
                left, right = feed_protocol.split_around(limit)
                raw = merge_candles(
                    self._candles_back(instrument, granularity, (left + 2) * factor, around),
                    self._candles_forward(instrument, granularity, (right + 2) * factor, around),
                )
                return aggregate_candles(raw, seconds)
            # One extra source bucket on each side, trimmed below.
            raw = self._candles_back(instrument, granularity, (limit + 2) * factor, before)
            merged = aggregate_candles(raw, seconds)
            if before > 0:
                merged = [candle for candle in merged if candle["time"] < before]
            return merged[-(limit + 1 if before > 0 else limit):]
        granularity = OANDA_GRANULARITIES[timeframe]
        if around > 0:
            left, right = feed_protocol.split_around(limit)
            return merge_candles(
                self._candles_back(instrument, granularity, left, around),
                self._candles_forward(instrument, granularity, right, around),
            )
        if before > 0:
            return self._candles_back(instrument, granularity, limit + 1, before)
        return self._candles_back(instrument, granularity, limit, 0)

    def _candles_back(self, instrument: str, granularity: str, count: int, before: int) -> List[Dict[str, Any]]:
        """The newest `count` candles strictly before `before` (0 = latest),
        paged by OANDA's 5000-candle maximum."""
        rows: List[Dict[str, Any]] = []
        end = before - 0.001 if before > 0 else 0
        while len(rows) < count:
            want = min(count - len(rows), MAX_CANDLE_COUNT)
            page = candles_from_oanda(self.client.candles(instrument, granularity, count=want, end=end))
            if before > 0:
                page = [candle for candle in page if candle["time"] < before]
            older = [candle for candle in page if not rows or candle["time"] < rows[0]["time"]]
            rows = older + rows
            if len(page) < want or not older:
                break
            end = older[0]["time"] - 0.001
        return rows[-count:] if count > 0 else []

    def _candles_forward(self, instrument: str, granularity: str, count: int, start: int) -> List[Dict[str, Any]]:
        """The first `count` candles at or after `start`."""
        rows: List[Dict[str, Any]] = []
        cursor = float(start)
        while len(rows) < count and cursor < time.time():
            want = min(count - len(rows), MAX_CANDLE_COUNT)
            page = candles_from_oanda(self.client.candles(instrument, granularity, count=want, start=cursor))
            newer = [candle for candle in page if candle["time"] >= start and (not rows or candle["time"] > rows[-1]["time"])]
            rows.extend(newer)
            if len(page) < want or not newer:
                break
            cursor = newer[-1]["time"] + 1
        return rows[:count]

    def ticks_since(self, name: str, since_ms: int, limit: int) -> List[Dict[str, Any]]:
        """Backfill after a reconnect: 5-second bid/ask candles since `since_ms`."""
        instrument = self.instrument(name)
        if not instrument:
            raise OandaError("OANDA symbol not found: " + name)
        rows: List[Dict[str, Any]] = []
        cursor = max(since_ms / 1000.0 - BACKFILL_BAR_SECONDS, 1.0)
        while cursor < time.time():
            page = self.client.candles(instrument, BACKFILL_GRANULARITY, count=MAX_CANDLE_COUNT,
                                       start=cursor, price_component="BA")
            rows.extend(page)
            if len(page) < MAX_CANDLE_COUNT:
                break
            cursor = unix_seconds(page[-1].get("time")) + BACKFILL_BAR_SECONDS
        return backfill_ticks(name, rows, since_ms, limit, self.digits(name))


# ---------------------------------------------------------------------------
# WebSocket server (shared bridge protocol)
# ---------------------------------------------------------------------------


class Bridge(feed_server.FeedBridge):
    """The OANDA session on the shared broker bridge (feed_server.FeedBridge)."""

    source = SOURCE
    timeframes = SUPPORTED_TIMEFRAMES

    def __init__(self, cfg: Config, client: Optional[OandaClient] = None) -> None:
        super().__init__(pinned=cfg.symbols)
        self.cfg = cfg
        self.session = OandaSession(cfg, self.offer_changed, self.state_changed, client)


def setup_logging() -> None:
    logging.basicConfig(
        level=os.getenv("OANDA_STREAM_LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )


async def main() -> None:
    setup_logging()
    cfg = Config.from_env()
    bridge = Bridge(cfg)
    await bridge.serve(cfg.host, cfg.port, bridge.session.run_forever, bridge.session.stop)


def run() -> None:
    feed_server.run_forever(main, "OANDA")


if __name__ == "__main__":
    run()
