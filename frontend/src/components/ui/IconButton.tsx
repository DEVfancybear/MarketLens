"use client";
import { forwardRef } from "react";
import { cn } from "@/utils/cn";

interface Props extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  label?: string;
  size?: "sm" | "md";
  /**
   * "inset": TradingView side-toolbar look; hover/active paint an inset box
   * (`.tv-inset-button` in globals.css) and the icon keeps its colour.
   */
  variant?: "default" | "inset";
}

/** Token-driven icon control shared by every desktop terminal surface. */
export const IconButton = forwardRef<HTMLButtonElement, Props>(
  function IconButton(
    { active, label, size = "md", variant = "default", className, children, ...rest },
    ref,
  ) {
    return (
      <button
        ref={ref}
        title={label}
        aria-label={label}
        // Toggle-style controls (tools, Keep drawing, magnet) expose their state.
        aria-pressed={active}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-[4px] transition-[background-color,color] focus-ring",
          "disabled:cursor-default disabled:opacity-40",
          size === "sm" ? "h-8 w-8" : "h-9 w-9",
          variant === "inset"
            ? "tv-inset-button"
            : [
                "text-ink-muted",
                "hover:bg-terminal-hover hover:text-ink active:bg-terminal-pressed",
                "disabled:hover:bg-transparent disabled:hover:text-ink-muted",
                active && "bg-terminal-hover text-brand hover:text-brand",
              ],
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    );
  },
);
