"use client";
import { useEffect } from "react";
import { atom, useAtomValue, useSetAtom, useStore } from "jotai";
import { getHistoricalDataService } from "@/services/market-data/HistoricalDataService";
import {
  EMPTY_DETAIL_HISTORY,
  followDetailHistory,
  type DetailHistory,
  type DetailPlan,
} from "@/services/symbolDetails/historyFeed";

/** Symbols kept, so going back to one shows its panel at once. */
const MAX_SYMBOLS = 30;

const detailHistoriesAtom = atom<Readonly<Record<string, DetailHistory>>>({});

const publishDetailHistoryAtom = atom(
  null,
  (get, set, symbol: string, patch: Partial<DetailHistory>) => {
    const { [symbol]: known = EMPTY_DETAIL_HISTORY, ...others } = get(detailHistoriesAtom);
    const kept = Object.entries(others).slice(1 - MAX_SYMBOLS);
    set(detailHistoriesAtom, { ...Object.fromEntries(kept), [symbol]: { ...known, ...patch } });
  },
);

/** The bars the symbol's days are made of, read while the calling component shows it. */
export function useDetailHistory(
  symbol: string,
  plan: DetailPlan,
  available: boolean,
): DetailHistory {
  const store = useStore();
  const publish = useSetAtom(publishDetailHistoryAtom);
  useEffect(() => {
    if (!available) return;
    return followDetailHistory(symbol, {
      plan,
      known: store.get(detailHistoriesAtom)[symbol] ?? EMPTY_DETAIL_HISTORY,
      load: (request, signal) =>
        getHistoricalDataService().loadHistoryPage(request, { signal }),
      publish: (patch) => publish(symbol, patch),
    });
  }, [available, plan, publish, store, symbol]);
  return useAtomValue(detailHistoriesAtom)[symbol] ?? EMPTY_DETAIL_HISTORY;
}
