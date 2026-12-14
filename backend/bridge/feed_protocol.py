"""Bridge protocol shared by every broker sidecar (MT5, FXCM, ...).

The Go API talks to each broker through one loopback WebSocket sidecar and one
generic service (``internal/brokerfeed``). Every sidecar speaks this protocol:

Sidecar -> Go
    ``symbols``         catalog + stream set, sent on connect and on changes
    ``tick``            one bid/ask quote of a streamed symbol
    ``history``         answer to ``history.request`` (``request_id``)
    ``ticks_backfill``  chunks answering ``ticks.backfill``
    ``market_status``   optional session observations

Go -> sidecar
    ``stream.set`` / ``stream.subscribe``  which symbols to stream
    ``history.request`` / ``history.cancel``
    ``ticks.backfill``

This module holds what does not depend on the broker SDK: timeframes, the
freshness proof of a latest window, the cursor/Go-to shaping of a history
answer and the message builders. It must stay importable on Python 3.7 (the
oldest interpreter a broker SDK wheel needs), so no newer syntax here.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

# Nominal bar lengths used by freshness and Go-to look-ahead policy. "1m" is
# one minute while "1M" is one month; monthly freshness itself is calendar
# based in minimum_fresh_bar_time rather than derived from this 31-day value.
TIMEFRAME_SECONDS: Dict[str, int] = {
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1H": 3600,
    "2H": 7200,
    "4H": 14400,
    "1D": 86400,
    "1W": 604800,
    "1M": 2678400,
}

_TIMEFRAME_ALIASES = {
    "1MIN": "1m",
    "3MIN": "3m",
    "5MIN": "5m",
    "15MIN": "15m",
    "30MIN": "30m",
    "1H": "1H",
    "2H": "2H",
    "4H": "4H",
    "1D": "1D",
    "1W": "1W",
    "1M": "1M",
}

MAX_HISTORY_BARS = 5000
LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost"}


@dataclass(frozen=True)
class HistoryFreshness:
    """Freshness evidence for one latest window.

    ``known`` is false when the broker gave no live tick reference. In that
    case the bridge must not label usable history stale merely because it
    cannot prove which bar is current.
    """

    known: bool
    stale: bool
    last_bar_time: int = 0
    minimum_fresh_bar_time: int = 0


@dataclass(frozen=True)
class HistoryRequest:
    """A parsed ``history.request`` message."""

    request_id: str
    symbol: str
    timeframe: str
    limit: int
    before: int
    around: int
    refresh: bool


def env_bool(key: str, fallback: bool) -> bool:
    raw = os.getenv(key)
    if raw is None:
        return fallback
    return raw.strip().lower() in {"1", "true", "yes", "y", "on"}


def parse_symbols(raw: str) -> Tuple[str, ...]:
    symbols: List[str] = []
    seen = set()
    for item in raw.split(","):
        symbol = item.strip().upper()
        if not symbol or symbol in seen:
            continue
        seen.add(symbol)
        symbols.append(symbol)
    return tuple(symbols)


def parse_timeframes(raw: str, supported: Iterable[str]) -> Tuple[str, ...]:
    """Comma-separated timeframes ("1m,15m,1H") the broker supports."""
    allowed = set(supported)
    timeframes: List[str] = []
    seen = set()
    for item in raw.split(","):
        key = item.strip()
        if not key:
            continue
        normalized = _TIMEFRAME_ALIASES.get(key.upper(), key)
        if normalized in allowed and normalized not in seen:
            seen.add(normalized)
            timeframes.append(normalized)
    return tuple(timeframes)


def require_loopback(host: str, variable: str) -> None:
    if host.lower() not in LOOPBACK_HOSTS:
        raise ValueError(
            variable
            + " must be loopback; the stream protocol has no remote authentication"
        )


def minimum_fresh_bar_time(tick_time: int, timeframe: str, tf_seconds: int) -> int:
    """Return the oldest bar-open timestamp that can still be the current bar.

    Fixed-duration bars are broker aligned, so comparing age is safer than
    snapping the UTC epoch. A current bar must have opened less than one full
    interval before the newest tick. Monthly bars need calendar handling; the
    two-day allowance covers broker UTC offsets around the first day without
    accepting the previous month's bar.
    """
    if tick_time <= 0 or tf_seconds <= 0:
        return 0
    if timeframe == "1M":
        tick_dt = datetime.fromtimestamp(tick_time, timezone.utc)
        month_start = datetime(tick_dt.year, tick_dt.month, 1, tzinfo=timezone.utc)
        return max(1, int(month_start.timestamp()) - (2 * 86400))
    return max(1, tick_time - tf_seconds + 1)


def assess_freshness(last_bar_time: int, tick_time: int, timeframe: str) -> HistoryFreshness:
    """Compare a latest window's newest bar with the broker's newest tick."""
    tf_seconds = TIMEFRAME_SECONDS.get(timeframe, 0)
    if tf_seconds <= 0 or tick_time <= 0:
        return HistoryFreshness(False, False, last_bar_time, 0)
    minimum = minimum_fresh_bar_time(tick_time, timeframe, tf_seconds)
    return HistoryFreshness(True, last_bar_time < minimum, last_bar_time, minimum)


def _int_field(message: Dict[str, Any], key: str, fallback: int) -> int:
    try:
        return int(message.get(key) or fallback)
    except (TypeError, ValueError):
        return fallback


def parse_history_request(message: Dict[str, Any]) -> HistoryRequest:
    return HistoryRequest(
        request_id=str(message.get("id") or ""),
        symbol=str(message.get("symbol") or "").strip(),
        timeframe=str(message.get("timeframe") or "15m").strip(),
        limit=_int_field(message, "limit", 1500),
        before=_int_field(message, "before", 0),
        around=_int_field(message, "around", 0),
        refresh=message.get("refresh") is True,
    )


def clamp_history_limit(limit: int) -> int:
    return max(1, min(int(limit or 1500), MAX_HISTORY_BARS))


def dumps(payload: Dict[str, Any]) -> str:
    return json.dumps(payload, separators=(",", ":"))


def symbols_message(
    source: str,
    catalog: List[Dict[str, Any]],
    stream_symbols: Iterable[str],
) -> str:
    return dumps(
        {
            "type": "symbols",
            "source": source,
            "count": len(catalog),
            "stream_symbols": list(stream_symbols),
            "symbols": catalog,
        }
    )


def tick_payload(
    source: str,
    symbol: str,
    bid: float,
    ask: float,
    time_msc: int,
) -> Dict[str, Any]:
    return {
        "type": "tick",
        "source": source,
        "symbol": symbol,
        "bid": float(bid),
        "ask": float(ask),
        "timestamp": int(time_msc // 1000),
        "time_msc": int(time_msc),
    }


def history_payload(
    source: str,
    request_id: str,
    symbol: str,
    timeframe: str,
    around: int = 0,
) -> Dict[str, Any]:
    payload: Dict[str, Any] = {
        "type": "history",
        "source": source,
        "request_id": request_id,
        "symbol": symbol,
        "timeframe": timeframe,
        "candles": [],
    }
    if around > 0:
        payload["requested_time"] = around
    return payload


def history_request_error(
    symbol: str,
    timeframe: str,
    supported: Iterable[str],
    before: int,
    around: int,
) -> Optional[str]:
    """The error of a request the broker cannot answer, or None."""
    if not symbol:
        return "symbol is required"
    if timeframe not in set(supported):
        return "unsupported timeframe: " + timeframe
    if before > 0 and around > 0:
        return "before and around cannot be used together"
    return None


def shape_history_response(
    payload: Dict[str, Any],
    candles: List[Dict[str, Any]],
    limit: int,
    before: int = 0,
    around: int = 0,
    refresh: bool = False,
    tick_time: int = 0,
) -> Dict[str, Any]:
    """Fill a history answer from candles the broker returned.

    ``candles`` are ``{time, open, high, low, close, volume}`` dicts. A
    ``before`` page must have been read with ``limit + 1`` bars: the extra bar
    tells an exactly-full boundary from a page with more history to the left.
    A latest window (no cursor) carries the freshness proof against
    ``tick_time``, the broker's newest tick in UTC seconds (0 = unknown).
    """
    candles = sorted(candles, key=lambda row: int(row["time"]))
    cursor_has_more: Optional[bool] = None
    if before > 0 and candles:
        # Keep the strict cursor contract even if the broker returns a
        # boundary/future row despite the strict-before request.
        candles = [row for row in candles if int(row["time"]) < before]
        if candles:
            cursor_has_more = len(candles) > limit
            if cursor_has_more:
                candles = candles[-limit:]

    payload["candles"] = candles
    if before == 0 and around == 0:
        last_bar_time = max((int(row["time"]) for row in candles), default=0)
        freshness = assess_freshness(last_bar_time, tick_time, str(payload.get("timeframe", "")))
        payload["freshness_known"] = freshness.known
        payload["stale"] = freshness.known and freshness.stale
        if freshness.last_bar_time > 0:
            payload["last_bar_time"] = freshness.last_bar_time
        if freshness.minimum_fresh_bar_time > 0:
            payload["minimum_fresh_bar_time"] = freshness.minimum_fresh_bar_time
        if refresh and freshness.known and freshness.stale:
            payload["refresh_exhausted"] = True
    if cursor_has_more is not None:
        # An empty page stays unannotated: a cold broker page is
        # indistinguishable from the start of history and must stay retryable.
        payload["has_more"] = cursor_has_more
    if around > 0:
        resolved = next(
            (int(row["time"]) for row in candles if int(row["time"]) >= around),
            0,
        )
        if resolved > 0:
            payload["resolved_time"] = resolved
    return payload


def split_around(limit: int) -> Tuple[int, int]:
    """Bars left and right of a Go-to target."""
    limit = clamp_history_limit(limit)
    left = limit // 2
    return left, max(1, limit - left)


def around_lookahead(timeframe: str, right_count: int) -> Tuple[int, int]:
    """Initial and maximum forward range (seconds) to find bars after a target."""
    tf_seconds = max(1, TIMEFRAME_SECONDS.get(timeframe, 60))
    lookahead = max(tf_seconds * right_count, tf_seconds)
    return lookahead, max(14 * 86400, lookahead * 4)
