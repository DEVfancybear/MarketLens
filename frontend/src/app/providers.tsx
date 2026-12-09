"use client";

import { useEffect } from "react";
import { useAtomValue } from "jotai";
import { applyThemeToDocument, themeAtom } from "@/store/uiStore";

export function Providers({ children }: { children: React.ReactNode }) {
  const theme = useAtomValue(themeAtom);

  // Sync the persisted theme onto <html> on mount and whenever it changes.
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  return <>{children}</>;
}
