"use client";

import { useMemo, useState } from "react";
import { useAtomValue } from "jotai";
import { Check, ChevronDown, Search } from "@/components/ui/icons";
import { symbolAtom } from "@/store/chartStore";
import { useChartSymbolSwitch } from "@/hooks/useChartSymbolSwitch";
import { useMarketSymbols } from "@/store/marketSymbolStore";
import { displaySymbolIn, findMarketSymbol } from "@/services/market-data/symbols";
import { contractTagOf } from "@/services/exchange";
import { SymbolLogo } from "@/components/watchlist/SymbolLogo";
import { MobileSheet } from "./MobileSheet";

export function MobileSymbolPicker() {
  const symbol = useAtomValue(symbolAtom);
  const { switchSymbol } = useChartSymbolSwitch();
  const symbols = useMarketSymbols();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const meta = findMarketSymbol(symbols, symbol);
  const results = useMemo(() => {
    const value = query.trim().toLowerCase();
    return value ? symbols.filter((item) => item.id.toLowerCase().includes(value) || item.name.toLowerCase().includes(value)) : symbols;
  }, [query, symbols]);

  return (
    <>
      <button type="button" className="mobile-symbol-trigger" onClick={() => setOpen(true)} aria-expanded={open}>
        <span><strong>{symbol ? displaySymbolIn(symbols, symbol) : "Market"}</strong><small>{meta ? contractTagOf(meta) : ""}</small></span>
        <ChevronDown size={17} />
      </button>
      {open && (
        <MobileSheet title="Select market" onClose={() => setOpen(false)} fullscreen>
          <div className="mobile-picker-search"><Search size={18} /><input type="search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search symbol or market" inputMode="search" /></div>
          <div className="mobile-symbol-list">
            {results.map((item) => (
              <button key={item.id} type="button" onClick={() => { switchSymbol(item.id); setOpen(false); setQuery(""); }}>
                <span className="mobile-symbol-avatar" aria-hidden="true"><SymbolLogo id={item.id} size={26} /></span>
                <span className="mobile-symbol-copy"><strong>{displaySymbolIn(symbols, item.id)}</strong><small>{item.name} · {item.exchange}</small></span>
                {item.id === symbol && <Check size={18} className="text-brand" />}
              </button>
            ))}
            {results.length === 0 && <div className="mobile-empty-state"><strong>No markets found</strong><span>Check the MT5 catalog connection or try another search.</span></div>}
          </div>
        </MobileSheet>
      )}
    </>
  );
}
