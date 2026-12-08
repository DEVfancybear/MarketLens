"""Wskazniki techniczne liczone lokalnie z danych OHLCV.

Wszystkie implementacje uzywaja tych samych formu co Pine Script v5
(ta.ema, ta.atr, ta.rsi, itd.) — potwierdzone przez porownanie z TV.
"""

import pandas as pd
import numpy as np


def ema(series: pd.Series, period: int) -> pd.Series:
    """EMA — Exponential Moving Average (identyczna z ta.ema w Pine Script)."""
    return series.ewm(span=period, adjust=False).mean()


def sma(series: pd.Series, period: int) -> pd.Series:
    """SMA — Simple Moving Average."""
    return series.rolling(window=period).mean()


def rma(series: pd.Series, period: int) -> pd.Series:
    """RMA — Wilder's Moving Average (alpha=1/period, uzywana w ATR i RSI)."""
    return series.ewm(alpha=1 / period, adjust=False).mean()


def atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    """ATR — Average True Range (RMA/Wilder's = identyczna z ta.atr)."""
    high, low, close = df['high'], df['low'], df['close']
    tr = pd.concat([
        high - low,
        (high - close.shift()).abs(),
        (low - close.shift()).abs(),
    ], axis=1).max(axis=1)
    return rma(tr, period)


def rsi(close: pd.Series, period: int = 14) -> pd.Series:
    """RSI — Relative Strength Index (RMA/Wilder's = identyczny z ta.rsi)."""
    delta = close.diff()
    gain = delta.clip(lower=0)
    loss = (-delta).clip(lower=0)
    avg_gain = rma(gain, period)
    avg_loss = rma(loss, period)
    rs = avg_gain / avg_loss.replace(0, float('nan'))
    return 100 - (100 / (1 + rs))


def macd(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9):
    """MACD — zwraca (macd_line, signal_line, histogram)."""
    ema_fast = ema(close, fast)
    ema_slow = ema(close, slow)
    macd_line = ema_fast - ema_slow
    signal_line = ema(macd_line, signal)
    histogram = macd_line - signal_line
    return macd_line, signal_line, histogram


def bollinger_bands(close: pd.Series, period: int = 20, std_dev: float = 2.0):
    """Bollinger Bands — zwraca (middle, upper, lower)."""
    middle = sma(close, period)
    std = close.rolling(window=period).std()
    upper = middle + std_dev * std
    lower = middle - std_dev * std
    return middle, upper, lower


def vwap(df: pd.DataFrame) -> pd.Series:
    """VWAP — Volume Weighted Average Price (narastajaco od poczatku serii)."""
    cumulative_pv = (df['close'] * df['volume']).cumsum()
    cumulative_v = df['volume'].cumsum()
    return cumulative_pv / cumulative_v


# Slownik wszystkich dostepnych wskaznikow dla CLI
INDICATORS = {
    "ema": (ema, ["close"], "period"),
    "sma": (sma, ["close"], "period"),
    "atr": (atr, ["df"], "period"),
    "rsi": (rsi, ["close"], "period"),
    "macd": (macd, ["close"], "fast slow signal"),
    "bb": (bollinger_bands, ["close"], "period std_dev"),
    "vwap": (vwap, ["df"], ""),
}


def resolve_indicator(name: str):
    """Rozpoznaje nazwe wskaznika (np. 'ema20' -> (func, kwargs))."""
    import re
    # ema20 -> ema, period=20
    m = re.match(r'^([a-z]+)(\d+)$', name.lower())
    if m:
        base, period = m.group(1), int(m.group(2))
        if base in INDICATORS:
            func, deps, _ = INDICATORS[base]
            return func, {'period': period}, deps
    return None, {}, []


INDICATOR_HELP = """
Dostepne wskazniki (mozna podawac z liczba, np. ema20, atr14):

  emaN    EMA — Exponential Moving Average (N=okres)
  smaN    SMA — Simple Moving Average
  atrN    ATR — Average True Range
  rsiN    RSI — Relative Strength Index
  macd    MACD — Moving Average Convergence Divergence
  bb      Bollinger Bands
  vwap    Volume Weighted Average Price
"""
