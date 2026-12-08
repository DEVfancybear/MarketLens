"""Bar replay mode — przechodzi przez historie swieca po swiecy i aplikuje strategie."""

import datetime
import pandas as pd
from .stream import TvLiveStream, INTERVAL_MAP
from .indicators import ema, atr
from .brokers import FOREX_BROKERS


class ReplayEngine:
    """Symuluje przejscie przez dane historyczne swieca po swiecy.

    Kazda swieca jest "widziana" tylko raz — wskazniki liczone sa narastajaco,
    tak samo jak dzialaja w czasie rzeczywistym. To NIE jest backtest na pelnej
    historii (taki jak TV Strategy Tester), tylko wierna symulacja live.
    """

    def __init__(self, symbol: str, interval: str = "5m",
                 ema_fast: int = 20, ema_slow: int = 50,
                 atr_period: int = 14, sl_mult: float = 1.5, tp_mult: float = 4.0,
                 tick: float = 0.00001):
        self.symbol = symbol.upper()
        self.interval_code = INTERVAL_MAP.get(interval, interval)
        self.ema_fast = ema_fast
        self.ema_slow = ema_slow
        self.atr_period = atr_period
        self.sl_mult = sl_mult
        self.tp_mult = tp_mult
        self.tick = tick

        self.bars = []          # lista dictow {time, open, high, low, close, volume}
        self.signals = []       # lista wygenerowanych sygnalow
        self._position = None   # 'long' | 'short' | None
        self._position_entry = None

    # ─── Data loading ──────────────────────────────────────────

    def load_from_csv(self, path: str):
        """Laduje swiece z pliku CSV (format CandlesDownloaderTMK)."""
        df = pd.read_csv(path)
        for _, row in df.iterrows():
            self.bars.append({
                'time': pd.Timestamp(row['time']),
                'open': row['open'], 'high': row['high'],
                'low': row['low'], 'close': row['close'],
                'volume': row.get('volume', 0),
            })
        print(f"[+] Zaladowano {len(self.bars)} swiec z {path}")

    def load_from_websocket(self, n_bars: int = 500):
        """Laduje swiece bezposrednio z TradingView WebSocket."""
        from websocket import create_connection
        import json, re, random, string, time

        WS_URL = "wss://data.tradingview.com/socket.io/websocket?from=chart%2F&date="
        WS_HEADERS = {"Origin": "https://www.tradingview.com"}

        def _send(ws, func, args):
            msg = f"~m~{len(json.dumps({'m': func, 'p': args}, separators=(',', ':')))}~m~"
            msg += json.dumps({'m': func, 'p': args}, separators=(',', ':'))
            ws.send(msg)

        print(f"[.] Pobieranie {n_bars} swiec {self.symbol} {self.interval_code}...")
        ws = create_connection(WS_URL, headers=WS_HEADERS, timeout=30)
        cs = 'cs_' + ''.join(random.choice(string.ascii_lowercase + string.digits) for _ in range(12))
        _send(ws, 'set_auth_token', ['unauthorized_user_token'])
        _send(ws, 'chart_create_session', [cs, ''])
        _send(ws, 'resolve_symbol', [cs, 'symbol_1', f'={{"symbol":"{self.symbol}"}}'])
        _send(ws, 'create_series', [cs, 's1', 's1', 'symbol_1', self.interval_code, n_bars])

        # Czytaj az serwer zglosi koniec serii (series_completed) lub blad;
        # 20s to tylko limit bezpieczenstwa, a nie staly czas oczekiwania.
        raw_data = ''
        deadline = time.time() + 20
        while True:
            remaining = deadline - time.time()
            if remaining <= 0:
                print("[!] Przekroczono limit 20s — serwer nie wyslal series_completed")
                break
            ws.settimeout(remaining)
            try:
                chunk = ws.recv()
            except Exception:
                break
            raw_data += chunk
            if '"m":"series_completed"' in chunk:
                break
            if '"m":"symbol_error"' in chunk or '"m":"critical_error"' in chunk \
                    or '"m":"series_error"' in chunk:
                print(f"[!] Blad serwera: {chunk[:200]}")
                break
        ws.close()

        messages = re.findall(r'~m~\d+~m~({.+?})(?=~m~\d+~m~|$)', raw_data, re.DOTALL)
        raw_bars = []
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
                        raw_bars.append(item['v'])
            except (json.JSONDecodeError, KeyError, IndexError):
                continue

        raw_bars.sort(key=lambda x: x[0])
        seen = set()
        for ts, o, h, l, c, v in raw_bars:
            if ts not in seen:
                seen.add(ts)
                self.bars.append({
                    'time': datetime.datetime.fromtimestamp(ts),
                    'open': o, 'high': h, 'low': l, 'close': c, 'volume': v,
                })
        print(f"[+] Pobrano {len(self.bars)} unikalnych swiec")

    # ─── Strategy logic ────────────────────────────────────────

    def _round_tick(self, val: float) -> float:
        return round(val / self.tick) * self.tick

    def run(self, verbose: bool = True) -> list:
        """Przechodzi przez wszystkie swiece i generuje sygnaly."""
        if len(self.bars) < self.ema_slow + 3:
            print(f"[!] Za malo swiec ({len(self.bars)}), potrzeba min. {self.ema_slow + 3}")
            return []

        if verbose:
            print()
            print(f"{'Czas':<22} {'Close':<10} {'EMA'+str(self.ema_fast):<10} {'EMA'+str(self.ema_slow):<10} {'Event'}")
            print("-" * 75)

        for i in range(len(self.bars)):
            if i < self.ema_slow:
                continue  # za malo danych do obliczenia wskaznikow

            # Narastajace dane (tylko do obecnej swiecy)
            seen = self.bars[:i + 1]
            df = pd.DataFrame(seen)
            close_s = df['close']
            e_fast = ema(close_s, self.ema_fast)
            e_slow = ema(close_s, self.ema_slow)
            a = atr(df, self.atr_period)

            if len(e_fast) < 3 or len(e_slow) < 3 or len(a) < 2:
                continue

            # EMA na poprzedniej swiecy (indeks -2 w seen, bo -1 to biezaca)
            e20_p2, e20_p1 = e_fast.iloc[-3], e_fast.iloc[-2]
            e50_p2, e50_p1 = e_slow.iloc[-3], e_slow.iloc[-2]

            # Crossover / crossunder na PRZEDOSTATNIEJ swiecy (Pine Script [1])
            crossover = (e20_p2 < e50_p2) and (e20_p1 > e50_p1)
            crossunder = (e20_p2 > e50_p2) and (e20_p1 < e50_p1)

            bar = seen[-1]
            atr_val = a.iloc[-2]  # ATR na swiecy sygnalu
            entry_price = self._round_tick(bar['close'])

            event = None

            # Reversal — zamknij przeciwna pozycje
            if self._position == 'short' and crossover:
                self.signals.append({
                    'time': bar['time'], 'action': 'CLOSE_SHORT',
                    'price': entry_price,
                    'reason': f'EMA{self.ema_fast}/{self.ema_slow} crossover',
                })
                self._position = None
                event = "[CLOSE SHORT]"

            elif self._position == 'long' and crossunder:
                self.signals.append({
                    'time': bar['time'], 'action': 'CLOSE_LONG',
                    'price': entry_price,
                    'reason': f'EMA{self.ema_fast}/{self.ema_slow} crossunder',
                })
                self._position = None
                event = "[CLOSE LONG]"

            # Nowe pozycje
            if self._position is None:
                if crossover:
                    sl = self._round_tick(entry_price - atr_val * self.sl_mult)
                    tp = self._round_tick(entry_price + atr_val * self.tp_mult)
                    self.signals.append({
                        'time': bar['time'], 'action': 'LONG',
                        'entry': entry_price, 'sl': sl, 'tp': tp,
                        'atr': round(atr_val, 6),
                    })
                    self._position = 'long'
                    self._position_entry = entry_price
                    event = f">>> LONG <<<"

                elif crossunder:
                    sl = self._round_tick(entry_price + atr_val * self.sl_mult)
                    tp = self._round_tick(entry_price - atr_val * self.tp_mult)
                    self.signals.append({
                        'time': bar['time'], 'action': 'SHORT',
                        'entry': entry_price, 'sl': sl, 'tp': tp,
                        'atr': round(atr_val, 6),
                    })
                    self._position = 'short'
                    self._position_entry = entry_price
                    event = f">>> SHORT <<<"

            if verbose:
                e20_s = f"{e20_p1:.5f}" if not pd.isna(e20_p1) else "-"
                e50_s = f"{e50_p1:.5f}" if not pd.isna(e50_p1) else "-"
                ev_s = event or ""
                print(f"{str(bar['time']):<22} {bar['close']:<10.5f} {e20_s:<10} {e50_s:<10} {ev_s}")

        if self.signals:
            self._print_summary()

        return self.signals

    def _print_summary(self):
        """Wypisuje podsumowanie sygnalow."""
        print()
        print("=" * 75)
        print("  PODSUMOWANIE SYGNALOW")
        print("=" * 75)
        longs = [s for s in self.signals if s['action'] == 'LONG']
        shorts = [s for s in self.signals if s['action'] == 'SHORT']
        closes = [s for s in self.signals if s['action'].startswith('CLOSE')]
        print(f"  LONG:  {len(longs)}")
        print(f"  SHORT: {len(shorts)}")
        print(f"  CLOSE: {len(closes)}")
        print(f"  RAZEM: {len(self.signals)}")
        print()

        for s in self.signals:
            if s['action'] in ('LONG', 'SHORT'):
                print(
                    f"  {str(s['time']):<22} {s['action']:<6} "
                    f"E={s['entry']:.5f}  SL={s['sl']:.5f}  TP={s['tp']:.5f}"
                )
            else:
                print(
                    f"  {str(s['time']):<22} {s['action']:<11} "
                    f"@ {s['price']:.5f}  ({s['reason']})"
                )
        print()
