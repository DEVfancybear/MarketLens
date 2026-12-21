import type { ReactNode } from "react";
import { cn } from "@/utils/cn";

export type SummaryTone = "bull" | "bear" | "accent" | "warn" | "muted";

const TONE_CLASS: Record<SummaryTone, string> = {
  bull: "text-bull",
  bear: "text-bear",
  accent: "text-brand",
  warn: "text-choch",
  muted: "text-ink-muted",
};

/** Sign of a number as a tone: green above zero, red below, plain at zero. */
export function signTone(value: number): SummaryTone | undefined {
  if (value > 0) return "bull";
  if (value < 0) return "bear";
  return undefined;
}

/**
 * TradingView-style summary row (Strategy Tester overview, trading panel
 * account bar): label over value, columns split by thin dividers, no cards.
 */
export function SummaryStrip({
  children,
  className,
  label,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <dl aria-label={label} className={cn("flex flex-wrap items-stretch gap-y-2", className)}>
      {children}
    </dl>
  );
}

export function SummaryItem({
  label,
  value,
  sub,
  tone,
  subTone,
  title,
  children,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: SummaryTone;
  subTone?: SummaryTone;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className="flex min-w-[104px] flex-col justify-start border-r border-(--menu-separator) px-4 first:pl-0 last:border-r-0"
      title={title}
    >
      <dt className="whitespace-nowrap text-[12px] leading-[18px] text-ink-faint">{label}</dt>
      <dd
        className={cn(
          "whitespace-nowrap text-[16px] font-medium leading-6 tabular-nums text-ink",
          tone && TONE_CLASS[tone],
        )}
      >
        {value}
      </dd>
      {sub != null && (
        <dd
          className={cn(
            "whitespace-nowrap text-[12px] leading-[18px] tabular-nums text-ink-faint",
            subTone && TONE_CLASS[subTone],
          )}
        >
          {sub}
        </dd>
      )}
      {children}
    </div>
  );
}

/** Centered empty / unavailable state for a bottom-panel tab. */
export function PanelEmptyState({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-[140px] flex-col items-center justify-center gap-2 px-6 py-6 text-center">
      <span
        aria-hidden="true"
        className="flex h-11 w-11 items-center justify-center rounded-full bg-terminal-hover text-ink-muted"
      >
        {icon}
      </span>
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {children && (
        <div className="max-w-[480px] text-[13px] leading-5 text-ink-faint">{children}</div>
      )}
    </div>
  );
}
