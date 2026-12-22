"use client";
import { useEffect } from "react";
import { useAtomValue } from "jotai";
import { backendSessionAtom, workspaceReadyAtom } from "@/store/authStore";
import { refreshSymbolNotes } from "@/store/symbolNotesStore";

/** Shows notes written on another device once this page is looked at again. */
export function useSymbolNotesSync(): void {
  const session = useAtomValue(backendSessionAtom);
  const ready = useAtomValue(workspaceReadyAtom);
  const active = session && ready;
  useEffect(() => {
    if (!active) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void refreshSymbolNotes();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [active]);
}
