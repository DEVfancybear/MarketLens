"use client";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "@/components/ui/icons";
import { cn } from "@/utils/cn";
import { getViewportRect } from "@/utils/viewport";

export interface TvSelectOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
  /** 28px icon before the label (TradingView plot-type menu). */
  icon?: ReactNode;
}

type ListPosition = { left: number; top: number; minWidth: number; maxHeight: number };

const VIEWPORT_PADDING = 8;

/**
 * TradingView dialog select (measured 2026-12-09, chart Settings > Buttons):
 * a 34px `.tv-field` trigger whose 18px chevron turns over while open, and a
 * listbox flush under it (`.tv-listbox`: #131313, r10, 6px padding, 32px r6
 * rows, #222 hover, selected #f2f2f2 with black text).
 *
 * Focus stays on the trigger (combobox + aria-activedescendant), so dialog
 * focus traps and Escape handling keep working while the list is open.
 */
export function TvSelect<T extends string | number>({
  value,
  options,
  onChange,
  className,
  disabled = false,
  id,
  iconTrigger = false,
  header,
  listClassName,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: {
  value: T;
  options: TvSelectOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  disabled?: boolean;
  id?: string;
  /** The trigger shows the selected option's icon only, without a chevron. */
  iconTrigger?: boolean;
  /** Controls above the options, in the same card (stays open while used). */
  header?: ReactNode;
  listClassName?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<ListPosition | null>(null);
  const typeahead = useRef({ text: "", at: 0 });

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const openList = useCallback(() => {
    if (disabled) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled));
    setOpen(true);
  }, [disabled, options, selectedIndex]);

  const closeList = useCallback(() => {
    setOpen(false);
    setPosition(null);
  }, []);

  const choose = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option || option.disabled) return;
      closeList();
      if (option.value !== value) onChange(option.value);
    },
    [closeList, onChange, options, value],
  );

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const list = listRef.current;
    if (!trigger || !list) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = getViewportRect();
    const natural = list.scrollHeight;
    const below = viewport.bottom - rect.bottom - VIEWPORT_PADDING;
    const above = rect.top - viewport.top - VIEWPORT_PADDING;
    const openBelow = below >= Math.min(natural, 200) || below >= above;
    const maxHeight = Math.max(0, openBelow ? below : above);
    const height = Math.min(natural, maxHeight);
    const width = Math.max(rect.width, list.offsetWidth);
    const left = Math.min(
      Math.max(viewport.left + VIEWPORT_PADDING, rect.left),
      Math.max(viewport.left + VIEWPORT_PADDING, viewport.right - width - VIEWPORT_PADDING),
    );
    setPosition({
      left,
      top: openBelow ? rect.bottom : rect.top - height,
      minWidth: rect.width,
      maxHeight,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const observer = new ResizeObserver(place);
    if (listRef.current) observer.observe(listRef.current);
    window.addEventListener("resize", place);
    // Capture: a scrolling dialog body moves the trigger.
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    // Capture phase: dialogs stop pointerdown propagation in React.
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return;
      closeList();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [closeList, open]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !position) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, position]);

  const step = (from: number, delta: 1 | -1) => {
    for (let i = 1; i <= options.length; i++) {
      const next = from + delta * i;
      if (next < 0 || next >= options.length) return from;
      if (!options[next].disabled) return next;
    }
    return from;
  };

  const jumpTo = (key: string) => {
    const now = Date.now();
    const state = typeahead.current;
    state.text = now - state.at > 700 ? key : state.text + key;
    state.at = now;
    const query = state.text.toLowerCase();
    const start = open ? activeIndex : selectedIndex;
    for (let i = 1; i <= options.length; i++) {
      const index = (Math.max(start, 0) + (state.text.length > 1 ? i - 1 : i)) % options.length;
      const option = options[index];
      if (!option.disabled && option.label.toLowerCase().startsWith(query)) return index;
    }
    return -1;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const key = event.key;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        event.preventDefault();
        openList();
      } else if (key.length === 1 && /\S/.test(key)) {
        const index = jumpTo(key);
        if (index >= 0) choose(index);
      }
      return;
    }
    if (key === "Escape") {
      // Close the list only: the dialog's Escape listener must not fire.
      event.preventDefault();
      event.stopPropagation();
      closeList();
    } else if (key === "Tab") {
      closeList();
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => step(index, key === "ArrowDown" ? 1 : -1));
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      setActiveIndex(key === "Home" ? step(-1, 1) : step(options.length, -1));
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      choose(activeIndex);
    } else if (key.length === 1 && /\S/.test(key)) {
      const index = jumpTo(key);
      if (index >= 0) setActiveIndex(index);
    }
  };

  const optionId = (index: number) => `${listId}-option-${index}`;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        data-open={open || undefined}
        onClick={() => (open ? closeList() : openList())}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (!listRef.current?.contains(event.relatedTarget as Node | null)) closeList();
        }}
        className={cn("tv-field tv-select-trigger", iconTrigger && "tv-select-icon-trigger", className)}
      >
        {iconTrigger ? (
          <span className="tv-select-icon" aria-hidden>{selected?.icon}</span>
        ) : (
          <>
        {/* Every label shares one grid cell, so the trigger is as wide as the
            widest option, like a native select (no width jump on change). */}
        <span className="grid min-w-0 flex-1 text-left">
          {options.map((option) => (
            <span key={String(option.value)} aria-hidden className="invisible col-start-1 row-start-1 h-0 truncate">
              {option.label}
            </span>
          ))}
          <span className="col-start-1 row-start-1 truncate">{selected?.label ?? ""}</span>
        </span>
        <ChevronDown size={18} className="tv-select-chevron" />
          </>
        )}
      </button>
      {open && typeof document !== "undefined" &&
        createPortal(
          <div
            ref={listRef}
            id={header ? undefined : listId}
            role={header ? undefined : "listbox"}
            aria-labelledby={header ? undefined : ariaLabelledBy}
            aria-label={header || ariaLabelledBy ? undefined : ariaLabel}
            data-chart-ui
            className={cn("tv-listbox", listClassName)}
            style={{
              left: position?.left ?? 0,
              top: position?.top ?? 0,
              minWidth: position?.minWidth,
              maxHeight: position?.maxHeight,
              visibility: position ? "visible" : "hidden",
            }}
            // Keep focus on the trigger while a row is pressed.
            onPointerDown={(event) => event.preventDefault()}
          >
            {header}
            {/* With a header the options are their own listbox under it. */}
            <div
              id={header ? listId : undefined}
              role={header ? "listbox" : undefined}
              aria-labelledby={header ? ariaLabelledBy : undefined}
              aria-label={header && !ariaLabelledBy ? ariaLabel : undefined}
              className="contents"
            >
            {options.map((option, index) => (
              <div
                key={String(option.value)}
                id={optionId(index)}
                data-index={index}
                role="option"
                aria-selected={index === selectedIndex}
                aria-disabled={option.disabled || undefined}
                data-active={index === activeIndex || undefined}
                className="tv-listbox-option"
                onPointerMove={() => {
                  if (!option.disabled && index !== activeIndex) setActiveIndex(index);
                }}
                onClick={() => choose(index)}
              >
                {option.icon && <span className="tv-listbox-icon" aria-hidden>{option.icon}</span>}
                {option.label}
              </div>
            ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
