"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { CalendarDays, PaintBucket, X } from "@/components/ui/icons";
import { ColorPickerPopover, ColorSwatchButton } from "@/components/ui/ColorPicker";
import {
  chartSettingsOpenAtom,
  gridVisibleAtom,
  sessionBreaksStyleAtom,
  sessionBreaksVisibleAtom,
  setGridVisibleAtom,
  setSessionBreaksStyleAtom,
  setSessionBreaksVisibleAtom,
} from "@/store/uiStore";
import type { SessionBreaksStyle } from "@/services/market-data/sessionBreaks";
import { cn } from "@/utils/cn";

type ChartSettingsTab = "canvas" | "events";

const TABS: readonly { id: ChartSettingsTab; label: string; icon: ReactNode }[] = [
  { id: "canvas", label: "Canvas", icon: <PaintBucket size={20} /> },
  { id: "events", label: "Events", icon: <CalendarDays size={20} /> },
];

interface ChartSettingsSnapshot {
  gridVisible: boolean;
  sessionBreaksVisible: boolean;
  sessionBreaksStyle: SessionBreaksStyle;
}

/**
 * TradingView's chart Settings dialog (measured 2026-12-21 on
 * tradingview.com): 750 px wide, "Settings" title, a 206 px column of 40 px
 * tabs on the left and rows 50 px apart on the right, Cancel / Ok at the
 * bottom. Edits show on the chart at once; Cancel, Esc, × and a click outside
 * put back what was set when the dialog opened, Ok keeps them.
 */
export function ChartSettingsDialog() {
  const [open, setOpen] = useAtom(chartSettingsOpenAtom);
  if (!open || typeof document === "undefined") return null;
  return createPortal(<ChartSettingsDialogBody onClose={() => setOpen(false)} />, document.body);
}

function ChartSettingsDialogBody({ onClose }: { onClose: () => void }) {
  const gridVisible = useAtomValue(gridVisibleAtom);
  const sessionBreaksVisible = useAtomValue(sessionBreaksVisibleAtom);
  const sessionBreaksStyle = useAtomValue(sessionBreaksStyleAtom);
  const setGridVisible = useSetAtom(setGridVisibleAtom);
  const setSessionBreaksVisible = useSetAtom(setSessionBreaksVisibleAtom);
  const setSessionBreaksStyle = useSetAtom(setSessionBreaksStyleAtom);
  const [tab, setTab] = useState<ChartSettingsTab>("canvas");
  const [snapshot] = useState<ChartSettingsSnapshot>(() => ({
    gridVisible,
    sessionBreaksVisible,
    sessionBreaksStyle,
  }));
  const dialogRef = useRef<HTMLDivElement>(null);

  const cancel = () => {
    setGridVisible(snapshot.gridVisible);
    setSessionBreaksVisible(snapshot.sessionBreaksVisible);
    setSessionBreaksStyle(snapshot.sessionBreaksStyle);
    onClose();
  };
  const cancelRef = useRef(cancel);
  useEffect(() => {
    cancelRef.current = cancel;
  });

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus({ preventScroll: true });
    // Bubble phase: an open colour picker stops its own Escape first.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      cancelRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className="platform-dialog-overlay fixed inset-0 z-1100 flex items-center justify-center"
      data-chart-ui
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cancel();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        data-chart-settings-dialog
        className="tv-dialog platform-dialog h-[min(548px,calc(100dvh-24px))] w-[min(750px,calc(100vw-24px))] outline-none"
      >
        <header data-dialog-header className="tv-dialog-header shrink-0">
          <h2 className="tv-dialog-title min-w-0 truncate">Settings</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={cancel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-(--menu-hover) hover:text-ink"
          >
            <X size={20} />
          </button>
        </header>
        <div className="flex min-h-0 flex-1">
          <div
            role="tablist"
            aria-orientation="vertical"
            className="flex w-[226px] shrink-0 flex-col pl-5 pt-3 max-sm:w-[64px] max-sm:pl-2"
          >
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  "flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-[14px] text-ink-muted transition-colors hover:text-ink",
                  tab === item.id ? "bg-(--menu-hover) text-ink" : "hover:bg-(--menu-hover)",
                )}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center">{item.icon}</span>
                <span className="truncate max-sm:hidden">{item.label}</span>
              </button>
            ))}
          </div>
          <div role="tabpanel" className="min-w-0 flex-1 overflow-y-auto px-5 pb-5 pt-[30px]">
            {tab === "canvas" && (
              <Section title="Chart basic styles">
                <CheckboxRow label="Grid lines" checked={gridVisible} onChange={setGridVisible} />
              </Section>
            )}
            {tab === "events" && (
              <Section title="Events">
                <CheckboxRow
                  label="Session breaks"
                  checked={sessionBreaksVisible}
                  onChange={setSessionBreaksVisible}
                >
                  <LineStyleButton
                    label="Session breaks style"
                    value={sessionBreaksStyle}
                    disabled={!sessionBreaksVisible}
                    onChange={setSessionBreaksStyle}
                  />
                </CheckboxRow>
              </Section>
            )}
          </div>
        </div>
        <footer data-dialog-footer className="tv-dialog-footer justify-end">
          <button type="button" onClick={cancel} className="tv-button tv-button-secondary">
            Cancel
          </button>
          <button type="button" onClick={onClose} className="tv-button tv-button-primary">
            Ok
          </button>
        </footer>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-[10px] text-[11px] uppercase leading-3 text-ink-faint">{title}</h3>
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

/** A 50 px row: checkbox and label, then the row's controls from x = 158. */
function CheckboxRow({
  label,
  checked,
  onChange,
  children,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-[50px] items-center">
      <label className="flex w-[158px] shrink-0 cursor-pointer items-center gap-2 text-[14px] text-ink-muted">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="h-[18px] w-[18px] shrink-0 rounded-sm border-terminal-border-strong accent-brand"
        />
        <span className="min-w-0 truncate">{label}</span>
      </label>
      {children}
    </div>
  );
}

/** Colour + opacity, thickness 1-4 and solid/dashed/dotted in one picker. */
function LineStyleButton({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: SessionBreaksStyle;
  disabled?: boolean;
  onChange: (patch: Partial<SessionBreaksStyle>) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ColorSwatchButton
        color={value.color}
        label={label}
        line={{ width: value.width, style: value.style }}
        disabled={disabled}
        expanded={open}
        onClick={() => setOpen((current) => !current)}
      />
      {open && !disabled && (
        <ColorPickerPopover
          value={value.color}
          onChange={(color) => onChange({ color })}
          line={{
            width: value.width,
            style: value.style,
            onWidth: (width) => onChange({ width: width as SessionBreaksStyle["width"] }),
            onStyle: (style) => onChange({ style }),
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
