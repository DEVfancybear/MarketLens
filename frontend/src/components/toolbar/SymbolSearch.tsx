"use client";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "@/components/ui/icons";
import { SymbolLogo } from "@/components/watchlist/SymbolLogo";
import { displaySymbolIn } from "@/services/market-data/symbols";
import { useDisplaySymbol, useMarketSymbol, useMarketSymbols } from "@/store/marketSymbolStore";
import { contractTagOf } from "@/services/exchange";
import { useAtomValue } from "jotai";
import { symbolAtom } from "@/store/chartStore";
import { useChartSymbolSwitch } from "@/hooks/useChartSymbolSwitch";
import { trapFocusWithin } from "@/utils/focusManagement";
import { cn } from "@/utils/cn";
import type { AssetClass, MarketSymbol } from "@/types";

type Category = "all" | AssetClass;

const CATEGORY_LABEL: Record<Category, string> = {
  all: "All",
  forex: "Forex",
  crypto: "Crypto",
  metal: "Metals",
  index: "Indices",
  stock: "Stocks",
  commodity: "Commodities",
};
const CATEGORY_ORDER: readonly Category[] = [
  "all",
  "stock",
  "forex",
  "crypto",
  "index",
  "metal",
  "commodity",
];

/** A catalog symbol with its search keys, built once per catalog instead of per keystroke. */
interface SearchEntry {
  symbol: MarketSymbol;
  /** Broker spelling shown in the list (`XAUUSDm`). */
  ticker: string;
  id: string;
  shown: string;
  name: string;
}

function searchEntry(catalog: readonly MarketSymbol[], symbol: MarketSymbol): SearchEntry {
  const ticker = displaySymbolIn(catalog, symbol.id);
  return {
    symbol,
    ticker,
    id: symbol.id.toLowerCase(),
    shown: ticker.toLowerCase(),
    name: symbol.name.toLowerCase(),
  };
}

/** Exact ticker hits first, then ticker prefixes, then name matches. */
function rankSymbols(entries: readonly SearchEntry[], query: string): readonly SearchEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  const scored: { entry: SearchEntry; score: number }[] = [];
  for (const entry of entries) {
    const { id, shown } = entry;
    const score =
      id === q || shown === q
        ? 0
        : id.startsWith(q) || shown.startsWith(q)
          ? 1
          : id.includes(q)
            ? 2
            : entry.name.includes(q)
              ? 3
              : -1;
    if (score >= 0) scored.push({ entry, score });
  }
  // Among ticker-prefix hits the closest ticker wins (`XAUUSD` → `XAUUSDm`
  // before `XAUUSD247m`); other ties keep catalog order.
  return scored
    .sort(
      (a, b) =>
        a.score - b.score ||
        (a.score === 1 ? a.entry.id.length - b.entry.id.length : 0),
    )
    .map((item) => item.entry);
}

/** Result rows are a fixed 58px (TradingView), so the list only mounts the rows in view. */
const ROW_HEIGHT = 58;
/** Rows mounted above and below the viewport so a fast wheel scroll never shows a blank gap. */
const OVERSCAN_ROWS = 6;
/** Rows mounted before the list has been measured (the 680px dialog shows about ten). */
const INITIAL_VIEWPORT_ROWS = 12;

/** Splits a ticker around the first case-insensitive hit of the query (TradingView paints it blue). */
function splitMatch(text: string, query: string): [string, string, string] {
  const q = query.trim().toLowerCase();
  const at = q ? text.toLowerCase().indexOf(q) : -1;
  if (at < 0) return [text, "", ""];
  return [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)];
}

/** Header symbol pill that opens the TradingView-style "Symbol Search" dialog. */
export function SymbolSearch() {
  const symbol = useAtomValue(symbolAtom);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const meta = useMarketSymbol(symbol);
  const shown = useDisplaySymbol(symbol);

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          "flex h-7 min-w-32 items-center gap-1.5 rounded-full bg-terminal-input pl-2.5 pr-3 text-ink transition-colors hover:bg-terminal-pressed",
          open && "bg-terminal-pressed",
        )}
        title={meta ? `${shown} · ${contractTagOf(meta)} · ${meta.exchange}` : shown}
      >
        <Search size={16} className="shrink-0 text-ink" />
        <span className="max-w-32 truncate text-[14px] font-semibold leading-none text-ink">
          {symbol ? shown : "Symbol"}
        </span>
      </button>
      {open && typeof document !== "undefined" && createPortal(<ChartSymbolSearchDialog onClose={close} />, document.body)}
    </>
  );
}

function ChartSymbolSearchDialog({ onClose }: { onClose: () => void }) {
  const symbol = useAtomValue(symbolAtom);
  const { switchSymbol } = useChartSymbolSwitch();
  return (
    <SymbolSearchDialog
      current={symbol}
      onSelect={(id) => {
        switchSymbol(id);
        onClose();
      }}
      onClose={onClose}
    />
  );
}

/**
 * Shared TradingView "Symbol Search" dialog: used by the header symbol pill
 * and the watchlist "Add symbol" action so both pickers look and behave the
 * same. Callers decide what selecting a symbol does.
 */
export function SymbolSearchDialog({
  title = "Symbol Search",
  current,
  exclude,
  onSelect,
  onClose,
}: {
  title?: string;
  /** Highlighted as the active symbol. */
  current?: string;
  /** Symbols hidden from the results (e.g. already in the watchlist). */
  exclude?: readonly string[];
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const allSymbols = useMarketSymbols();
  const entries = useMemo(() => {
    const hidden = exclude?.length ? new Set(exclude) : null;
    return (hidden ? allSymbols.filter((s) => !hidden.has(s.id)) : allSymbols).map(
      (s) => searchEntry(allSymbols, s),
    );
  }, [allSymbols, exclude]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category>("all");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  // Virtual window: first row under the list's scroll offset and rows that fit in it.
  const [firstRow, setFirstRow] = useState(0);
  const [viewportRows, setViewportRows] = useState(INITIAL_VIEWPORT_ROWS);

  const categories = useMemo(() => {
    const present = new Set(entries.map((entry) => entry.symbol.assetClass));
    return CATEGORY_ORDER.filter((c) => c === "all" || present.has(c));
  }, [entries]);

  const results = useMemo(
    () =>
      rankSymbols(
        category === "all" ? entries : entries.filter((entry) => entry.symbol.assetClass === category),
        query,
      ),
    [category, entries, query],
  );

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setViewportRows(Math.max(1, Math.ceil(list.clientHeight / ROW_HEIGHT)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  /** New results start at the top with the first row active, as on TradingView. */
  const resetResults = () => {
    setActiveIndex(0);
    setFirstRow(0);
    if (listRef.current) listRef.current.scrollTop = 0;
  };
  const changeQuery = (value: string) => {
    setQuery(value);
    resetResults();
  };
  const changeCategory = (value: Category) => {
    setCategory(value);
    resetResults();
  };

  /** Keyboard moves scroll the active row into view; rows off screen are not mounted, so this uses row maths. */
  const revealRow = (index: number) => {
    const list = listRef.current;
    if (!list) return;
    const top = index * ROW_HEIGHT;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + ROW_HEIGHT > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + ROW_HEIGHT - list.clientHeight;
    } else return;
    // The scroll event only arrives with the next frame; mount the target rows now
    // so a jump (ArrowUp from the first row wraps to the last) never paints a blank list.
    setFirstRow(Math.floor(list.scrollTop / ROW_HEIGHT));
  };

  // Stable handlers so a hover re-renders only the two rows whose active state changed.
  const onSelectRef = useRef(onSelect);
  useLayoutEffect(() => {
    onSelectRef.current = onSelect;
  });
  const choose = useCallback((id: string) => onSelectRef.current(id), []);
  const hover = useCallback((index: number) => setActiveIndex(index), []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!results.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = (activeIndex + step + results.length) % results.length;
      setActiveIndex(next);
      revealRow(next);
      return;
    }
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      const target = results[activeIndex];
      if (target) choose(target.symbol.id);
      return;
    }
    trapFocusWithin(event);
  };

  const visibleStart = Math.max(0, Math.min(firstRow, results.length - 1) - OVERSCAN_ROWS);
  const visibleEnd = Math.min(results.length, firstRow + viewportRows + OVERSCAN_ROWS);

  return (
    <div
      className="platform-dialog-overlay fixed inset-0 z-1000 flex items-center justify-center bg-(--scrim) px-3"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-chart-ui
        onKeyDown={onKeyDown}
        className="platform-dialog tv-search-dialog tv-glass h-[min(680px,calc(100dvh-24px))] w-[min(840px,calc(100vw-24px))]"
      >
        {/* TradingView: no title bar; the search field is the header. */}
        <div className="flex shrink-0 items-center gap-1 px-5 pb-1.5 pt-[22px]">
          <Search size={24} className="h-7 w-7 shrink-0 p-0.5 text-ink-faint" />
          <input
            autoFocus
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            aria-label="Search symbol"
            placeholder="Symbol or name"
            spellCheck={false}
            autoComplete="off"
            className="h-6 min-w-0 flex-1 bg-transparent text-[16px] uppercase text-(--search-text) caret-(--search-text) outline-hidden placeholder:normal-case placeholder:text-ink-faint"
          />
          {query && (
            <button
              type="button"
              onClick={() => changeQuery("")}
              className="h-6 shrink-0 px-1 text-[14px] text-ink-faint transition-colors hover:text-ink"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-(--menu-hover) sm:hidden"
          >
            <X size={18} />
          </button>
        </div>

        <div role="tablist" aria-label="Symbol type" className="flex shrink-0 flex-wrap gap-1 px-5 pb-[17px] pt-3">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category === c}
              onClick={() => changeCategory(c)}
              className={cn(
                "h-7 rounded-[14px] border px-[11px] text-[14px] transition-colors",
                category === c
                  ? "border-(--search-chip-active) bg-(--search-chip-active) text-(--search-chip-active-text)"
                  : "border-(--search-chip) bg-(--search-chip) text-(--search-text) hover:border-(--menu-separator) hover:bg-(--menu-separator)",
              )}
            >
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>

        <div
          ref={listRef}
          role="listbox"
          aria-label="Symbols"
          onScroll={(event) => setFirstRow(Math.floor(event.currentTarget.scrollTop / ROW_HEIGHT))}
          className="min-h-0 flex-1 overflow-auto px-3 pb-3"
        >
          {visibleStart > 0 && <div aria-hidden="true" style={{ height: visibleStart * ROW_HEIGHT }} />}
          {results.slice(visibleStart, visibleEnd).map((entry, offset) => {
            const index = visibleStart + offset;
            return (
              <SymbolSearchRow
                key={entry.symbol.id}
                entry={entry}
                index={index}
                count={results.length}
                query={query}
                active={index === activeIndex}
                current={entry.symbol.id === current}
                onHover={hover}
                onChoose={choose}
              />
            );
          })}
          {visibleEnd < results.length && (
            <div aria-hidden="true" style={{ height: (results.length - visibleEnd) * ROW_HEIGHT }} />
          )}
          {results.length === 0 && (
            <div className="px-5 py-12 text-center text-[14px] text-ink-faint">
              No symbols match your criteria
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * One result row. Memoised with stable handlers: moving the mouse over the
 * list re-renders only the row that lost and the row that gained the hover.
 */
const SymbolSearchRow = memo(function SymbolSearchRow({
  entry,
  index,
  count,
  query,
  active,
  current,
  onHover,
  onChoose,
}: {
  entry: SearchEntry;
  index: number;
  count: number;
  query: string;
  active: boolean;
  current: boolean;
  onHover: (index: number) => void;
  onChoose: (id: string) => void;
}) {
  const { symbol, ticker } = entry;
  const [before, match, after] = splitMatch(ticker, query);
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      aria-current={current ? "true" : undefined}
      // Only a window of rows is mounted, so screen readers get the full position.
      aria-setsize={count}
      aria-posinset={index + 1}
      data-index={index}
      onMouseMove={() => onHover(index)}
      onClick={() => onChoose(symbol.id)}
      className={cn(
        "flex h-[58px] w-full items-center gap-4 rounded-[8px] px-2 text-left",
        active && "bg-(--search-chip)",
      )}
    >
      <SymbolLogo id={symbol.id} size={36} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[16px] leading-6 text-ink">
          {before}
          {match && <span className="text-brand">{match}</span>}
          {after}
        </span>
        <span className="flex min-w-0 items-center gap-2 text-[13px] leading-[18px]">
          <span className="truncate">{symbol.name}</span>
          <span className="shrink-0 tv-search-badge rounded-[2px] px-1 text-[8px] font-bold uppercase leading-[10px]">
            {contractTagOf(symbol)}
          </span>
        </span>
      </span>
      <span className="shrink-0 text-[13px]">{symbol.exchange}</span>
    </button>
  );
});
