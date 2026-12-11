"use client";

import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/utils/cn";
import { stepTvNumber } from "./tvNumberStep";

// tradingview.com number-field chevron (18x18, pointing down; rotated for up).
function StepperChevron() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
      <path fill="currentColor" d="M3.92 7.83 9 12.29l5.08-4.46-1-1.13L9 10.29l-4.09-3.6-.99 1.14Z" />
    </svg>
  );
}

/**
 * tradingview.com's number field: a 100x34 text box whose up / down chevrons
 * appear on hover or focus; a chevron or Arrow Up / Down steps the value and
 * commits it at once. Typing edits the text; the caller commits on blur.
 */
export function TvNumberInput({
  value,
  onChange,
  onCommit,
  step = 1,
  min,
  max,
  ariaLabel,
  className,
  disabled = false,
  onKeyDown,
}: {
  value: string | number;
  onChange: (text: string) => void;
  onCommit: (text: string) => void;
  step?: number;
  min?: number;
  max?: number;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  /** Keys other than Arrow Up / Down (Enter, Escape). */
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const text = String(value);
  const numeric = Number(text);
  const stepBy = (direction: 1 | -1) => onCommit(String(stepTvNumber(text, direction, step, min, max)));
  return (
    <span className={cn("tv-number-field bg-terminal-panel", className)} data-disabled={disabled || undefined}>
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        role="spinbutton"
        aria-label={ariaLabel}
        aria-valuenow={text.trim() !== "" && Number.isFinite(numeric) ? numeric : undefined}
        aria-valuemin={min}
        aria-valuemax={max}
        value={text}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onCommit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
            onKeyDown?.(event);
            return;
          }
          event.preventDefault();
          stepBy(event.key === "ArrowUp" ? 1 : -1);
        }}
      />
      <span className="tv-number-stepper">
        {([1, -1] as const).map((direction) => (
          <button
            key={direction}
            type="button"
            tabIndex={-1}
            aria-label={direction === 1 ? "Increase" : "Decrease"}
            // The focus goes to (and stays in) the text box, as on tradingview.com.
            onMouseDown={(event) => {
              event.preventDefault();
              inputRef.current?.focus();
            }}
            onClick={() => stepBy(direction)}
          >
            <StepperChevron />
          </button>
        ))}
      </span>
    </span>
  );
}
