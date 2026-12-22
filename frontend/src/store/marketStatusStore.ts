/**
 * What the market of a symbol is doing now, and what a US stock shows outside
 * its regular session. Derived per symbol, so a reader re-renders only when
 * the answer changes.
 */
import { atom, type Atom } from "jotai";
import { quoteTimeSeconds } from "@/services/market-data/dailyChange";
import { sessionBreakSessionFor } from "@/services/market-data/sessionBreaks";
import { stockPhase, type StockPhase } from "@/services/market-data/stockPhase";
import { findMarketSymbol } from "@/services/market-data/symbols";
import { marketState } from "@/services/symbolDetails/marketState";
import type { RegularSessionQuote } from "@/types";
import { marketQuoteAtom, marketSessionAtom, wallClockAtom } from "./marketDataStore";
import { marketSymbolsAtom } from "./marketSymbolStore";

export const MARKET_STATUS_LABELS: Readonly<Record<StockPhase, string>> = {
  open: "Market open",
  closed: "Market closed",
  pre: "Pre-market",
  post: "Post-market",
  overnight: "Overnight",
  holiday: "Holiday",
};

/** One atom per symbol, so every reader shares it. */
function perSymbol<Value>(create: (symbol: string) => Atom<Value>): (symbol: string) => Atom<Value> {
  const atoms = new Map<string, Atom<Value>>();
  return (symbol) => {
    const key = symbol.trim().toUpperCase();
    let selected = atoms.get(key);
    if (!selected) {
      selected = create(key);
      atoms.set(key, selected);
    }
    return selected;
  };
}

const symbolSessionAtom = perSymbol((symbol) =>
  atom((get) => {
    const meta = findMarketSymbol(get(marketSymbolsAtom), symbol);
    return meta && { meta, session: sessionBreakSessionFor(meta) };
  }),
);

/** Null for symbols without a stock trading calendar. */
const stockPhaseAtom = perSymbol((symbol) =>
  atom((get) => {
    const session = get(symbolSessionAtom(symbol))?.session;
    return session?.tradingDay ? stockPhase(session, get(wallClockAtom) / 1000) : null;
  }),
);

/** Null when nothing tells whether the market trades. Crypto exchanges never close. */
export const marketStatusAtom = perSymbol<StockPhase | null>((symbol) =>
  atom((get) => {
    const known = get(symbolSessionAtom(symbol));
    if (!known) return null;
    const { meta, session } = known;
    if (meta.provider === "binance" || meta.provider === "binance-futures") return "open";
    const phase = get(stockPhaseAtom(symbol))?.phase;
    if (phase && phase !== "open") return phase;
    const quote = get(marketQuoteAtom(symbol));
    const state = marketState({
      reported: get(marketSessionAtom(symbol))?.state,
      quoteTime: quote && quoteTimeSeconds(quote),
      now: get(wallClockAtom) / 1000,
      session,
      dailyBreak: meta.assetClass !== "forex",
    });
    return state === "open" || state === "closed" ? state : null;
  }),
);

export interface OffHoursPrices {
  regular: RegularSessionQuote;
  /** The live price and the session it trades in; none while the market is closed. */
  extended?: { phase: ExtendedPhase; last: number };
}

export type ExtendedPhase = "pre" | "post" | "overnight";

/** Null while a symbol has one price: its session is open, or it is no US stock. */
export const offHoursPricesAtom = perSymbol<OffHoursPrices | null>((symbol) =>
  atom((get) => {
    const quote = get(marketQuoteAtom(symbol));
    if (!quote?.regular) return null;
    const { regular, last } = quote;
    const span = get(stockPhaseAtom(symbol));
    const phase = span?.phase;
    const trades = phase === "pre" || phase === "post" || phase === "overnight";
    return trades && quoteTimeSeconds(quote) >= span!.start
      ? { regular, extended: { phase, last } }
      : { regular };
  }),
);
