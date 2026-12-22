"use client";

import { atom, useAtom } from "jotai";
import { localStore } from "@/services/storage";

/** Kept across reloads. Until a tab is clicked in this page, the stored one counts. */
function rememberedTabAtom(key: string) {
  const clicked = atom<string | null>(null);
  return atom(
    (get) => get(clicked) ?? localStore.get<string | null>(key, null),
    (_get, set, tab: string) => {
      set(clicked, tab);
      localStore.set(key, tab);
    },
  );
}

const rememberedTabs = {
  drawing: rememberedTabAtom("tv:settingsTab:drawing"),
  indicator: rememberedTabAtom("tv:settingsTab:indicator"),
};

/**
 * The tab a settings dialog shows. As on TradingView (2026-12-22) the last tab clicked is shared
 * by all drawings, and by all indicators, however the dialog was closed. A dialog without that
 * tab shows its first one and leaves the remembered tab as it is.
 */
export function useSettingsTab<T extends string>(
  kind: keyof typeof rememberedTabs,
  tabs: readonly T[],
): [T | undefined, (tab: T) => void] {
  const [remembered, remember] = useAtom(rememberedTabs[kind]);
  return [tabs.find((tab) => tab === remembered) ?? tabs[0], remember];
}
