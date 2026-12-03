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
      className="platform-dialog-overlay fixed inset-0 z-1000 flex items-start justify-center bg-(--scrim) px-3 pt-[8vh]"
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
        className="platform-dialog tv-dialog h-[min(640px,calc(100dvh-16vh))] w-[min(800px,calc(100vw-24px))]"
      >
        <div className="tv-dialog-header shrink-0">
          <h2 className="tv-dialog-title">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink"
          >
            <X size={22} />
          </button>
        </div>

        <div className="flex h-[52px] shrink-0 items-center gap-3 border-y border-(--menu-separator) px-5">
          <Search size={20} className="shrink-0 text-ink-muted" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search symbol"
            placeholder="Search symbol"
            spellCheck={false}
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent text-[16px] uppercase text-ink outline-hidden placeholder:normal-case placeholder:text-ink-faint"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="flex h-7 w-7 items-center justify-center rounded-[4px] text-ink-muted hover:bg-terminal-hover hover:text-ink"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div role="tablist" aria-label="Symbol type" className="flex shrink-0 flex-wrap gap-1.5 px-5 py-3">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category === c}
              onClick={() => setCategory(c)}
              className={cn(
                "h-[30px] rounded-full px-3 text-[14px] transition-colors",
                category === c
                  ? "bg-(--text) text-(--panel)"
                  : "text-ink-muted hover:bg-terminal-hover hover:text-ink",
              )}
            >
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>

        <div ref={listRef} role="listbox" aria-label="Symbols" className="min-h-0 flex-1 overflow-auto border-t border-(--menu-separator)">
          {results.map((s, index) => (
            <button
              key={s.id}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              data-index={index}
              onMouseMove={() => setActiveIndex(index)}
              onClick={() => choose(s.id)}
              className={cn(
                "flex h-11 w-full items-center gap-3 px-5 text-left text-[14px]",
                index === activeIndex && "bg-(--menu-hover)",
              )}
            >
              <SymbolLogo id={s.id} />
              <span
                className={cn(
                  "w-[140px] shrink-0 truncate font-semibold",
                  s.id === current ? "text-brand" : "text-ink",
                )}
              >
                {displaySymbol(s.id)}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink-muted">{s.name}</span>
              <span className="hidden w-[90px] shrink-0 truncate text-right text-[12px] text-ink-faint sm:block">
                {contractTagOf(s.assetClass).toLowerCase()}
              </span>
              <span className="w-[80px] shrink-0 truncate text-right text-ink-muted">{s.exchange}</span>
            </button>
          ))}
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
