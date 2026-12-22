"use client";
/**
 * Symbol details under the watchlist: TradingView's widget-bar "Details",
 * measured on tradingview.com 2026-12-22 (metrics in globals.css "Symbol
 * details"). It follows the chart's symbol. Only sections MarketLens has real
 * data for exist here; everything is computed from the live quote and the
 * feed's own bars.
 */
import { useDeferredValue, useMemo, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Dropdown } from "@/components/ui/Dropdown";
import { Check } from "@/components/ui/icons";
import { SymbolLogo } from "@/components/watchlist/SymbolLogo";
import {
  changeTone,
  fmtChg,
  fmtChgPct,
  hasPipDigit,
  LivePriceText,
  useChangedDigits,
  useThrottledQuote,
} from "@/components/watchlist/livePrice";
import { useQuote } from "@/hooks/useQuote";
import { quoteTimeSeconds, tradingHours, type DailySession } from "@/services/market-data/dailyChange";
import { PERPETUAL_SYMBOL_SUFFIX } from "@/services/market-data/backendFeeds";
import { sessionBreakSessionFor } from "@/services/market-data/sessionBreaks";
import { stockPhase, type StockPhaseSpan } from "@/services/market-data/stockPhase";
import {
  averageVolume,
  currentDayBar,
  DAY_SECONDS,
  formatVolume,
  withCurrentDay,
  yearRange,
  type DetailBar,
} from "@/services/symbolDetails/dailyBars";
import { detailPlan, historyDays } from "@/services/symbolDetails/historyFeed";
import { marketState } from "@/services/symbolDetails/marketState";
import { performanceTiles } from "@/services/symbolDetails/performance";
import {
  DETAIL_SECTIONS,
  type SymbolDetailsSettings,
} from "@/services/symbolDetails/panelSettings";
import { seasonalYears } from "@/services/symbolDetails/seasonals";
import { technicalRating } from "@/services/symbolDetails/technicalRating";
import { resolvedChartTimeZoneAtom, symbolAtom } from "@/store/chartStore";
import { marketSessionAtom, wallClockAtom } from "@/store/marketDataStore";
import { useDisplaySymbol, useMarketSymbol } from "@/store/marketSymbolStore";
import { useDetailHistory } from "@/store/symbolDetailsStore";
import { symbolNotesAtom } from "@/store/symbolNotesStore";
import { setSymbolDetailsAtom, symbolDetailsAtom } from "@/store/uiStore";
import type { MarketQuote, MarketSymbol } from "@/types";
import { fmtPrice } from "@/utils/format";
import { SeasonalsChart } from "./SeasonalsChart";
import { SymbolNotesView } from "./SymbolNotesView";
import { TechnicalsGauge } from "./TechnicalsGauge";

export function SymbolDetails() {
  // Deferred: a symbol switch paints the chart first.
  const symbol = useDeferredValue(useAtomValue(symbolAtom));
  const [notesOpen, setNotesOpen] = useState(false);
  const label = useDisplaySymbol(symbol);
  if (!symbol) return null;
  if (notesOpen) {
    return (
      <section className="sd-root" aria-label="Symbol details">
        <SymbolNotesView key={symbol} symbol={symbol} label={label} onBack={() => setNotesOpen(false)} />
      </section>
    );
  }
  return (
    <section className="sd-root" aria-label="Symbol details">
      <header className="sd-header">
        <SymbolLogo id={symbol} size={24} />
        <span className="sd-symbol" data-no-translate>
          {label}
        </span>
        <button
          type="button"
          className="wl-header-button focus-ring"
          aria-label="Add note"
          title="Add note"
          onClick={() => setNotesOpen(true)}
        >
          <svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
            <path d="M15 6H7.5C6.67 6 6 6.67 6 7.5v13c0 .83.67 1.5 1.5 1.5h13c.83 0 1.5-.67 1.5-1.5V16h1v4.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 5 20.5v-13A2.5 2.5 0 0 1 7.5 5H15v1Z" />
            <path
              fillRule="evenodd"
              d="M22.41 5.7a2 2 0 0 0-2.82 0L11 14.3V18h3.7l8.6-8.59a2 2 0 0 0 0-2.82l-.89-.88Zm-2.12.71a1 1 0 0 1 1.42 0l.88.88a1 1 0 0 1 0 1.42l-.59.58L19.7 7l.6-.59Zm1 3.59-7 7H12v-2.3l7-7 2.3 2.3Z"
            />
          </svg>
        </button>
        <SectionsMenu />
      </header>
      {/* Keyed: a new symbol starts at the top, without the old one's tick colours. */}
      <DetailsBody key={symbol} symbol={symbol} onOpenNotes={() => setNotesOpen(true)} />
    </section>
  );
}

function SectionsMenu() {
  const { sections } = useAtomValue(symbolDetailsAtom);
  const update = useSetAtom(setSymbolDetailsAtom);
  return (
    <Dropdown
      align="right"
      width={155}
      className="tv-menu-glass sd-menu"
      trigger={(open) => (
        <button
          type="button"
          className="wl-header-button focus-ring"
          aria-label="Symbol details settings"
          aria-haspopup="menu"
          aria-expanded={open}
          title="More"
        >
          <svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
            <path d="M7.5 13a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM5 14.5a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0zm9.5-1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 14.5a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0zm9.5-1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM19 14.5a2.5 2.5 0 1 1 5 0 2.5 2.5 0 0 1-5 0z" />
          </svg>
        </button>
      )}
    >
      {() => (
        <div role="menu" aria-label="Symbol details settings">
          {DETAIL_SECTIONS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="menuitemcheckbox"
              aria-checked={sections[key]}
              className="tv-menu-item"
              onClick={() => update({ sections: { ...sections, [key]: !sections[key] } })}
            >
              <span className="wl-menu-check" data-checked={sections[key]}>
                {sections[key] && <Check size={14} strokeWidth={2.4} />}
              </span>
              {label}
            </button>
          ))}
        </div>
      )}
    </Dropdown>
  );
}

function DetailsBody({ symbol, onOpenNotes }: { symbol: string; onOpenNotes: () => void }) {
  const meta = useMarketSymbol(symbol);
  const quote = useThrottledQuote(useQuote(symbol));
  const { sections } = useAtomValue(symbolDetailsAtom);
  const now = useAtomValue(wallClockAtom) / 1000;
  const session = sessionBreakSessionFor(meta);
  const phase = stockPhase(session, now);
  // Outside its regular session a stock keeps that session's price and days.
  const offHours = phase !== null && phase.phase !== "open";

  const plan = detailPlan(meta);
  const history = useDetailHistory(symbol, plan, meta !== undefined);
  const finished = useMemo(() => historyDays(history, plan, session), [history, plan, session]);
  const seconds = quote ? quoteTimeSeconds(quote) : history.recent[history.recent.length - 1]?.time;
  const price = offHours ? undefined : quote?.last;
  const days = useMemo(() => {
    const today = seconds === undefined ? null : currentDayBar(history.recent, session, seconds);
    return finished.length ? withCurrentDay(finished, today, price) : [];
  }, [finished, history.recent, price, seconds, session]);

  const waiting = plan.year !== null && !history.yearAt;
  const regular = offHours ? closedQuote(days, session) : undefined;
  return (
    <div className="sd-body">
      {meta && <Description meta={meta} />}
      <PriceLine meta={meta} quote={offHours ? (regular ?? (waiting ? undefined : quote)) : quote} />
      {meta && offHours && (
        <OffHours meta={meta} quote={quote} phase={phase} regular={regular} />
      )}
      {meta && !offHours && <MarketStatus meta={meta} quote={quote} session={session} now={now} />}
      {sections.bidAsk && <BidAsk meta={meta} quote={quote} />}
      {sections.volume && <Volume days={days} />}
      {sections.priceRanges && <PriceRanges days={days} meta={meta} />}
      {sections.notes && <LatestNote symbol={symbol} onOpen={onOpenNotes} />}
      {sections.performance && <Performance days={days} />}
      {sections.seasonals && <Seasonals days={days} complete={history.dailyComplete} />}
      {sections.technicals && <Technicals days={days} />}
    </div>
  );
}

/** What a price line shows. */
type PriceView = Pick<MarketQuote, "last" | "change" | "changePct">;

function priceView(last: number, base: number | undefined): PriceView {
  const change = base === undefined ? Number.NaN : last - base;
  return { last, change, changePct: base ? (change / base) * 100 : Number.NaN };
}

/** The last regular session's close against the one before it, and when it closed. */
function closedQuote(days: readonly DetailBar[], session: DailySession | null) {
  const last = days[days.length - 1];
  if (!last) return undefined;
  // Noon UTC is the morning of the same date in New York.
  const hours = tradingHours(session, last.time + DAY_SECONDS / 2);
  return { ...priceView(last.close, days[days.length - 2]?.close), closedAt: hours?.close };
}

/** TradingView's symbol type line, e.g. "Forex", "Commodity • Cfd". */
function symbolKind(meta: MarketSymbol): string[] {
  const broker = meta.provider !== "binance" && meta.provider !== "binance-futures";
  switch (meta.assetClass) {
    case "forex":
      return ["Forex"];
    case "metal":
    case "commodity":
      return ["Commodity", "Cfd"];
    case "index":
      return ["Index", "Cfd"];
    case "stock":
      return ["Stock", "Cfd"];
    case "crypto":
      if (broker) return ["Crypto", "Cfd"];
      return [meta.id.endsWith(PERPETUAL_SYMBOL_SUFFIX) ? "Swap" : "Spot", "Crypto"];
  }
}

function Description({ meta }: { meta: MarketSymbol }) {
  return (
    <>
      <div className="sd-description" data-no-translate>
        <span>{meta.name}</span>
        <span>{meta.exchange}</span>
      </div>
      <div className="sd-kind">
        {symbolKind(meta).map((part) => (
          <span key={part}>{part}</span>
        ))}
      </div>
    </>
  );
}

function PriceLine({
  meta,
  quote,
  extended = false,
}: {
  meta?: MarketSymbol;
  quote?: PriceView;
  /** The smaller second price before and after a stock's regular session. */
  extended?: boolean;
}) {
  const precision = meta?.pricePrecision ?? 2;
  const text = quote ? fmtPrice(quote.last, precision) : "";
  const changed = useChangedDigits(quote?.last, text);
  const tone = changeTone(quote?.change);
  const plus = tone === "up" ? "+" : "";
  return (
    <div className="sd-price" data-extended={extended || undefined} data-no-translate>
      <span className="sd-last">
        <span className="wl-value" data-tone={changed?.flash ? changed.tone : undefined}>
          <LivePriceText text={text} pip={hasPipDigit(meta)} changed={changed} />
        </span>
        {meta?.quote && <span className="sd-currency">{meta.quote}</span>}
      </span>
      <span className="sd-change wl-value" data-tone={tone}>
        <span>{plus + fmtChg(quote?.change, precision)}</span>
        <span>{plus + fmtChgPct(quote?.changePct)}</span>
      </span>
    </div>
  );
}

/** Crypto exchanges never close; see `marketState` for the others. */
function MarketStatus({
  meta,
  quote,
  session,
  now,
}: {
  meta: MarketSymbol;
  quote?: MarketQuote;
  session: DailySession | null;
  now: number;
}) {
  const reported = useAtomValue(marketSessionAtom(meta.id))?.state;
  const exchange = meta.provider === "binance" || meta.provider === "binance-futures";
  const quoteTime = quote && quoteTimeSeconds(quote);
  const state = exchange
    ? "open"
    : marketState({
        reported,
        quoteTime,
        now,
        session,
        dailyBreak: meta.assetClass !== "forex",
      });
  if (state !== "open" && state !== "closed") return null;
  return (
    <div className="sd-status-row">
      <StatusLabel status={state} />
      {state === "closed" && <LastUpdate seconds={quoteTime} />}
    </div>
  );
}

/**
 * A stock outside its regular session, like TradingView: when the price above
 * closed, then the live price against that close and the session it trades in.
 */
function OffHours({
  meta,
  quote,
  phase: { phase, start },
  regular,
}: {
  meta: MarketSymbol;
  quote?: MarketQuote;
  phase: StockPhaseSpan;
  regular?: PriceView & { closedAt?: number };
}) {
  if (phase === "open") return null;
  if (phase === "closed" || phase === "holiday") {
    return (
      <div className="sd-status-row">
        <StatusLabel status={phase} />
        <LastUpdate seconds={regular?.closedAt} />
      </div>
    );
  }
  const quoteTime = quote && quoteTimeSeconds(quote);
  const traded = quoteTime !== undefined && quoteTime >= start;
  return (
    <>
      <LastUpdate seconds={regular?.closedAt} />
      {traded && regular && (
        <PriceLine meta={meta} quote={priceView(quote!.last, regular.last)} extended />
      )}
      <div className="sd-status-row">
        <StatusLabel status={phase} />
        {traded ? <LastUpdate seconds={quoteTime} /> : <span>No trades</span>}
      </div>
    </>
  );
}

const CLOSED_ICON = <rect x="4" y="7" width="10" height="4" rx="2" />;
const MOON_ICON = (
  <path d="M12.57 5.5h-.07a3.5 3.5 0 1 0 .07 7A4.98 4.98 0 0 1 4 9a5 5 0 0 1 8.57-3.5z" />
);
/** TradingView's label and icon of each market status; the colours are in globals.css. */
const STATUS_LABELS = {
  open: ["Market open", <circle key="icon" cx="9" cy="9" r="4" />],
  closed: ["Market closed", CLOSED_ICON],
  pre: [
    "Pre-market",
    <path
      key="icon"
      d="M12.22 11.78A3.47 3.47 0 0 0 9 6.98a3.48 3.48 0 0 0-3.22 4.8 6.97 6.97 0 0 1 6.44 0zM4.18 9.83L2.1 9.28l.33-1.24 2.07.55-.33 1.24zM6.38 6.36l-.9-1.94 1.16-.54.9 1.94-1.16.54zM10.46 5.82l.9-1.94 1.16.54-.9 1.94-1.16-.54zM13.49 8.6l2.07-.56.33 1.24-2.07.55-.33-1.24z"
    />,
  ],
  post: ["Post-market", MOON_ICON],
  overnight: ["Overnight", MOON_ICON],
  holiday: [
    "Holiday",
    <path
      key="icon"
      d="M9.3 9l.9-4.53a1.23 1.23 0 1 0-2.4 0L8.7 9l-.9 4.53a1.23 1.23 0 1 0 2.4 0L9.3 9zM9.15 9.26l4.38-1.48a1.23 1.23 0 1 0-1.21-2.09L8.85 8.74l-4.38 1.48a1.23 1.23 0 1 0 1.21 2.09l3.47-3.05zM9.15 8.74L5.68 5.69a1.23 1.23 0 1 0-1.2 2.09l4.37 1.48 3.47 3.05a1.23 1.23 0 1 0 1.2-2.09L9.16 8.74z"
    />,
  ],
} as const;

/** Keyed by its text: the document localizer translates a text node once. */
function StatusLabel({ status }: { status: keyof typeof STATUS_LABELS }) {
  const [label, icon] = STATUS_LABELS[status];
  return (
    <span key={status} className="sd-status" data-status={status}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
        {icon}
      </svg>
      {label}
    </span>
  );
}

function LastUpdate({ seconds }: { seconds: number | undefined }) {
  const now = useAtomValue(wallClockAtom);
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  if (seconds === undefined) return null;
  const text = `Last update at ${clockLabel(seconds, now / 1000, timeZone)}`;
  return (
    <span key={text} className="sd-updated">
      {text}
    </span>
  );
}

/** "21:59 GMT+7", with the date when that was another day: "Dec 18, 21:59 GMT+7". */
function clockLabel(seconds: number, now: number, timeZone: string): string {
  const day = (time: number) => new Date(time * 1000).toLocaleDateString("en-US", { timeZone });
  return new Date(seconds * 1000).toLocaleString("en-US", {
    timeZone,
    hourCycle: "h23",
    ...(day(seconds) !== day(now) && { month: "short", day: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
}

function BidAsk({ meta, quote }: { meta?: MarketSymbol; quote?: MarketQuote }) {
  const precision = meta?.pricePrecision ?? 2;
  const pip = hasPipDigit(meta);
  if (quote?.bid === undefined || quote.ask === undefined) return null;
  return (
    <div className="sd-bid-ask" data-no-translate>
      <span data-side="bid" title="Bid">
        <LivePriceText text={fmtPrice(quote.bid, precision)} pip={pip} />
      </span>
      <span data-side="ask" title="Ask">
        <LivePriceText text={fmtPrice(quote.ask, precision)} pip={pip} />
      </span>
    </div>
  );
}

function Volume({ days }: { days: readonly DetailBar[] }) {
  const volume = days[days.length - 1]?.volume ?? Number.NaN;
  const average = averageVolume(days);
  const share = volume + average > 0 ? (volume / (volume + average)) * 100 : 0;
  return (
    <div className="sd-volume">
      <div className="sd-volume-labels">
        <span>Volume</span>
        <span>Avg. volume (30D)</span>
      </div>
      <div className="sd-volume-values" data-no-translate>
        <span>{formatVolume(volume)}</span>
        <span>{formatVolume(average)}</span>
      </div>
      <div className="sd-volume-bar" data-empty={!share || undefined}>
        {share > 0 && <span style={{ width: `${share}%` }} />}
      </div>
    </div>
  );
}

function PriceRanges({ days, meta }: { days: readonly DetailBar[]; meta?: MarketSymbol }) {
  const today = days[days.length - 1];
  const year = yearRange(days);
  if (!today || !year) return null;
  const precision = meta?.pricePrecision ?? 2;
  const pip = hasPipDigit(meta);
  const falling = today.close < today.open;
  return (
    <div className="sd-ranges">
      <RangeBar
        title="Day's range"
        low={today.low}
        high={today.high}
        from={Math.min(today.open, today.close)}
        to={Math.max(today.open, today.close)}
        price={today.close}
        falling={falling}
        precision={precision}
        pip={pip}
      />
      <RangeBar
        title="52wk range"
        low={year.low}
        high={year.high}
        from={today.low}
        to={today.high}
        price={today.close}
        falling={falling}
        precision={precision}
        pip={pip}
      />
    </div>
  );
}

function RangeBar({
  title,
  low,
  high,
  from,
  to,
  price,
  falling,
  precision,
  pip,
}: {
  title: string;
  low: number;
  high: number;
  /** The coloured part of the track. */
  from: number;
  to: number;
  price: number;
  falling: boolean;
  precision: number;
  pip: boolean;
}) {
  const share = (value: number) => (high > low ? ((value - low) / (high - low)) * 100 : 50);
  return (
    <div className="sd-range">
      <div className="sd-range-values">
        <span data-no-translate>
          <LivePriceText text={fmtPrice(low, precision)} pip={pip} />
        </span>
        <span className="sd-range-title">{title}</span>
        <span data-no-translate>
          <LivePriceText text={fmtPrice(high, precision)} pip={pip} />
        </span>
      </div>
      <div className="sd-range-track">
        <span
          data-falling={falling}
          style={{ left: `${share(from)}%`, width: `${share(to) - share(from)}%` }}
        />
      </div>
      <svg className="sd-range-arrow" width="12" height="8" viewBox="0 0 12 8" style={{ left: `${share(price)}%` }} aria-hidden="true">
        <path fill="currentColor" d="M10 8H2a1 1 0 0 1-.8-1.6l4-5.33a1 1 0 0 1 1.6 0l4 5.33A1 1 0 0 1 10 8z" />
      </svg>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="sd-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function LatestNote({ symbol, onOpen }: { symbol: string; onOpen: () => void }) {
  const note = useAtomValue(symbolNotesAtom)[symbol]?.[0];
  if (!note) return null;
  return (
    <Section title="Notes">
      <button type="button" className="sd-latest-note focus-ring" onClick={onOpen} data-no-translate>
        {note.text}
      </button>
    </Section>
  );
}

function Performance({ days }: { days: readonly DetailBar[] }) {
  const tiles = useMemo(() => performanceTiles(days), [days]);
  return (
    <Section title="Performance">
      <div className="sd-performance" data-no-translate>
        {tiles.map(({ period, percent, strength }) => (
          <div key={period} className="sd-tile" data-tone={changeTone(percent)} data-strength={strength}>
            <strong>{fmtChgPct(percent)}</strong>
            <span>{period}</span>
          </div>
        ))}
      </div>
    </Section>
  );
}

function Seasonals({ days, complete }: { days: readonly DetailBar[]; complete: boolean }) {
  const years = useMemo(() => seasonalYears(days, complete), [complete, days]);
  return (
    <Section title="Seasonals">
      <SeasonalsChart years={years} />
    </Section>
  );
}

function Technicals({ days }: { days: readonly DetailBar[] }) {
  const rating = useMemo(() => technicalRating(days), [days]);
  return (
    <Section title="Technicals">
      <TechnicalsGauge rating={rating} />
    </Section>
  );
}
