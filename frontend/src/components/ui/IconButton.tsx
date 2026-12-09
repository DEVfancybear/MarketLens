"use client";
import { forwardRef } from "react";
import { cn } from "@/utils/cn";

interface Props extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  label?: string;
  size?: "sm" | "md";
}

/** Token-driven icon control shared by every desktop terminal surface. */
export const IconButton = forwardRef<HTMLButtonElement, Props>(
  function IconButton(
    { active, label, size = "md", className, children, ...rest },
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
          "inline-flex shrink-0 items-center justify-center rounded-[4px] text-ink-muted transition-[background-color,color] focus-ring",
          "hover:bg-terminal-hover hover:text-ink active:bg-terminal-pressed",
          "disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-muted",
          size === "sm" ? "h-8 w-8" : "h-9 w-9",
          active && "bg-terminal-hover text-brand hover:text-brand",
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    );
  },
);
