#!/usr/bin/env python3
"""CLI dla tv-live — stream swiec i wskaznikow z TradingView.

Uzycie:
    tv-live stream FX:EURUSD 5m
    tv-live stream FX:EURUSD 5m --indicators ema20,ema50,atr14
    tv-live brokers forex
    tv-live brokers crypto
    tv-live brokers all
"""

import argparse
import sys

from .stream import TvLiveStream, INTERVAL_MAP
from .indicators import INDICATORS, resolve_indicator, INDICATOR_HELP
from .brokers import list_brokers, format_broker_table, ALL as ALL_BROKERS


def cmd_stream(args):
    """Komenda 'stream' — uruchamia stream na zywo."""
    from .indicators import ema, atr, rsi

    symbol = args.symbol.upper()
    interval = args.interval

    if interval not in INTERVAL_MAP:
        print(f"Nieznany interval: {interval}")
        print(f"Dostepne: {', '.join(INTERVAL_MAP.keys())}")
        sys.exit(1)

    # Parsuj wskazniki
    indicators = []
    if args.indicators:
        for name in args.indicators.split(","):
            name = name.strip().lower()
            func, kwargs, deps = resolve_indicator(name)
            if func:
                indicators.append((name, func, kwargs))
            else:
                print(f"Nieznany wskaznik: {name}")
                print(INDICATOR_HELP)
                sys.exit(1)

    # Naglowek
    header = f"{'Czas':<20} {'O':<10} {'H':<10} {'L':<10} {'C':<10} {'V':<8}"
    sep = "-" * len(header)
    for ind_name, _, _ in indicators:
        header += f" {' ' + ind_name:<12}"
        sep += "-" * 13
    print(header)
    print(sep)

    def on_candle(bar, history):
        parts = (
            f"{str(bar['time']):<20} "
            f"{bar['open']:<10.5f} {bar['high']:<10.5f} "
            f"{bar['low']:<10.5f} {bar['close']:<10.5f} "
            f"{bar['volume']:<8}"
        )

        import pandas as pd
        df = pd.DataFrame(history)
        close_s = df['close']

        for ind_name, func, kwargs in indicators:
            try:
                if 'df' in ['df']:  # ATR needs full OHLC
                    if ind_name.startswith('atr'):
                        result = atr(df, **kwargs)
                    else:
                        result = func(close_s, **kwargs)
                else:
                    result = func(close_s, **kwargs)

                if isinstance(result, pd.Series):
                    val = result.iloc[-1]
                elif isinstance(result, tuple):
                    val = result[0].iloc[-1]  # MACD line
                else:
                    val = result

                if not pd.isna(val):
                    parts += f" {val:>12.5f}"
                else:
                    parts += f" {'-':>12}"
            except Exception:
                parts += f" {'err':>12}"

        print(parts)

    stream = TvLiveStream(symbol, interval)
    stream.on_candle = on_candle
    stream.start()


def cmd_replay(args):
    """Komenda 'replay' — bar replay symulujacy strategie."""
    from .replay import ReplayEngine

    engine = ReplayEngine(
        symbol=args.symbol.upper(),
        interval=args.interval,
        ema_fast=args.ema_fast,
        ema_slow=args.ema_slow,
        atr_period=args.atr_period,
        sl_mult=args.sl_mult,
        tp_mult=args.tp_mult,
    )

    if args.file:
        engine.load_from_csv(args.file)
    else:
        engine.load_from_websocket(n_bars=args.bars)

    engine.run(verbose=not args.quiet)


def cmd_brokers(args):
    """Komenda 'brokers' — wyswietla liste dostepnych brokerow."""
    asset_type = args.type or "forex"
    if asset_type == "all":
        for at in ["forex", "crypto", "stock", "index"]:
            print(f"\n=== {at.upper()} ===")
            print(format_broker_table(at))
    elif asset_type in ("forex", "crypto", "stock", "index"):
        print(format_broker_table(asset_type))
    else:
        print(f"Nieznany typ: {asset_type}")
        print("Dostepne: forex, crypto, stock, index, all")


def cmd_info(args):
    """Komenda 'info' — pokazuje konfiguracje."""
    print(f"tv-live v0.1.0")
    print(f"  Symbol:     {args.symbol.upper() if args.symbol else 'nie ustawiony'}")
    print(f"  Interval:   {args.interval if args.interval else 'nie ustawiony'}")
    print(f"  Dostepne intervaly: {', '.join(INTERVAL_MAP.keys())}")
    print(INDICATOR_HELP)


def main():
    parser = argparse.ArgumentParser(
        prog="python -m bridge.tv_stream.cli",
        description="Stream swiec i wskaznikow z TradingView — bez Desktop app.",
    )
    sub = parser.add_subparsers(dest="command")

    # Komenda: stream
    p_stream = sub.add_parser("stream", help="Uruchom stream na zywo")
    p_stream.add_argument("symbol", help="Symbol (np. FX:EURUSD, OANDA:GBPUSD)")
    p_stream.add_argument("interval", nargs="?", default="5m",
                          help=f"Interval (domyslnie: 5m). Dostepne: {', '.join(INTERVAL_MAP.keys())}")
    p_stream.add_argument("-i", "--indicators",
                          help="Wskazniki oddzielone przecinkami (np. ema20,atr14,rsi14)")
    p_stream.add_argument("-b", "--broker",
                          help="Prefix brokera (domyslnie FX). Mozna podac np. OANDA zamiast OANDA:EURUSD")
    p_stream.set_defaults(func=cmd_stream)

    # Komenda: replay
    p_replay = sub.add_parser("replay", help="Bar replay — symuluj strategie na historii")
    p_replay.add_argument("symbol", help="Symbol (np. FX:EURUSD)")
    p_replay.add_argument("interval", nargs="?", default="5m",
                          help=f"Interval (domyslnie: 5m)")
    p_replay.add_argument("-f", "--file",
                          help="Plik CSV zamiast pobierania z TV")
    p_replay.add_argument("--ema-fast", type=int, default=20)
    p_replay.add_argument("--ema-slow", type=int, default=50)
    p_replay.add_argument("--atr", type=int, default=14, dest="atr_period")
    p_replay.add_argument("--sl-mult", type=float, default=1.5)
    p_replay.add_argument("--tp-mult", type=float, default=4.0)
    p_replay.add_argument("-q", "--quiet", action="store_true",
                          help="Pokaz tylko sygnaly (bez listy swiec)")
    p_replay.add_argument("-n", "--bars", type=int, default=500,
                          help="Liczba swiec do pobrania (domyslnie: 500, Jackson ma max 500)")
    p_replay.set_defaults(func=cmd_replay)

    # Komenda: brokers
    p_brokers = sub.add_parser("brokers", help="Pokaz liste brokerow")
    p_brokers.add_argument("type", nargs="?", default="forex",
                           help="Typ: forex, crypto, stock, index, all (domyslnie: forex)")
    p_brokers.set_defaults(func=cmd_brokers)

    # Komenda: info
    p_info = sub.add_parser("info", help="Pokaz informacje o konfiguracji")
    p_info.add_argument("symbol", nargs="?")
    p_info.add_argument("interval", nargs="?", default="5m")
    p_info.set_defaults(func=cmd_info)

    args = parser.parse_args()
    if not args.command:
        parser.print_help()
        return

    # Auto-broker: jesli symbol nie ma ':' i nie jest CSV, domyslnie FX
    if hasattr(args, 'symbol') and args.symbol and not args.symbol.endswith('.csv'):
        if ':' not in args.symbol and '/' not in args.symbol:
            broker = getattr(args, 'broker', None) or "FX"
            args.symbol = f"{broker}:{args.symbol}"

    args.func(args)


if __name__ == "__main__":
    main()
