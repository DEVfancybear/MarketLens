"use client";

import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, Plus, Star, X } from "@/components/ui/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dropdown } from "@/components/ui/Dropdown";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { useChartPickWarmup } from "@/hooks/useChartSymbolSwitch";
import { useTimeframeFavorites } from "@/hooks/useTimeframeFavorites";
import type { Timeframe } from "@/types";
import { cn } from "@/utils/cn";
import {
  CUSTOM_INTERVAL_TYPES,
  type CustomIntervalType,
  TIMEFRAME_COLLAPSED_GROUPS_KEY,
  TIMEFRAME_MENU_GROUPS,
  customIntervalToTimeframe,
  normalizeCollapsedTimeframeGroups,
  timeframeShortLabel,
  toggleCollapsedTimeframeGroup,
  visibleToolbarTimeframes,
} from "./timeframeSelectorModel";
import { localStore } from "@/services/storage";

export function TimeframeSelector({
  timeframe,
  onChange,
}: {
  timeframe: Timeframe;
  onChange: (timeframe: Timeframe) => void;
}) {
  const { favorites, toggleFavorite, addFavorite } = useTimeframeFavorites();
  const warmPick = useChartPickWarmup();
  const [customOpen, setCustomOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);

  useEffect(() => {
    setCollapsedGroups(
      normalizeCollapsedTimeframeGroups(
        localStore.get<string[]>(TIMEFRAME_COLLAPSED_GROUPS_KEY, []),
      ),
    );
  }, []);

  const toggleGroup = useCallback((label: string) => {
    setCollapsedGroups((current) => {
      const next = toggleCollapsedTimeframeGroup(current, label);
      localStore.set(TIMEFRAME_COLLAPSED_GROUPS_KEY, next);
      return next;
    });
  }, []);

  const visible = useMemo(
    () => visibleToolbarTimeframes(favorites, timeframe),
    [favorites, timeframe],
  );

  return (
    <div className="flex items-center gap-0.5">
      {visible.map((tf) => (
        <button
          key={tf}
          type="button"
          onClick={() => onChange(tf)}
          onMouseEnter={() => warmPick({ timeframe: tf })}
          onMouseLeave={() => warmPick(null)}
          className={cn(
            "h-[34px] min-w-[30px] rounded-[4px] px-2 text-[14px] transition-colors",
            tf === timeframe
              ? "text-brand hover:bg-terminal-hover"
              : "text-ink hover:bg-terminal-hover",
          )}
        >
          {timeframeShortLabel(tf)}
        </button>
      ))}

      <Dropdown
        width={236}
        trigger={(open) => (
          <button
            type="button"
            aria-label="Select interval"
            title="Select interval (type a number or press ,)"
            className={cn(
              "flex h-[34px] w-5 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-terminal-hover hover:text-ink",
              open && "bg-terminal-hover text-ink",
            )}
          >
            <ChevronDown size={14} />
          </button>
        )}
      >
        {(close) => (
          <div className="max-h-[min(640px,calc(100vh-72px))] overflow-x-hidden overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                close();
                setCustomOpen(true);
              }}
              className="tv-menu-item"
            >
              <span className="tv-menu-icon">
                <Plus size={18} />
              </span>
              <span>Add custom interval...</span>
            </button>

            {TIMEFRAME_MENU_GROUPS.map((group) => (
              <div key={group.label}>
                <div className="tv-menu-separator ml-0!" />
                <button
                  type="button"
                  aria-expanded={!collapsedGroups.includes(group.label)}
                  onClick={() => toggleGroup(group.label)}
                  className="tv-menu-section flex w-full cursor-pointer items-center justify-between uppercase hover:text-ink"
                >
                  <span>{group.label}</span>
                  {collapsedGroups.includes(group.label) ? (
                    <ChevronDown size={14} />
                  ) : (
                    <ChevronUp size={14} />
                  )}
                </button>
                <div hidden={collapsedGroups.includes(group.label)}>
                  {group.items.map((item) => {
                    const supported = Boolean(item.timeframe);
                    const active = item.timeframe === timeframe;
                    const favorite =
                      item.timeframe != null &&
                      favorites.includes(item.timeframe);

                    return (
                      <button
                        key={`${group.label}:${item.label}`}
                        type="button"
                        disabled={!supported}
                        onClick={() => {
                          if (!item.timeframe) return;
                          onChange(item.timeframe);
                          close();
                        }}
                        onMouseEnter={() => warmPick(item.timeframe ? { timeframe: item.timeframe } : null)}
                        onMouseLeave={() => warmPick(null)}
                        data-active={active}
                        className={cn(
                          "tv-menu-item group",
                          active && "bg-terminal-hover text-ink",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {item.label}
                        </span>
                        {item.timeframe && (
                          <span
                            role="button"
                            tabIndex={0}
                            aria-label={
                              favorite
                                ? "Remove from favorite intervals"
                                : "Add to favorite intervals"
                            }
                            title={
                              favorite
                                ? "Remove from favorite intervals"
                                : "Add to favorite intervals"
                            }
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              toggleFavorite(item.timeframe!);
                            }}
                            onKeyDown={(event) => {
                              if (event.key !== "Enter" && event.key !== " ") {
                                return;
                              }
                              event.preventDefault();
                              event.stopPropagation();
                              toggleFavorite(item.timeframe!);
                            }}
                            className={cn(
                              "flex h-6 w-6 shrink-0 items-center justify-center rounded-xs",
                              favorite
                                ? "text-ink"
                                : active
                                  ? "text-ink-faint"
                                  : "text-ink-faint opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100",
                            )}
                          >
                            <Star
                              size={16}
                              fill={favorite ? "currentColor" : "none"}
                            />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Dropdown>

      {customOpen && (
        <CustomIntervalDialog
          onClose={() => setCustomOpen(false)}
          onAdd={(nextTimeframe) => {
            addFavorite(nextTimeframe);
            onChange(nextTimeframe);
            setCustomOpen(false);
          }}
        />
      )}
    </div>
  );
}

function CustomIntervalDialog({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (timeframe: Timeframe) => void;
}) {
  const [type, setType] = useState<CustomIntervalType>("minutes");
  const [typeOpen, setTypeOpen] = useState(false);
  const [interval, setInterval] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const resolved = customIntervalToTimeframe(type, interval);
  const initialPosition = useCallback(
    () => ({
      left: Math.min(48, window.innerWidth * 0.04),
      top: Math.min(96, window.innerHeight * 0.12),
    }),
    [],
  );
  const { dialogRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog({
      initialPosition,
      boundsMargin: 8,
    });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const add = () => {
    if (!resolved) return;
    onAdd(resolved);
  };

  return createPortal(
    <div
      data-chart-ui
      className="platform-dialog-overlay fixed inset-0 z-900 bg-(--scrim)"
      onMouseDown={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-interval-title"
        className="tv-dialog platform-dialog fixed w-[420px] max-w-[calc(100vw-24px)] overflow-visible!"
        style={dialogStyle}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div
          data-dialog-header
          {...dragHandleProps}
          className={cn("tv-dialog-header", dragHandleClassName)}
        >
          <div id="custom-interval-title" className="tv-dialog-title">
            Add custom interval
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-terminal-hover hover:text-ink focus-ring"
          >
            <X size={22} />
          </button>
        </div>

        <div data-dialog-body className="space-y-3 overflow-y-auto px-5 pb-5 pt-2">
          <div className="grid grid-cols-[96px_minmax(0,180px)] items-center gap-3">
            <label className="text-[14px] text-ink-muted">
              Type
            </label>
            <div className="relative">
              <button
                type="button"
                onClick={() => setTypeOpen((open) => !open)}
                className="tv-input flex w-full items-center justify-between text-left"
              >
                <span>{type}</span>
                <ChevronDown
                  size={16}
                  className={cn(
                    "text-ink-muted transition-transform",
                    typeOpen && "rotate-180",
                  )}
                />
              </button>
              {typeOpen && (
                <div className="tv-menu mobile-popover absolute left-0 top-[38px] z-95 min-w-[132px]">
                  {CUSTOM_INTERVAL_TYPES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setType(item);
                        setTypeOpen(false);
                      }}
                      data-active={item === type}
                      className={cn(
                        "tv-menu-item",
                        item === type && "bg-terminal-hover",
                      )}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-[96px_minmax(0,180px)] items-center gap-3">
            <label
              htmlFor="custom-interval-value"
              className="text-[14px] text-ink-muted"
            >
              Interval
            </label>
            <input
              ref={inputRef}
              id="custom-interval-value"
              value={interval}
              inputMode="numeric"
              onChange={(event) => {
                const next = event.target.value.replace(/[^\d]/g, "");
                setInterval(next);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") add();
              }}
              className="tv-input"
            />
          </div>
        </div>

        <div data-dialog-footer className="tv-dialog-footer justify-end!">
          <button
            type="button"
            onClick={onClose}
            className="tv-button tv-button-secondary focus-ring"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!resolved}
            onClick={add}
            className="tv-button tv-button-primary focus-ring"
          >
            Add
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
