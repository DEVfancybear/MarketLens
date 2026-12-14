"""WebSocket side of a broker sidecar, shared by every non-MT5 broker (FXCM, OANDA).

A broker sidecar is two parts: a *session* that talks to the broker's SDK or API
(catalog, quotes, price history, tick history) and this bridge, which serves the
shared protocol (``feed_protocol``) to the Go API (``internal/brokerfeed``):
catalog and stream set, flushed quote ticks, history answers shaped with the
freshness proof, and tick backfill chunks.

A session provides::

    history_workers                  feed_workers.PriorityWorkerPool
    catalog() -> list                catalog items (marketfeed.Symbol fields)
    resolve(symbol) -> str           bridge name of a requested symbol, or ""
    tick(name) -> dict | None        latest quote as a feed_protocol.tick_payload
    tick_time(name) -> int           newest quote time (UTC seconds) of a latest
                                     window's freshness proof; 0 = unknown
    bars(name, timeframe, limit, before, around) -> list
    ticks_since(name, since_ms, limit) -> list

and may define ``stream_changed(names)`` to follow the stream set (a broker that
subscribes quotes per instrument). Session callbacks from SDK threads go through
``offer_changed`` / ``catalog_changed`` / ``state_changed``.

Python 3.7-safe: the FXCM sidecar runs on 3.7 (ForexConnect has no newer wheel).
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import signal
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Tuple

from bridge import feed_protocol, feed_workers

LOG = logging.getLogger("feed-server")

TICK_BACKFILL_CHUNK = 2000
TICK_FLUSH_SECONDS = 0.05
# New instruments arrive one update at a time; resend the catalog once they
# stop for this long.
CATALOG_SETTLE_SECONDS = 1.0

CANDLE_PRICES = ("open", "high", "low", "close")
TICK_PRICES = ("bid", "ask")


# ---------------------------------------------------------------------------
# Environment
# ---------------------------------------------------------------------------


def default_env_files() -> List[Path]:
    """backend/.env, then the repository's .env.local and .env (as the Go API)."""
    backend = Path(__file__).resolve().parents[1]
    return [backend / ".env", backend.parent / ".env.local", backend.parent / ".env"]


def load_env_files(paths: Iterable[Path]) -> None:
    """Load KEY=VALUE lines without overriding the process environment, so
    credentials never have to appear on a command line."""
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
# Candle helpers
# ---------------------------------------------------------------------------


def aggregate_candles(candles: List[Dict[str, Any]], seconds: int) -> List[Dict[str, Any]]:
    """Merge ascending bars into `seconds` buckets aligned to the UTC epoch
    (3m bars from a broker's 1m bars)."""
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


def round_prices(rows: List[Dict[str, Any]], digits: int, fields: Tuple[str, ...]) -> List[Dict[str, Any]]:
    """Round prices to the instrument's digits, so 1.08872 never leaves as
    1.0887200000000001 (the live ticks are rounded the same way)."""
    if digits > 0:
        for row in rows:
            for field in fields:
                row[field] = round(row[field], digits)
    return rows


# ---------------------------------------------------------------------------
# Bridge
# ---------------------------------------------------------------------------


class FeedBridge:
    """Serves one broker session to the Go API over the bridge protocol.

    Subclasses set ``source`` (the feed name, "fxcm") and ``timeframes`` (the
    app timeframes the session answers), and assign ``session`` and ``pinned``
    (bridge names streamed even without a browser) in ``__init__``.
    """

    source = ""
    timeframes: Tuple[str, ...] = ()

    def __init__(self, session: Any = None, pinned: Iterable[str] = ()) -> None:
        self.session = session
        self.pinned = tuple(pinned)
        self.clients: Set[Any] = set()
        self.stream: Set[str] = set()
        self.tasks: Dict[Tuple[int, str], "asyncio.Task[None]"] = {}
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self._dirty: Set[str] = set()
        self._dirty_lock = threading.Lock()
        self._catalog_changed_at = 0.0

    # -- session threads -> event loop --------------------------------------

    def offer_changed(self, name: str) -> None:
        """A quote changed (any thread)."""
        with self._dirty_lock:
            self._dirty.add(name)

    def catalog_changed(self) -> None:
        """An instrument joined the catalog (any thread)."""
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

    def state_changed(self, connected: bool) -> None:
        """The session connected or lost its connection (any thread)."""
        loop = self.loop
        if loop is not None:
            asyncio.run_coroutine_threadsafe(self._on_state(connected), loop)

    async def _on_state(self, connected: bool) -> None:
        if connected:
            self._set_stream(self._resolve_stream(self.stream | set(self.pinned)))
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

    # -- messages ------------------------------------------------------------

    def catalog_message(self) -> str:
        return feed_protocol.symbols_message(self.source, self.session.catalog(), sorted(self.stream))

    def _resolve_stream(self, symbols: Iterable[Any]) -> Set[str]:
        resolved = set()
        for symbol in symbols:
            name = self.session.resolve(str(symbol or ""))
            if name:
                resolved.add(name)
        return resolved

    def _set_stream(self, names: Set[str]) -> None:
        self.stream = names
        follow = getattr(self.session, "stream_changed", None)
        if follow is not None:
            follow(set(names))

    async def broadcast(self, message: str) -> None:
        for client in tuple(self.clients):
            try:
                await client.send(message)
            except Exception as exc:  # noqa: BLE001 - keep the sidecar alive.
                LOG.warning("dropping failed websocket client: %s", exc)
                self.clients.discard(client)

    async def register_client(self, websocket: Any, _path: str = "") -> None:
        self.clients.add(websocket)
        LOG.info("%s client connected clients=%d", self.source, len(self.clients))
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
            LOG.info("%s client disconnected clients=%d", self.source, len(self.clients))

    async def handle(self, websocket: Any, raw: str) -> None:
        try:
            message = json.loads(raw)
        except ValueError:
            LOG.warning("ignoring invalid client JSON")
            return
        kind = message.get("type")
        if kind in ("stream.set", "stream.subscribe"):
            requested = self._resolve_stream(message.get("symbols") or [])
            pinned = self._resolve_stream(self.pinned)
            wanted = requested | pinned if kind == "stream.set" else self.stream | requested
            added = wanted - self.stream
            changed = wanted != self.stream
            if changed:
                self._set_stream(wanted)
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

    def _name(self, symbol: str) -> str:
        """Bridge name of a requested symbol; unknown names keep their spelling
        so the error names them."""
        return self.session.resolve(symbol) or "".join(symbol.split()).replace("/", "").replace("_", "").upper()

    async def history_message(self, request: feed_protocol.HistoryRequest) -> str:
        name = self._name(request.symbol)
        limit = feed_protocol.clamp_history_limit(request.limit)
        payload = feed_protocol.history_payload(self.source, request.request_id, name, request.timeframe, request.around)
        error = feed_protocol.history_request_error(
            name, request.timeframe, self.timeframes, request.before, request.around
        )
        if error:
            payload["error"] = error
            return feed_protocol.dumps(payload)
        latest = request.before == 0 and request.around == 0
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
            tick_time = 0
            if latest:
                tick_time = await self.session.history_workers.run(
                    feed_workers.PRIORITY_CONTROL, self.session.tick_time, name
                )
        except Exception as exc:  # noqa: BLE001 - answer the request with the error.
            payload["error"] = str(exc) or type(exc).__name__
            return feed_protocol.dumps(payload)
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
            LOG.warning("failed to send %s history symbol=%s timeframe=%s: %s",
                        self.source, request.symbol, request.timeframe, exc)

    async def backfill_messages(self, message: Dict[str, Any]) -> List[Dict[str, Any]]:
        request_id = str(message.get("id") or "")
        name = self._name(str(message.get("symbol") or ""))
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
            LOG.warning("%s tick backfill failed symbol=%s: %s", self.source, name, exc)
            return [dict(base, ticks=[], done=True, error=str(exc) or type(exc).__name__)]
        chunks = [ticks[i:i + TICK_BACKFILL_CHUNK] for i in range(0, len(ticks), TICK_BACKFILL_CHUNK)] or [[]]
        LOG.info("%s tick backfill symbol=%s ticks=%d", self.source, name, len(ticks))
        return [dict(base, ticks=chunk, done=index == len(chunks) - 1) for index, chunk in enumerate(chunks)]

    async def send_backfill(self, websocket: Any, message: Dict[str, Any]) -> None:
        messages = await self.backfill_messages(message)
        try:
            for payload in messages:
                await websocket.send(feed_protocol.dumps(payload))
        except Exception as exc:  # noqa: BLE001
            LOG.warning("failed to send %s tick backfill: %s", self.source, exc)

    # -- process -------------------------------------------------------------

    async def serve(self, host: str, port: int, run_session: Callable[[], None],
                    stop_session: Callable[[], None]) -> None:
        """Run the session on its own thread and serve clients until SIGINT/SIGTERM."""
        import websockets  # noqa: WPS433

        self.loop = asyncio.get_running_loop()
        stop = asyncio.Event()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                self.loop.add_signal_handler(sig, stop.set)
            except NotImplementedError:
                pass  # Windows: Ctrl+C raises KeyboardInterrupt around the loop.

        session_thread = threading.Thread(target=run_session, name=self.source + "-session", daemon=True)
        session_thread.start()
        flush_task = None
        try:
            async with websockets.serve(
                self.register_client, host, port, ping_interval=20, ping_timeout=10, max_queue=32
            ):
                LOG.info("%s bridge listening on ws://%s:%d", self.source, host, port)
                flush_task = asyncio.ensure_future(self.flush_ticks(stop))
                await stop.wait()
        finally:
            stop.set()
            if flush_task is not None:
                flush_task.cancel()
            stop_session()
            session_thread.join(timeout=10)
            self.session.history_workers.shutdown(wait=False, cancel_futures=True)
            LOG.info("%s bridge stopped", self.source)


def run_forever(main: Callable[[], Any], label: str) -> None:
    """Run a sidecar's async main until it stops or Ctrl+C."""
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        LOG.info("%s bridge interrupted", label)
