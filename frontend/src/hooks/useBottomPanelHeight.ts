"use client";

import { useSyncExternalStore } from "react";
import { useAtomValue } from "jotai";
import { maxBottomPanelHeight, shownBottomPanelHeight } from "@/components/layout/bottomPanelSize";
import { bottomOpenAtom, panelsAtom } from "@/store/uiStore";

function subscribe(listener: () => void) {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

/** The bottom panel as this window can show it; `panelsAtom` keeps the height the user chose. */
export function useBottomPanelHeight() {
  const open = useAtomValue(bottomOpenAtom);
  const chosen = useAtomValue(panelsAtom).bottom;
  const windowHeight = useSyncExternalStore(subscribe, () => window.innerHeight, () => 900);
  return {
    open,
    height: shownBottomPanelHeight(chosen, windowHeight),
    max: maxBottomPanelHeight(windowHeight),
    windowHeight,
  };
}
