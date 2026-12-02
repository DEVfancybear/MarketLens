"use client";
/**
 * Toaster — TradingView-style bottom-right stack of transient popups from
 * `toastStore` (raised surface, floating shadow, coloured status icon). Each toast auto-dismisses after its `duration`; hovering is not
 * required. Responsive: on narrow screens it spans the width near the bottom.
 * Mounted once at the terminal root.
 */
import { useEffect } from "react";
import {
  Bell,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  X,
} from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import {
  toastsAtom,
  dismissToastAtom,
  type Toast,
  type ToastVariant,
} from "@/store/toastStore";
import { cn } from "@/utils/cn";

const VARIANT_META: Record<
  ToastVariant,
  { icon: React.ReactNode; accent: string }
> = {
  alert: { icon: <Bell size={20} />, accent: "var(--choch)" },
  success: { icon: <CheckCircle2 size={20} />, accent: "var(--bull)" },
  warn: { icon: <AlertTriangle size={20} />, accent: "var(--choch)" },
  error: { icon: <XCircle size={20} />, accent: "var(--bear)" },
  info: { icon: <Info size={20} />, accent: "var(--accent)" },
};

function ToastCard({ toast }: { toast: Toast }) {
  const dismiss = useSetAtom(dismissToastAtom);
  const meta = VARIANT_META[toast.variant];

  useEffect(() => {
    if (toast.duration <= 0) return;
    const t = setTimeout(() => dismiss(toast.id), toast.duration);
    return () => clearTimeout(t);
  }, [toast.id, toast.duration, dismiss]);

  return (
    <div
      role={toast.variant === "error" ? "alert" : "status"}
      data-chart-ui
      data-toast
      className="tv-floating-toolbar pointer-events-none flex w-full items-start gap-3 rounded-[8px] py-3 pl-4 pr-2 animate-[toastIn_160ms_ease-out]"
    >
      <span className="mt-px shrink-0" style={{ color: meta.accent }}>
        {meta.icon}
      </span>
      <div className="min-w-0 flex-1">
        <div data-toast-title className="pt-px text-[14px] font-semibold leading-5 text-ink">{toast.title}</div>
        {toast.message && (
          <div data-toast-message className="mt-0.5 whitespace-pre-line wrap-break-word text-[14px] leading-5 text-ink-muted">
            {toast.message}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        className="toast-close pointer-events-auto -my-1 shrink-0 rounded-[4px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        aria-label="Dismiss"
      >
        <X size={18} />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useAtomValue(toastsAtom);
  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifications"
      className={cn(
        "toast-stack pointer-events-none fixed z-1400 flex w-[360px] max-w-[calc(100vw-1.5rem)] flex-col gap-2",
      )}
    >
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} />
      ))}
    </div>
  );
}
