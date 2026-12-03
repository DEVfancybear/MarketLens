"use client";
import { useRef, useState } from "react";
import { ChevronRight } from "@/components/ui/icons";
import { cn } from "@/utils/cn";
import type { DrawingAction } from "./useDrawingActions";

/**
 * Rows of a drawing action menu in TradingView's menu chrome (`tv-menu*`
 * classes: 32px rows, 14px labels, 28px icon column, dim 12px shortcuts,
 * full-width 1px separators). Rows with `children` open a sub-menu to the
 * right on hover or click, like TradingView's "›" items.
 */
export function DrawingActionList({ items }: { items: readonly DrawingAction[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const hasIcons = items.some((item) => !("divider" in item && item.divider) && item.icon);

  return (
    <>
      {items.map((item, index) => {
        if ("divider" in item && item.divider) {
          return <div key={`d${index}`} role="separator" className="my-1.5 h-px bg-(--menu-separator)" />;
        }
        const submenu = item.children;
        const expanded = submenu ? open === index : undefined;
        return (
          <div
            key={`${item.label}-${index}`}
            className="relative"
            onPointerEnter={() => {
              cancelClose();
              setOpen(submenu ? index : null);
            }}
            onPointerLeave={() => {
              if (!submenu) return;
              cancelClose();
              closeTimer.current = setTimeout(() => setOpen((v) => (v === index ? null : v)), 150);
            }}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup={submenu ? "menu" : undefined}
              aria-expanded={expanded}
              data-active={expanded || undefined}
              onClick={() => (submenu ? setOpen(expanded ? null : index) : item.onClick?.())}
              className={cn("tv-menu-item", item.danger && "hover:text-bear")}
            >
              {hasIcons && <span className="tv-menu-icon">{item.icon}</span>}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.shortcut && <span className="tv-menu-shortcut">{item.shortcut}</span>}
              {submenu && <ChevronRight size={16} className="-mr-2 ml-auto shrink-0 text-ink-muted" />}
            </button>
            {submenu && expanded && submenu.length > 0 && (
              <div
                role="menu"
                aria-label={item.label}
                className="tv-menu absolute left-full top-[-6px] z-10 min-w-[200px]"
              >
                <DrawingActionList items={submenu} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
