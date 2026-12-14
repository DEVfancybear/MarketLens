#!/usr/bin/env python3
"""FXCM market-data sidecar.

Logs in to FXCM with the ForexConnect SDK (a Trading Station account, demo or
real) and serves the shared broker bridge protocol (``bridge/feed_protocol.py``)
on a loopback WebSocket. The Go API consumes it with the same service as MT5
(``internal/brokerfeed``), so FXCM gets the same caches, coverage, freshness
proofs and tick backfill.

ForexConnect ships Windows wheels only for Python 3.5-3.7: keep this module
3.7-compatible. Prices are bid prices, like FXCM charts on TradingView. The
sidecar only reads prices; it never sends an order or changes the account.
"""

from __future__ import annotations

import asyncio
import copy
import json
import logging
import os
import signal
import sys
import tempfile
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Tuple

if __package__ in (None, ""):
    # Run as a script (python bridge/fxcm_stream/fxcm_server.py): an embeddable
    # Python 3.7 has no venv and ignores the working directory on sys.path.
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from bridge import feed_protocol, feed_workers  # noqa: E402
from bridge.feed_protocol import env_bool, parse_symbols  # noqa: E402

LOG = logging.getLogger("fxcm-stream")
SOURCE = "fxcm"

# App timeframe -> ForexConnect timeframe id.
FXCM_TIMEFRAMES: Dict[str, str] = {
    "1m": "m1",
    "5m": "m5",
    "15m": "m15",
    "30m": "m30",
    "1H": "H1",
    "2H": "H2",
    "4H": "H4",
    "1D": "D1",
    "1W": "W1",
    "1M": "M1",
}
# FXCM has no 3-minute bars: they are built from its 1-minute bars.
AGGREGATED_TIMEFRAMES: Dict[str, Tuple[str, int]] = {"3m": ("1m", 3)}
SUPPORTED_TIMEFRAMES = tuple(FXCM_TIMEFRAMES) + tuple(AGGREGATED_TIMEFRAMES)

TICK_BACKFILL_CHUNK = 2000
TICK_FLUSH_SECONDS = 0.05
# Offers the account is subscribed to: T = tradable, V = view only.
STREAMING_SUBSCRIPTIONS = {"T", "V"}
# FXCM_SUBSCRIBE_ALL turns every disabled offer on (T) after login, so the
# catalog is the whole FXCM offer list (517 on the demo) instead of the ~20 a
# new account subscribes to. The change is stored on the FXCM account.
SUBSCRIBE_STATUS = "T"
# One blocking request per offer took ~3 s on the demo (497 offers = 25 min);
# a request with one child per offer subscribes a whole batch at once.
SUBSCRIBE_BATCH = 50
# The open session's offers table never shows most newly subscribed rows
# (240 of 517 arrived on the demo, re-reading the table did not help) while a
# new session lists them all, so the sidecar logs in again once afterwards.
# New instruments arrive one offer update at a time; resend the catalog once
# they stop for this long.
CATALOG_SETTLE_SECONDS = 1.0

# FXCM instrument types (Offers table InstrumentType) -> catalog folder. The
# folder feeds the browser's asset-class inference (forex/index/metal...).
INSTRUMENT_TYPE_PATHS = {
    1: "Forex",
    2: "Indices",
    3: "Commodities",
    4: "Treasury",
    5: "Metals",
    6: "Shares",
    7: "Baskets",
    8: "Shares",
    9: "Crypto",
    10: "Crypto",
}
METAL_CODES = {"XAU", "XAG", "XPT", "XPD"}
# Share CFDs (InstrumentType 8, 393 on the demo) are left out of the catalog
# unless FXCM_INCLUDE_SHARES=true: on the demo, closed ones carry a weekend quote
# far from their history (GOOG.us 1928.63 vs 264.76) newer than the last bar, so
# the latest window never proves fresh; Asian ones have history days behind
# their live quote; ".ext" ones have no price history at all.
SHARE_INSTRUMENT_TYPE = 8


@dataclass(frozen=True)
class Config:
    username: str
    password: str
    url: str
    connection: str
    host: str
    port: int
    symbols: Tuple[str, ...]
    history_cache_dir: str
    reconnect_min_seconds: float
    reconnect_max_seconds: float
    subscribe_all: bool = True
    include_shares: bool = False
    # Parallel price-history reads (feed_workers): 16 cold 15m reads took 9.8 s
    # on 1 worker, 5.5 s on 4 and 5.6 s on 6 against the demo server.
    history_workers: int = 4

    @classmethod
    def from_env(cls) -> "Config":
        load_env_files(default_env_files())
        username = os.getenv("FXCM_USERNAME", "").strip()
        password = os.getenv("FXCM_PASSWORD", "")
        if not username or not password:
            raise ValueError("FXCM_USERNAME and FXCM_PASSWORD are required")
        config = cls(
            username=username,
            password=password,
            url=os.getenv("FXCM_URL", "http://www.fxcorporate.com/Hosts.jsp").strip(),
            connection=os.getenv("FXCM_CONNECTION", "Demo").strip() or "Demo",
            host=os.getenv("FXCM_STREAM_HOST", "localhost").strip(),
            port=int(os.getenv("FXCM_STREAM_PORT", "8766")),
            symbols=parse_symbols(os.getenv("FXCM_SYMBOLS", "")),
            history_cache_dir=os.getenv("FXCM_HISTORY_CACHE_DIR", "").strip()
            or os.path.join(tempfile.gettempdir(), "marketlens-fxcm-history"),
            reconnect_min_seconds=max(float(os.getenv("FXCM_RECONNECT_MIN_SECONDS", "2")), 0.5),
            reconnect_max_seconds=max(float(os.getenv("FXCM_RECONNECT_MAX_SECONDS", "60")), 1.0),
            subscribe_all=env_bool("FXCM_SUBSCRIBE_ALL", True),
            include_shares=env_bool("FXCM_INCLUDE_SHARES", False),
            history_workers=min(max(int(os.getenv("FXCM_HISTORY_WORKERS", "4")), 1), 8),
        )
        feed_protocol.require_loopback(config.host, "FXCM_STREAM_HOST")
        return config


def default_env_files() -> List[Path]:
    """backend/.env, then the repository's .env.local and .env (as the Go API)."""
    backend = Path(__file__).resolve().parents[2]
    return [backend / ".env", backend.parent / ".env.local", backend.parent / ".env"]


def load_env_files(paths: Iterable[Path]) -> None:
    """Load KEY=VALUE lines without overriding the process environment."""
    for path in paths:
        try:
            lines = path.read_text(encoding="utf-8").splitlines()
        except OSError:
            continue
        for line in lines:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            if key.startswith("export "):
                key = key[len("export "):].strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            if key and key not in os.environ:
                os.environ[key] = value


# ---------------------------------------------------------------------------
# Pure conversions (unit tested without the SDK)
# ---------------------------------------------------------------------------


def symbol_name(instrument: str) -> str:
    """FXCM instrument ("EUR/USD", "US30") -> bridge symbol ("EURUSD")."""
    return "".join(instrument.split()).replace("/", "").upper()


def epoch_seconds(value: Any) -> int:
    """UTC seconds of a ForexConnect date (numpy datetime64 or datetime)."""
    if value is None:
        return 0
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return int(value.timestamp())
    if hasattr(value, "astype"):  # numpy.datetime64 (ns)
        return int(value.astype("datetime64[s]").astype("int64"))
    return int(value)


def epoch_millis(value: Any) -> int:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return int(value.timestamp() * 1000)
    if hasattr(value, "astype"):
        return int(value.astype("datetime64[ms]").astype("int64"))
    return int(value) * 1000 if value else 0


def utc_datetime(seconds: int) -> datetime:
    """A naive UTC datetime, as ForexConnect expects for history ranges."""
    return datetime.fromtimestamp(max(0, int(seconds)), timezone.utc).replace(tzinfo=None)


def candles_from_rates(rates: Any) -> List[Dict[str, Any]]:
    """ForexConnect bars (bid OHLC + tick volume) -> bridge candles."""
    candles: List[Dict[str, Any]] = []
    if rates is None:
        return candles
    for row in rates:
        candles.append(
            {
                "time": epoch_seconds(row["Date"]),
                "open": float(row["BidOpen"]),
                "high": float(row["BidHigh"]),
                "low": float(row["BidLow"]),
                "close": float(row["BidClose"]),
                "volume": float(row["Volume"]),
            }
        )
    candles.sort(key=lambda candle: candle["time"])
    return candles


def aggregate_candles(candles: List[Dict[str, Any]], seconds: int) -> List[Dict[str, Any]]:
    """Merge ascending bars into `seconds` buckets aligned to the UTC epoch."""
    merged: List[Dict[str, Any]] = []
    for candle in candles:
        bucket = candle["time"] - candle["time"] % seconds
        if merged and merged[-1]["time"] == bucket:
            last = merged[-1]
            last["high"] = max(last["high"], candle["high"])
            last["low"] = min(last["low"], candle["low"])
            last["close"] = candle["close"]
            last["volume"] += candle["volume"]
            continue
        merged.append(dict(candle, time=bucket))
    return merged


def ticks_from_history(symbol: str, rows: Any, since_ms: int, limit: int) -> List[Dict[str, Any]]:
    """ForexConnect t1 history -> bridge ticks strictly after `since_ms`."""
    ticks: List[Dict[str, Any]] = []
    if rows is None:
        return ticks
    for row in rows:
        time_msc = epoch_millis(row["Date"])
        if time_msc <= since_ms:
            continue
        ticks.append(
            feed_protocol.tick_payload(SOURCE, symbol, float(row["Bid"]), float(row["Ask"]), time_msc)
        )
    ticks.sort(key=lambda tick: tick["time_msc"])
    if limit > 0 and len(ticks) > limit:
        ticks = ticks[-limit:]
    return ticks


def round_prices(rows: List[Dict[str, Any]], digits: int, fields: Tuple[str, ...]) -> List[Dict[str, Any]]:
    """Round SDK float64 prices to the instrument's digits, so 1.08872 never
    leaves as 1.0887200000000001 (the live ticks are rounded the same way)."""
    if digits > 0:
        for row in rows:
            for field in fields:
                row[field] = round(row[field], digits)
    return rows


CANDLE_PRICES = ("open", "high", "low", "close")
TICK_PRICES = ("bid", "ask")


def catalog_entry(offer: Dict[str, Any]) -> Dict[str, Any]:
    """An offer snapshot -> catalog item (marketfeed.Symbol fields)."""
    instrument = str(offer["instrument"])
    name = symbol_name(instrument)
    base, quote = "", ""
    if "/" in instrument:
        base, quote = (part.strip().upper() for part in instrument.split("/", 1))
    folder = INSTRUMENT_TYPE_PATHS.get(int(offer.get("instrument_type") or 0), "Other")
    if base in METAL_CODES:
        folder = "Metals"
    digits = int(offer.get("digits") or 0)
    # FXCM's PointSize is the pip (EUR/USD 0.0001); the catalog contract
    # (MT5 SYMBOL_POINT) is the smallest price step, 10^-digits.
    point = 10.0 ** -digits if digits > 0 else float(offer.get("point_size") or 0)
    spread = 0
    bid, ask = float(offer.get("bid") or 0), float(offer.get("ask") or 0)
    if point > 0 and bid > 0 and ask > 0:
        spread = int(round((ask - bid) / point))
    contract = str(offer.get("contract_currency") or "").upper()
    return {
        "name": name,
        "path": "FXCM\\" + folder + "\\" + instrument,
        "description": instrument,
        "visible": True,
        "digits": digits,
        "point": point,
        "spread": spread,
        # MT5 SYMBOL_TRADE_MODE_FULL; the bridge itself never trades.
        "trade_mode": 4,
        "currency_base": base or contract,
        "currency_profit": quote or contract,
        "currency_margin": base or contract,
    }


def subscription_request(factory: Any, fxcorepy: Any, offer_ids: List[str]) -> Any:
    """One SetSubscriptionStatus request with a child per offer."""
    params = fxcorepy.O2GRequestParamsEnum
    command = fxcorepy.Constants.Commands.SET_SUBSCRIPTION_STATUS
    root = factory.create_value_map()
    root.set_string(params.COMMAND, command)
    for offer_id in offer_ids:
        child = factory.create_value_map()
        child.set_string(params.COMMAND, command)
        child.set_string(params.OFFER_ID, offer_id)
        child.set_string(params.SUBSCRIPTION_STATUS, SUBSCRIBE_STATUS)
        root.append_child(child)
    request = factory.create_order_request(root)
    if request is None:
        raise RuntimeError(factory.last_error or "FXCM rejected the subscription request")
    return request


def listed_offer(offer: Dict[str, Any], include_shares: bool) -> bool:
    """Whether an offer joins the catalog (share CFDs only on request)."""
    return include_shares or int(offer.get("instrument_type") or 0) != SHARE_INSTRUMENT_TYPE


def disabled_offer_ids(rows: Iterable[Any]) -> List[str]:
    """Offer ids of the rows the account is not subscribed to."""
    ids = []
    for row in rows:
        try:
            if str(row.subscription_status) not in STREAMING_SUBSCRIPTIONS and row.offer_id:
                ids.append(str(row.offer_id))
        except Exception:  # noqa: BLE001 - skip a malformed row.
            continue
    return ids


def offer_tick(offer: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    bid, ask = float(offer.get("bid") or 0), float(offer.get("ask") or 0)
    time_msc = int(offer.get("time_msc") or 0)
    if bid <= 0 or ask <= 0 or time_msc <= 0:
        return None
    digits = int(offer.get("digits") or 0)
    if digits > 0:
        bid, ask = round(bid, digits), round(ask, digits)
    return feed_protocol.tick_payload(SOURCE, symbol_name(str(offer["instrument"])), bid, ask, time_msc)


# ---------------------------------------------------------------------------
# ForexConnect session
# ---------------------------------------------------------------------------


class FxcmSession:
    """One ForexConnect login: offers (quotes) and price history.

    ForexConnect calls block; history runs on the shared priority worker pool
    (`history_workers`, one price history communicator per worker), offer
    updates arrive on SDK threads and are handed to `on_offer`.
    """

    def __init__(self, cfg: Config, on_offer: Callable[[str], None], on_state: Callable[[bool], None],
                 on_catalog: Optional[Callable[[], None]] = None) -> None:
        self._cfg = cfg
        self._on_offer = on_offer
        self._on_state = on_state
        self._on_catalog = on_catalog
        self._lock = threading.Lock()
        self._offers: Dict[str, Dict[str, Any]] = {}
        self._instruments: Dict[str, str] = {}
        self._fx: Any = None
        self._listener: Any = None
        self._connected = threading.Event()
        self._lost = threading.Event()
        self._stop = threading.Event()
        self._reloaded_after_subscribe = False
        self._worker_clients = threading.local()
        self.history_workers = feed_workers.PriorityWorkerPool(cfg.history_workers, "fxcm-history")
        self.last_error = ""

    # -- state ------------------------------------------------------------

    @property
    def connected(self) -> bool:
        return self._connected.is_set()

    def catalog(self) -> List[Dict[str, Any]]:
        with self._lock:
            offers = [dict(offer) for offer in self._offers.values()]
        catalog = [catalog_entry(offer) for offer in offers]
        catalog.sort(key=lambda item: item["name"])
        return catalog

    def resolve(self, symbol: str) -> str:
        """Bridge symbol of a requested name ("EURUSD", "EUR/USD"), or ""."""
        name = symbol_name(symbol)
        with self._lock:
            return name if name in self._instruments else ""

    def instrument(self, name: str) -> str:
        with self._lock:
            return self._instruments.get(name, "")

    def digits(self, name: str) -> int:
        with self._lock:
            offer = self._offers.get(name)
            return int(offer.get("digits") or 0) if offer else 0

    def tick(self, name: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            offer = self._offers.get(name)
            return offer_tick(offer) if offer else None

    def tick_time(self, name: str) -> int:
        with self._lock:
            offer = self._offers.get(name)
            return int(offer.get("time_msc", 0) // 1000) if offer else 0

    # -- connection -------------------------------------------------------

    def run_forever(self) -> None:
        """Log in, keep the offers listener, log in again after a loss."""
        delay = self._cfg.reconnect_min_seconds
        while not self._stop.is_set():
            try:
                self._login()
            except Exception as exc:  # noqa: BLE001 - keep retrying.
                self.last_error = "FXCM login failed: " + (str(exc) or type(exc).__name__)
                LOG.warning("%s; retrying in %.0fs", self.last_error, delay)
                self._logout()
                if self._stop.wait(delay):
                    break
                delay = min(delay * 2, self._cfg.reconnect_max_seconds)
                continue
            delay = self._cfg.reconnect_min_seconds
            self.last_error = ""
            self._connected.set()
            self._on_state(True)
            if (self._cfg.subscribe_all and self._subscribe_disabled_offers()
                    and not self._reloaded_after_subscribe):
                self._reloaded_after_subscribe = True
                LOG.info("logging in again to load the newly subscribed FXCM offers")
                self._lost.set()
            while not self._stop.is_set() and not self._lost.wait(1.0):
                pass
            self._connected.clear()
            self._on_state(False)
            self._logout()
            if not self._stop.is_set():
                LOG.warning("FXCM session lost; logging in again")

    def stop(self) -> None:
        self._stop.set()
        self._lost.set()

    def _login(self) -> None:
        from forexconnect import Common, ForexConnect  # noqa: WPS433 - optional SDK

        self._lost.clear()
        fx = ForexConnect()
        LOG.info("logging in to FXCM connection=%s", self._cfg.connection)
        fx.login(
            self._cfg.username,
            self._cfg.password,
            self._cfg.url,
            self._cfg.connection,
            session_status_callback=self._on_session_status,
        )
        self._fx = fx
        table = fx.get_table(ForexConnect.OFFERS)
        offers: Dict[str, Dict[str, Any]] = {}
        instruments: Dict[str, str] = {}
        for row in table:
            offer = self._offer_snapshot(row)
            if offer is None or not listed_offer(offer, self._cfg.include_shares):
                continue
            name = symbol_name(offer["instrument"])
            if name in instruments and instruments[name] != offer["instrument"]:
                LOG.warning("FXCM symbol name clash %s: %s", name, offer["instrument"])
                continue
            offers[name] = offer
            instruments[name] = offer["instrument"]
        with self._lock:
            self._offers = offers
            self._instruments = instruments
        self._listener = Common.subscribe_table_updates(
            table,
            on_change_callback=self._on_offer_row,
            on_add_callback=self._on_offer_row,
        )
        LOG.info("FXCM offers loaded count=%d", len(offers))

    def _subscribe_disabled_offers(self) -> bool:
        """Turn every disabled offer on; True when any request was sent."""
        fx = self._fx
        if fx is None:
            return False
        from forexconnect import ForexConnect, fxcorepy  # noqa: WPS433 - optional SDK

        offer_ids = disabled_offer_ids(fx.get_table(ForexConnect.OFFERS))
        if not offer_ids:
            return False
        LOG.info("subscribing FXCM offers count=%d", len(offer_ids))
        factory = fx.session.request_factory
        for start in range(0, len(offer_ids), SUBSCRIBE_BATCH):
            if self._stop.is_set() or self._lost.is_set():
                break
            batch = offer_ids[start:start + SUBSCRIBE_BATCH]
            try:
                fx.send_request(subscription_request(factory, fxcorepy, batch))
            except Exception as exc:  # noqa: BLE001 - one refused batch must not stop the rest.
                LOG.warning("FXCM subscription batch failed offers=%d: %s", len(batch), exc)
        LOG.info("FXCM offers subscription sent count=%d", len(offer_ids))
        return True

    def _logout(self) -> None:
        listener, fx = self._listener, self._fx
        self._listener, self._fx = None, None
        if listener is not None:
            try:
                listener.unsubscribe()
            except Exception:  # noqa: BLE001
                pass
        if fx is not None:
            try:
                fx.logout()
            except Exception:  # noqa: BLE001
                pass

    def _on_session_status(self, _session: Any, status: Any) -> None:
        name = getattr(status, "name", str(status))
        LOG.info("FXCM session status %s", name)
        if name in {"DISCONNECTED", "SESSION_LOST"} and self._connected.is_set():
            self._lost.set()

    @staticmethod
    def _offer_snapshot(row: Any) -> Optional[Dict[str, Any]]:
        try:
            if str(row.subscription_status) not in STREAMING_SUBSCRIPTIONS:
                return None
            instrument = str(row.instrument)
            if not instrument:
                return None
            return {
                "instrument": instrument,
                "offer_id": str(row.offer_id),
                "bid": float(row.bid or 0),
                "ask": float(row.ask or 0),
                "time_msc": epoch_millis(row.time),
                "digits": int(row.digits or 0),
                "point_size": float(row.point_size or 0),
                "instrument_type": int(row.instrument_type or 0),
                "contract_currency": str(row.contract_currency or ""),
                "trading_status": str(row.trading_status or ""),
            }
        except Exception as exc:  # noqa: BLE001 - skip a malformed row.
            LOG.debug("skipping FXCM offer row: %s", exc)
            return None

    def _on_offer_row(self, _listener: Any, _row_id: str, row: Any) -> None:
        offer = self._offer_snapshot(row)
        if offer is None or not listed_offer(offer, self._cfg.include_shares):
            return
        name = symbol_name(offer["instrument"])
        with self._lock:
            current = self._offers.get(name)
            if current is not None and offer["time_msc"] < current.get("time_msc", 0):
                return
            if current is None:
                self._instruments[name] = offer["instrument"]
            self._offers[name] = offer
        self._on_offer(name)
        if current is None and self._on_catalog is not None:
            self._on_catalog()

    # -- history (blocking; run on the history_workers pool) ----------------

    def _history(self, instrument: str, timeframe: str, date_from: Optional[datetime],
                 date_to: Optional[datetime], count: int) -> Any:
        fx = self._fx
        if fx is None or not self.connected:
            raise RuntimeError(self.last_error or "FXCM session is not connected")
        return self._worker_client(fx).get_history(instrument, timeframe, date_from, date_to, count)

    def _worker_client(self, fx: Any) -> Any:
        """This worker's view of the session with its own price history
        communicator, so the workers' requests run side by side. Each has its
        own cache directory (ForexConnect would otherwise write "./History")."""
        local = self._worker_clients
        if getattr(local, "session", None) is not fx:
            from forexconnect import fxcorepy  # noqa: WPS433 - optional SDK

            directory = os.path.join(self._cfg.history_cache_dir, threading.current_thread().name)
            os.makedirs(directory, exist_ok=True)
            client = copy.copy(fx)
            client._com = fxcorepy.PriceHistoryCommunicatorFactory.create_communicator(  # noqa: SLF001
                fx.session, directory
            )
            local.session, local.client = fx, client
        return local.client

    def bars(self, name: str, timeframe: str, limit: int, before: int, around: int) -> List[Dict[str, Any]]:
        """Bars of a latest window, a strict-before page (limit + 1 probe) or
        a Go-to window around `around`, priced to the instrument's digits."""
        return round_prices(self._timeframe_bars(name, timeframe, limit, before, around),
                            self.digits(name), CANDLE_PRICES)

    def _timeframe_bars(self, name: str, timeframe: str, limit: int, before: int,
                        around: int) -> List[Dict[str, Any]]:
        instrument = self.instrument(name)
        if not instrument:
            raise RuntimeError("FXCM symbol not found: " + name)
        if timeframe in AGGREGATED_TIMEFRAMES:
            source, factor = AGGREGATED_TIMEFRAMES[timeframe]
            seconds = feed_protocol.TIMEFRAME_SECONDS[timeframe]
            # One extra source bucket on each side, trimmed below.
            raw = self._bars(instrument, source, (limit + 2) * factor, before, around)
            merged = aggregate_candles(raw, seconds)
            if around > 0:
                return merged
            if before > 0:
                merged = [candle for candle in merged if candle["time"] < before]
            return merged[-(limit + 1 if before > 0 else limit):]
        return self._bars(instrument, timeframe, limit, before, around)

    def _bars(self, instrument: str, timeframe: str, limit: int, before: int, around: int) -> List[Dict[str, Any]]:
        fxcm_timeframe = FXCM_TIMEFRAMES[timeframe]
        if around > 0:
            return self._bars_around(instrument, timeframe, fxcm_timeframe, limit, around)
        if before > 0:
            rates = self._history(instrument, fxcm_timeframe, None, utc_datetime(before - 1), limit + 1)
            return candles_from_rates(rates)
        return candles_from_rates(self._history(instrument, fxcm_timeframe, None, None, limit))

    def _bars_around(self, instrument: str, timeframe: str, fxcm_timeframe: str, limit: int,
                     around: int) -> List[Dict[str, Any]]:
        left_count, right_count = feed_protocol.split_around(limit)
        left = candles_from_rates(
            self._history(instrument, fxcm_timeframe, None, utc_datetime(around - 1), left_count + 1)
        )
        left = [candle for candle in left if candle["time"] < around][-left_count:] if left_count else []
        lookahead, max_lookahead = feed_protocol.around_lookahead(timeframe, right_count)
        right: List[Dict[str, Any]] = []
        while True:
            rates = self._history(
                instrument, fxcm_timeframe, utc_datetime(around), utc_datetime(around + lookahead), -1
            )
            right = [candle for candle in candles_from_rates(rates) if candle["time"] >= around]
            if len(right) >= right_count or lookahead >= max_lookahead:
                break
            lookahead = min(max_lookahead, lookahead * 2)
        by_time = {candle["time"]: candle for candle in left + right[:right_count]}
        return [by_time[key] for key in sorted(by_time)]

    def ticks_since(self, name: str, since_ms: int, limit: int) -> List[Dict[str, Any]]:
        instrument = self.instrument(name)
        if not instrument:
            raise RuntimeError("FXCM symbol not found: " + name)
        rows = self._history(instrument, "t1", utc_datetime(since_ms // 1000), None, -1)
        return round_prices(ticks_from_history(name, rows, since_ms, limit), self.digits(name), TICK_PRICES)


# ---------------------------------------------------------------------------
# WebSocket server (shared bridge protocol)
# ---------------------------------------------------------------------------


class Bridge:
    def __init__(self, cfg: Config) -> None:
        self.cfg = cfg
        self.clients: Set[Any] = set()
        self.stream: Set[str] = set()
        self.tasks: Dict[Tuple[int, str], "asyncio.Task[None]"] = {}
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self._dirty: Set[str] = set()
        self._dirty_lock = threading.Lock()
        self._catalog_changed_at = 0.0
        self.session = FxcmSession(cfg, self._offer_changed, self._state_changed, self._catalog_changed)

    # -- SDK threads -> event loop ----------------------------------------

    def _offer_changed(self, name: str) -> None:
        with self._dirty_lock:
            self._dirty.add(name)

    def _catalog_changed(self) -> None:
        with self._dirty_lock:
            self._catalog_changed_at = time.monotonic()

    def take_settled_catalog_change(self, now: float) -> bool:
        """True once new instruments stopped arriving for CATALOG_SETTLE_SECONDS."""
        with self._dirty_lock:
            changed_at = self._catalog_changed_at
            if changed_at <= 0 or now - changed_at < CATALOG_SETTLE_SECONDS:
                return False
            self._catalog_changed_at = 0.0
            return True

    def _state_changed(self, connected: bool) -> None:
        loop = self.loop
        if loop is not None:
            asyncio.run_coroutine_threadsafe(self._on_state(connected), loop)

    async def _on_state(self, connected: bool) -> None:
        if connected:
            self.stream = self._resolve_stream(self.stream | set(self.cfg.symbols))
            await self.broadcast(self.catalog_message())
            for name in sorted(self.stream):
                tick = self.session.tick(name)
                if tick:
                    await self.broadcast(feed_protocol.dumps(tick))

    async def flush_ticks(self, stop: asyncio.Event) -> None:
        """Send each changed streamed quote at most once per flush window."""
        while not stop.is_set():
            with self._dirty_lock:
                dirty, self._dirty = self._dirty, set()
            for name in sorted(dirty & self.stream):
                tick = self.session.tick(name)
                if tick:
                    await self.broadcast(feed_protocol.dumps(tick))
            if self.take_settled_catalog_change(time.monotonic()):
                await self.broadcast(self.catalog_message())
            try:
                await asyncio.wait_for(stop.wait(), timeout=TICK_FLUSH_SECONDS)
            except asyncio.TimeoutError:
                pass

    # -- messages ----------------------------------------------------------

    def catalog_message(self) -> str:
        return feed_protocol.symbols_message(SOURCE, self.session.catalog(), sorted(self.stream))

    def _resolve_stream(self, symbols: Iterable[Any]) -> Set[str]:
        resolved = set()
        for symbol in symbols:
            name = self.session.resolve(str(symbol or ""))
            if name:
                resolved.add(name)
        return resolved

    async def broadcast(self, message: str) -> None:
        for client in tuple(self.clients):
            try:
                await client.send(message)
            except Exception as exc:  # noqa: BLE001 - keep the sidecar alive.
                LOG.warning("dropping failed websocket client: %s", exc)
                self.clients.discard(client)

    async def register_client(self, websocket: Any, _path: str = "") -> None:
        self.clients.add(websocket)
        LOG.info("client connected clients=%d", len(self.clients))
        try:
            await websocket.send(self.catalog_message())
            for name in sorted(self.stream):
                tick = self.session.tick(name)
                if tick:
                    await websocket.send(feed_protocol.dumps(tick))
            async for raw in websocket:
                await self.handle(websocket, raw)
        finally:
            for key, task in tuple(self.tasks.items()):
                if key[0] == id(websocket):
                    self.tasks.pop(key, None)
                    task.cancel()
            self.clients.discard(websocket)
            LOG.info("client disconnected clients=%d", len(self.clients))

    async def handle(self, websocket: Any, raw: str) -> None:
        try:
            message = json.loads(raw)
        except ValueError:
            LOG.warning("ignoring invalid client JSON")
            return
        kind = message.get("type")
        if kind in ("stream.set", "stream.subscribe"):
            requested = self._resolve_stream(message.get("symbols") or [])
            pinned = self._resolve_stream(self.cfg.symbols)
            wanted = requested | pinned if kind == "stream.set" else self.stream | requested
            added = wanted - self.stream
            changed = wanted != self.stream
            self.stream = wanted
            if changed:
                await self.broadcast(self.catalog_message())
            for name in sorted(added):
                tick = self.session.tick(name)
                if tick:
                    await self.broadcast(feed_protocol.dumps(tick))
            return
        if kind == "ticks.backfill":
            self._spawn(websocket, "backfill:" + str(message.get("id") or ""), self.send_backfill(websocket, message))
            return
        if kind == "history.cancel":
            task = self.tasks.pop((id(websocket), str(message.get("id") or "")), None)
            if task is not None:
                task.cancel()
            return
        if kind == "history.request":
            request = feed_protocol.parse_history_request(message)
            self._spawn(websocket, request.request_id, self.send_history(websocket, request))
            return
        LOG.debug("ignoring client message type=%s", kind)

    def _spawn(self, websocket: Any, request_id: str, coroutine: Any) -> None:
        key = (id(websocket), request_id)
        previous = self.tasks.pop(key, None)
        if previous is not None:
            previous.cancel()
        task = asyncio.ensure_future(coroutine)
        self.tasks[key] = task
        task.add_done_callback(lambda _task, k=key: self.tasks.pop(k, None))

    async def history_message(self, request: feed_protocol.HistoryRequest) -> str:
        name = self.session.resolve(request.symbol) or symbol_name(request.symbol)
        limit = feed_protocol.clamp_history_limit(request.limit)
        payload = feed_protocol.history_payload(SOURCE, request.request_id, name, request.timeframe, request.around)
        error = feed_protocol.history_request_error(
            name, request.timeframe, SUPPORTED_TIMEFRAMES, request.before, request.around
        )
        if error:
            payload["error"] = error
            return feed_protocol.dumps(payload)
        try:
            candles = await self.session.history_workers.run(
                feed_workers.PRIORITY_HISTORY,
                self.session.bars,
                name,
                request.timeframe,
                limit,
                request.before,
                request.around,
            )
        except Exception as exc:  # noqa: BLE001 - answer the request with the error.
            payload["error"] = str(exc) or type(exc).__name__
            return feed_protocol.dumps(payload)
        latest = request.before == 0 and request.around == 0
        tick_time = self.session.tick_time(name) if latest else 0
        feed_protocol.shape_history_response(
            payload, candles, limit, request.before, request.around, request.refresh, tick_time
        )
        return feed_protocol.dumps(payload)

    async def send_history(self, websocket: Any, request: feed_protocol.HistoryRequest) -> None:
        try:
            await websocket.send(await self.history_message(request))
        except asyncio.CancelledError:
            return
        except Exception as exc:  # noqa: BLE001 - the client may have left.
            LOG.warning("failed to send FXCM history symbol=%s timeframe=%s: %s",
                        request.symbol, request.timeframe, exc)

    async def send_backfill(self, websocket: Any, message: Dict[str, Any]) -> None:
        request_id = str(message.get("id") or "")
        name = self.session.resolve(str(message.get("symbol") or "")) or symbol_name(str(message.get("symbol") or ""))
        try:
            since_ms = int(message.get("since") or 0)
            limit = int(message.get("limit") or 0)
        except (TypeError, ValueError):
            since_ms, limit = 0, 0
        base = {"type": "ticks_backfill", "id": request_id, "symbol": name}
        try:
            # Alert catch-up goes ahead of queued chart history.
            ticks = await self.session.history_workers.run(
                feed_workers.PRIORITY_CONTROL, self.session.ticks_since, name, since_ms, limit
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - the API must stop waiting.
            LOG.warning("FXCM tick backfill failed symbol=%s: %s", name, exc)
            messages = [dict(base, ticks=[], done=True, error=str(exc) or type(exc).__name__)]
        else:
            chunks = [ticks[i:i + TICK_BACKFILL_CHUNK] for i in range(0, len(ticks), TICK_BACKFILL_CHUNK)] or [[]]
            messages = [dict(base, ticks=chunk, done=index == len(chunks) - 1) for index, chunk in enumerate(chunks)]
            LOG.info("FXCM tick backfill symbol=%s ticks=%d", name, len(ticks))
        try:
            for payload in messages:
                await websocket.send(feed_protocol.dumps(payload))
        except Exception as exc:  # noqa: BLE001
            LOG.warning("failed to send FXCM tick backfill symbol=%s: %s", name, exc)


class OffMainThreadRequestFilter(logging.Filter):
    """ForexConnect warns on every send_request outside the main thread (a
    callback could deadlock). The subscription requests run on the login
    thread, never in a callback, so the warning is noise there."""

    def filter(self, record: logging.LogRecord) -> bool:
        return not record.getMessage().startswith("Calling the send_request method is not from the main thread")


def setup_logging() -> None:
    logging.basicConfig(
        level=os.getenv("FXCM_STREAM_LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    for handler in logging.getLogger().handlers:
        handler.addFilter(OffMainThreadRequestFilter())


async def main() -> None:
    setup_logging()
    import websockets  # noqa: WPS433

    cfg = Config.from_env()
    bridge = Bridge(cfg)
    bridge.loop = asyncio.get_event_loop()
    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            bridge.loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:
            pass  # Windows: Ctrl+C raises KeyboardInterrupt around the loop.

    session_thread = threading.Thread(target=bridge.session.run_forever, name="fxcm-session", daemon=True)
    session_thread.start()
    flush_task = None
    try:
        async with websockets.serve(
            bridge.register_client, cfg.host, cfg.port, ping_interval=20, ping_timeout=10, max_queue=32
        ):
            LOG.info("FXCM bridge listening on ws://%s:%d", cfg.host, cfg.port)
            flush_task = asyncio.ensure_future(bridge.flush_ticks(stop))
            await stop.wait()
    finally:
        stop.set()
        if flush_task is not None:
            flush_task.cancel()
        bridge.session.stop()
        session_thread.join(timeout=10)
        bridge.session.history_workers.shutdown(wait=False, cancel_futures=True)
        LOG.info("FXCM bridge stopped")


def run() -> None:
    try:
        asyncio.get_event_loop().run_until_complete(main())
    except KeyboardInterrupt:
        LOG.info("FXCM bridge interrupted")


if __name__ == "__main__":
    run()
