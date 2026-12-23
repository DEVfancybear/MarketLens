import type { ReactNode } from "react";
import type { DrawingHideScope, DrawingMagnetMode } from "@/components/chart/drawing/settings/drawingToolPreferences";

/**
 * Icons of the left toolbar's lower buttons: original line art with the
 * geometry of TradingView's (tradingview.com 2026-12-22, 28px grid, 1px lines).
 */
export function LineIcon({ name, children }: { name: string; children: ReactNode }) {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeLinecap="butt"
      strokeLinejoin="round"
      aria-hidden="true"
      data-icon={name}
    >
      {children}
    </svg>
  );
}

/** Poles down; the strong magnet is shorter and throws a spark under each pole. */
export function MagnetIcon({ mode }: { mode: DrawingMagnetMode }) {
  return mode === "strong" ? (
    <LineIcon name="magnet-strong">
      <path d="M6.5 19.5V12a7.5 7.5 0 0 1 15 0v7.5h-5V12a2.5 2.5 0 0 0-5 0v7.5zM6.5 15.5h5M16.5 15.5h5" />
      <path d="M8.5 21 10 23.5l-2 1L9.5 27M19.5 21 18 23.5l2 1L18.5 27" strokeLinejoin="miter" />
    </LineIcon>
  ) : (
    <LineIcon name="magnet-weak">
      <path d="M6.5 22.5V12a7.5 7.5 0 0 1 15 0v10.5h-5V12a2.5 2.5 0 0 0-5 0v10.5zM6.5 18.5h5M16.5 18.5h5" />
    </LineIcon>
  );
}

/** "Keep drawing": a pencil with a padlock that closes while the mode is on. */
export function KeepDrawingIcon({ locked }: { locked: boolean }) {
  return (
    <LineIcon name="keep-drawing">
      <path d="M3.5 19.5v-4L14.1 4.9a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L7.5 19.5zM4.5 14.5l4 4M13.1 5.9l4 4" />
      <rect x="15.5" y="18.5" width="8" height="6" rx="1" />
      <path d={`M19.5 21v2M17.5 18.5v-3a2 2 0 0 1 4 0${locked ? "v3" : "v.5"}`} />
    </LineIcon>
  );
}

export function LockIcon({ locked }: { locked: boolean }) {
  return (
    <LineIcon name={locked ? "lock" : "lock-open"}>
      <rect x="6.5" y="11.5" width="15" height="11" rx="2" />
      <path d="M14 16v2" strokeWidth="2" strokeLinecap="round" />
      <path d={locked ? "M10.5 11.5V8a3.5 3.5 0 0 1 7 0v3.5" : "M10.6 11.4 9 8.8a3.5 3.5 0 0 1 6-3.7"} />
    </LineIcon>
  );
}

/** What a scope adds under the eye; "all" is a larger eye alone. */
const SCOPE_MARK: Record<Exclude<DrawingHideScope, "all">, ReactNode> = {
  drawings: (
    <path d="M15.4 24.5l1.4-2.4c.4-.7 1-1.4 1.8-1.5a1.95 1.95 0 0 1 0 3.9zM22 18l-.8.8a1 1 0 0 0 0 1.4l.6.6a1 1 0 0 0 1.4 0L25 19" />
  ),
  indicators: (
    <path d="M22.5 18c0-1-.5-1.5-1.5-1.5s-1.5.5-1.5 1.5v5c0 1-.5 1.5-1.5 1.5s-1.5-.5-1.5-1.5M18 20.5h3M22 22l3 3M25 22l-3 3" />
  ),
  positions: <path d="M14.5 24.5l3-2 3 2M19 19.5l3 2 3-2" strokeLinecap="round" />,
};

/** The Hide button: an eye (crossed out while hiding) with the mark of its scope. */
export function HideIcon({ scope, hidden }: { scope: DrawingHideScope; hidden: boolean }) {
  // The outline stops 2px short of the slash on both sides.
  return scope === "all" ? (
    <LineIcon name="hide-all">
      {hidden ? (
        <path d="M7.08 18.09C5.81 16.85 4.74 15.4 4 14c1.9-3.6 6-7.5 10-7.5 1.24 0 2.49.37 3.68 1M20.92 9.91C22.19 11.15 23.26 12.6 24 14c-1.9 3.6-6 7.5-10 7.5-1.24 0-2.49-.37-3.68-1M10.55 14.62a3.5 3.5 0 0 1 4.07-4.07M17.45 13.38a3.5 3.5 0 0 1-4.07 4.07M6.15 21.85l15.7-15.7" />
      ) : (
        <>
          <path d="M4 14c1.9-3.6 6-7.5 10-7.5s8.1 3.9 10 7.5c-1.9 3.6-6 7.5-10 7.5S5.9 17.6 4 14z" />
          <circle cx="14" cy="14" r="3.5" />
        </>
      )}
    </LineIcon>
  ) : (
    <LineIcon name={`hide-${scope}`}>
      {hidden ? (
        <path d="M6.64 13.54C5.53 12.44 4.63 11.18 4 10c1.6-3 5-6.56 9-6.56 1.07 0 2.09.25 3.05.68M19.36 6.46C20.47 7.56 21.37 8.82 22 10c-1.6 3-5 6.56-9 6.56-1.07 0-2.09-.25-3.05-.68M9.91 10.26a3.1 3.1 0 0 1 3.35-3.35M16.09 9.74a3.1 3.1 0 0 1-3.35 3.35M5.15 17.85l15.7-15.7" />
      ) : (
        <>
          <path d="M4 10c1.6-3 5-6.56 9-6.56S20.4 7 22 10c-1.6 3-5 6.56-9 6.56S5.6 13 4 10z" />
          <circle cx="13" cy="10" r="3.1" />
        </>
      )}
      {SCOPE_MARK[scope]}
    </LineIcon>
  );
}

export function RemoveIcon() {
  return (
    <LineIcon name="remove">
      <path d="M5 7.5h18M10.5 7.5V6A1.5 1.5 0 0 1 12 4.5h4A1.5 1.5 0 0 1 17.5 6v1.5M7.5 7.5l1.35 15a1 1 0 0 0 1 1h8.3a1 1 0 0 0 1-1l1.35-15" />
    </LineIcon>
  );
}
