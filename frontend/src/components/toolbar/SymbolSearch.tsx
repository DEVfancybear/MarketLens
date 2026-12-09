"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "@/components/ui/icons";
import { SymbolLogo } from "@/components/watchlist/SymbolLogo";
import { displaySymbol, getMarketSymbol } from "@/services/market-data/symbols";
import { useMarketSymbols } from "@/store/marketSymbolStore";
import { contractTagOf } from "@/services/exchange";
import { useAtomValue, useSetAtom } from "jotai";
import { symbolAtom, setSymbolAtom } from "@/store/chartStore";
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

/** Exact ticker hits first, then ticker prefixes, then name matches. */
function rankSymbols(symbols: readonly MarketSymbol[], query: string): MarketSymbol[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...symbols];
  const scored: { symbol: MarketSymbol; score: number }[] = [];
  for (const symbol of symbols) {
    const id = symbol.id.toLowerCase();
    const shown = displaySymbol(symbol.id).toLowerCase();
    const score =
      id === q || shown === q
        ? 0
        : id.startsWith(q) || shown.startsWith(q)
          ? 1
          : id.includes(q)
            ? 2
            : symbol.name.toLowerCase().includes(q)
              ? 3
              : -1;
    if (score >= 0) scored.push({ symbol, score });
  }
  // Among ticker-prefix hits the closest ticker wins (`XAUUSD` → `XAUUSDm`
  // before `XAUUSD247m`); other ties keep catalog order.
  return scored
    .sort(
      (a, b) =>
        a.score - b.score ||
        (a.score === 1 ? a.symbol.id.length - b.symbol.id.length : 0),
    )
    .map((entry) => entry.symbol);
}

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
  const meta = getMarketSymbol(symbol);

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
        title={meta ? `${displaySymbol(symbol)} · ${contractTagOf(meta.assetClass)} · ${meta.exchange}` : displaySymbol(symbol)}
      >
        <Search size={16} className="shrink-0 text-ink" />
        <span className="max-w-32 truncate text-[14px] font-semibold leading-none text-ink">
          {symbol ? displaySymbol(symbol) : "Symbol"}
        </span>
      </button>
      {open && typeof document !== "undefined" && createPortal(<ChartSymbolSearchDialog onClose={close} />, document.body)}
    </>
  );
}

function ChartSymbolSearchDialog({ onClose }: { onClose: () => void }) {
  const symbol = useAtomValue(symbolAtom);
  const setSymbol = useSetAtom(setSymbolAtom);
  return (
    <SymbolSearchDialog
      current={symbol}
      onSelect={(id) => {
        setSymbol(id);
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
  const marketSymbols = useMemo(
    () => (exclude?.length ? allSymbols.filter((s) => !exclude.includes(s.id)) : allSymbols),
    [allSymbols, exclude],
  );
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category>("all");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const categories = useMemo(() => {
    const present = new Set(marketSymbols.map((s) => s.assetClass));
    return CATEGORY_ORDER.filter((c) => c === "all" || present.has(c));
  }, [marketSymbols]);

  const results = useMemo(
    () =>
      rankSymbols(
        category === "all" ? marketSymbols : marketSymbols.filter((s) => s.assetClass === category),
        query,
      ),
    [category, marketSymbols, query],
  );

  useEffect(() => setActiveIndex(0), [category, query]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const choose = onSelect;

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
      setActiveIndex((index) => (index + step + results.length) % results.length);
      return;
    }
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      const target = results[activeIndex];
      if (target) choose(target.id);
      return;
    }
    trapFocusWithin(event);
  };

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
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search symbol"
            placeholder="Symbol or name"
            spellCheck={false}
            autoComplete="off"
            className="h-6 min-w-0 flex-1 bg-transparent text-[16px] uppercase text-(--search-text) caret-(--search-text) outline-hidden placeholder:normal-case placeholder:text-ink-faint"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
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
              onClick={() => setCategory(c)}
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

        <div ref={listRef} role="listbox" aria-label="Symbols" className="min-h-0 flex-1 overflow-auto px-3 pb-3">
          {results.map((s, index) => {
            const ticker = displaySymbol(s.id);
            const [before, match, after] = splitMatch(ticker, query);
            return (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                aria-current={s.id === current ? "true" : undefined}
                data-index={index}
                onMouseMove={() => setActiveIndex(index)}
                onClick={() => choose(s.id)}
                className={cn(
                  "flex h-[58px] w-full items-center gap-4 rounded-[8px] px-2 text-left",
                  index === activeIndex && "bg-(--search-chip)",
                )}
              >
                <SymbolLogo id={s.id} size={36} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[16px] leading-6 text-ink">
                    {before}
                    {match && <span className="text-brand">{match}</span>}
                    {after}
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-[13px] leading-[18px]">
                    <span className="truncate">{s.name}</span>
                    <span className="shrink-0 tv-search-badge rounded-[2px] px-1 text-[8px] font-bold uppercase leading-[10px]">
                      {contractTagOf(s.assetClass)}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 text-[13px]">{s.exchange}</span>
              </button>
            );
          })}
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
