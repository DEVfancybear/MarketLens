import type { ReactNode } from "react";
import { LineIcon } from "./RailIcons";

/**
 * Icons of the floating toolbars: original line art with the geometry of
 * TradingView's (2026-12-23, 28px grid, 1px lines). The coloured bar of a
 * colour button lies under the glyph, so those end at y 17.
 */

/** The 24px grab strip of a floating toolbar: six dots. */
export function DragDots() {
  return (
    <svg viewBox="0 0 8 12" width="8" height="12" fill="currentColor" aria-hidden="true">
      {[0, 6].flatMap((x) => [0, 5, 10].map((y) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="2" height="2" rx="1" />
      )))}
    </svg>
  );
}

export function TemplatesIcon() {
  return (
    <LineIcon name="templates">
      <path d="M8.5 6.5h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2zM17.5 6.5h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2zM8.5 15.5h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2z" />
      <path d="M18.5 15.5v6M15.5 18.5h6" strokeLinecap="round" />
    </LineIcon>
  );
}

/** What a colour button colours: the line, the background or the text. */
export type ColorTarget = "line" | "fill" | "text";

const COLOR_GLYPH: Record<ColorTarget, ReactNode> = {
  line: (
    <path
      strokeLinejoin="miter"
      d="M6.5 17.5v-3.95L16.95 3.1a2.45 3 0 0 1 2.55-.3l1.45 1.45a2.95 2.35 0 0 1 0 2.75L10.5 17.5zM7.6 12.7l4.2 4.2M16.4 3.7l4.2 4.15"
    />
  ),
  fill: (
    <>
      <path d="M8 11.55C7 13 6 14.2 6 15.2a2 2 0 0 0 4 0c0-.75-1-2.4-2-3.65z" fill="currentColor" stroke="none" />
      <path strokeWidth=".8" d="M8.85 10.5L14.4 4.9 20.55 10.8Q21.4 11.9 20.65 12.8L17.4 16.3Q16.4 17.2 15.3 16.75zM13.6 9.5V4a1.5 1.5 0 0 1 3 0V6.8" />
      <circle cx="13.6" cy="9.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  text: <path d="M8.5 7V4.5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1V7M14.5 3.5v14M12 17.5h5" />,
};

export function ColorTargetIcon({ target }: { target: ColorTarget }) {
  return <LineIcon name={`color-${target}`}>{COLOR_GLYPH[target]}</LineIcon>;
}

/** Width button of a freehand marker (Highlighter). */
export function FreehandIcon() {
  return (
    <LineIcon name="freehand">
      <path d="M5.5 17.05C10.1 10.2 15.35 4.4 18 3.8C20.1 5.1 18.2 8.6 16.1 13.8C14 18.6 13 20.9 13.3 22.2C14.45 23.35 16.35 20.5 18.4 18.4C20.6 15.5 22.3 14.1 22.95 14.5C24.4 15.4 21.7 18.5 21.5 21.75C21.5 24.5 23.7 24.4 24 24.5" />
    </LineIcon>
  );
}

/** Width button of lines that differ. */
export function MixedWidthIcon() {
  return (
    <LineIcon name="mixed-width">
      <g fill="currentColor" stroke="none">
        <rect x="5" y="7" width="18" height="3" rx="1.5" />
        <rect x="5" y="14" width="18" height="2" rx="1" />
        <rect x="5" y="20" width="18" height="1" rx=".5" />
      </g>
    </LineIcon>
  );
}

export function SettingsIcon() {
  return (
    <LineIcon name="settings">
      <path d="M8.84 5.5h10.32L23.92 14l-4.76 8.5H8.84L4.08 14z" strokeLinejoin="miter" />
      <circle cx="14" cy="14" r="3.5" />
    </LineIcon>
  );
}

export function LimitOrderIcon() {
  return (
    <LineIcon name="limit-order">
      <path d="M23.5 15V7A1.5 1.5 0 0 0 22 5.5H6A1.5 1.5 0 0 0 4.5 7v14A1.5 1.5 0 0 0 6 22.5h10M21.5 17v7M18 20.5h7" />
      <path d="M8.25 17.5l3.75-3 3.75 3M12.25 10.4l3.75 3 3.75-3" strokeLinejoin="miter" />
    </LineIcon>
  );
}

export function AddAlertIcon() {
  return (
    <LineIcon name="add-alert">
      <path d="M21.5 15a8 8 0 1 0-7.5 7.5M3.9 9.1l3.9-4.2M23.1 9.1l-3.9-4.2M19.5 16v9M15 20.5h9" />
      <path d="M13.5 9v5.5H10" strokeLinejoin="miter" />
    </LineIcon>
  );
}

export function PadlockIcon({ locked }: { locked: boolean }) {
  return (
    <LineIcon name={locked ? "padlock" : "padlock-open"}>
      <rect x="6.5" y="12.5" width="15" height="11" rx="2" />
      <path d="M14 17v2" strokeWidth="2" strokeLinecap="round" />
      <path d={`M10.5 12.5V9a3.5 3.5 0 0 1 7 0${locked ? "v3.5" : ""}`} />
    </LineIcon>
  );
}

export function AnchorIcon() {
  return (
    <LineIcon name="anchor">
      <circle cx="14.5" cy="7" r="2.5" />
      <path d="M14.5 9.5v14M9 14.5h11M8 18c0 3 2.9 5.5 6.5 5.5S21 21 21 18" />
    </LineIcon>
  );
}

export function MoreIcon() {
  return (
    <LineIcon name="more">
      {[7.5, 14.5, 21.5].map((cx) => <circle key={cx} cx={cx} cy="14.5" r="2" />)}
    </LineIcon>
  );
}
