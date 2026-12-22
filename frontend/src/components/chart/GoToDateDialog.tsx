"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "@/components/ui/icons";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { withFinally } from "@/utils/async";
import { cn } from "@/utils/cn";
import { focusFirstWithin, trapFocusWithin } from "@/utils/focusManagement";
import {
  GO_TO_TIME_OPTIONS,
  calendarCells,
  formatDateInput,
  formatTimeInput,
  goToYearBlockStart,
  isValidDateDraft,
  isValidTimeDraft,
  parseLocalDateTime,
} from "./chartTimeNavigation";

/**
 * TradingView "Go to" dialog (Alt+G), measured on tradingview.com 2026-12-04:
 * 302px wide, centred in the window, no backdrop, closes on an outside click.
 * Tabs "Date" (one date + time, future days disabled) and "Custom range"
 * (start and end date + time; the calendar edits the focused field). The time
 * field is disabled on daily and longer intervals and offers a 15-minute list.
 * The calendar title cycles days -> months -> 20-year block.
 */

export type GoToDialogTab = "date" | "range";

/**
 * What TradingView remembers between openings (measured 2026-12-04): the last
 * tab, even after Escape, Cancel or an outside click; the Date values only
 * after a Go to (a cancelled draft reopens on today 00:00).
 */
export type GoToDialogMemory = {
  tab: GoToDialogTab;
  date: string | null;
  time: string | null;
};

type RangeField = "start" | "end";
type FieldId = "date" | "time" | "startDate" | "startTime" | "endDate" | "endTime";
type CalendarView = "days" | "months" | "years";

const DIALOG_WIDTH = 302;
const DIALOG_HEIGHT = 565;
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthTitle(date: Date): string {
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
}

function monthOf(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : null;
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10 4h1v2h6V4h1v2h2.5A2.5 2.5 0 0 1 23 8.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 5 19.5v-11A2.5 2.5 0 0 1 7.5 6H10V4zm8 3H7.5C6.67 7 6 7.67 6 8.5v11c0 .83.67 1.5 1.5 1.5h13c.83 0 1.5-.67 1.5-1.5v-11c0-.83-.67-1.5-1.5-1.5H18zm-3 2h-2v2h2V9zm-7 4h2v2H8v-2zm12-4h-2v2h2V9zm-7 4h2v2h-2v-2zm-3 4H8v2h2v-2zm3 0h2v2h-2v-2zm7-4h-2v2h2v-2z"
      />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" aria-hidden="true">
      <path
        fill="currentColor"
        d="M14 3c6.075 0 11 4.925 11 11s-4.925 11-11 11S3 20.075 3 14 7.925 3 14 3m0 1C8.477 4 4 8.477 4 14s4.477 10 10 10 10-4.477 10-10S19.523 4 14 4m1 12h-5v-1h4V8h1z"
      />
    </svg>
  );
}

function ChevronIcon({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      viewBox="0 0 28 28"
      width="28"
      height="28"
      aria-hidden="true"
      style={flip ? { transform: "scaleX(-1)" } : undefined}
    >
      <path fill="currentColor" d="m16.47 7.47 1.06 1.06L12.06 14l5.47 5.47-1.06 1.06L9.94 14l6.53-6.53Z" />
    </svg>
  );
}

function DateField({
  label,
  value,
  invalid,
  inputRef,
  onChange,
  onFocus,
  onSubmit,
}: {
  label: string;
  value: string;
  invalid: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
  onFocus?: () => void;
  onSubmit: () => void;
}) {
  const localRef = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? localRef;
  return (
    <div className="go-to-field w-[150px]" data-invalid={invalid || undefined}>
      <input
        ref={ref}
        aria-label={label}
        aria-invalid={invalid || undefined}
        placeholder="YYYY-MM-DD"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
      <span
        className="flex cursor-text"
        onMouseDown={(event) => {
          event.preventDefault();
          ref.current?.focus();
        }}
      >
        <CalendarIcon />
      </span>
    </div>
  );
}

function TimeField({
  label,
  value,
  disabled,
  invalid,
  open,
  onOpenChange,
  onChange,
  onSubmit,
}: {
  label: string;
  value: string;
  disabled: boolean;
  invalid: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selectedIndex = GO_TO_TIME_OPTIONS.indexOf(value);

  useLayoutEffect(() => {
    if (!open || !listRef.current) return;
    // Open at the selected time, or the last step before a typed time.
    const index =
      selectedIndex >= 0
        ? selectedIndex
        : Math.max(0, GO_TO_TIME_OPTIONS.filter((option) => option <= value).length - 1);
    listRef.current.scrollTop = index * 32;
  }, [open, selectedIndex, value]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (open) onOpenChange(false);
      else onSubmit();
    }
  };

  return (
    <div
      className="go-to-field relative w-[100px]"
      data-disabled={disabled || undefined}
      data-invalid={(!disabled && invalid) || undefined}
    >
      <input
        ref={inputRef}
        aria-label={label}
        aria-invalid={(!disabled && invalid) || undefined}
        role="combobox"
        aria-expanded={open}
        aria-controls={open && !disabled ? listId : undefined}
        aria-haspopup="listbox"
        value={disabled ? "00:00" : value}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.value);
          onOpenChange(true);
        }}
        onFocus={(event) => {
          event.currentTarget.select();
          onOpenChange(true);
        }}
        onClick={() => onOpenChange(true)}
        onBlur={() => onOpenChange(false)}
        onKeyDown={onKeyDown}
      />
      <span
        className="flex cursor-text"
        onMouseDown={(event) => {
          event.preventDefault();
          if (!disabled) inputRef.current?.focus();
        }}
      >
        <ClockIcon />
      </span>
      {open && !disabled && (
        <div ref={listRef} id={listId} role="listbox" aria-label={label} className="tv-menu go-to-time-list">
          {GO_TO_TIME_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={option === value}
              className="go-to-time-option"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(option);
                onOpenChange(false);
              }}
            >
              {option}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function GoToCalendar({
  month,
  onMonthChange,
  today,
  disableFuture,
  selected,
  rangeStart,
  rangeEnd,
  onPickDay,
}: {
  month: Date;
  onMonthChange: (month: Date) => void;
  today: string;
  disableFuture: boolean;
  selected: string[];
  rangeStart?: string;
  rangeEnd?: string;
  onPickDay: (date: string) => void;
}) {
  const [view, setView] = useState<CalendarView>("days");
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const todayMonth = monthOf(today) ?? new Date();
  const todayYear = todayMonth.getFullYear();
  const blockStart = goToYearBlockStart(year);
  const monthKey = (y: number, m: number) => y * 12 + m;
  const todayKey = monthKey(todayYear, todayMonth.getMonth());

  const canGoNext =
    !disableFuture ||
    (view === "days"
      ? monthKey(year, monthIndex) < todayKey
      : view === "months"
        ? year < todayYear
        : blockStart + 20 <= todayYear);

  const shift = (direction: 1 | -1) => {
    if (view === "days") onMonthChange(new Date(year, monthIndex + direction, 1));
    else if (view === "months") onMonthChange(new Date(year + direction, monthIndex, 1));
    else onMonthChange(new Date(year + direction * 20, monthIndex, 1));
  };

  const title =
    view === "days"
      ? monthTitle(month)
      : view === "months"
        ? String(year)
        : `${blockStart} - ${blockStart + 19}`;

  return (
    <div data-go-to-calendar={view}>
      <div className="mt-[17px] flex h-[34px] items-center justify-between px-[3px]">
        <button
          type="button"
          aria-label={view === "days" ? "Previous month" : view === "months" ? "Previous year" : "Previous years"}
          className="go-to-nav"
          onClick={() => shift(-1)}
        >
          <ChevronIcon />
        </button>
        <button
          type="button"
          className="go-to-title"
          data-active={view !== "days" || undefined}
          disabled={view === "years"}
          onClick={() => setView(view === "days" ? "months" : "years")}
        >
          {title}
        </button>
        <button
          type="button"
          aria-label={view === "days" ? "Next month" : view === "months" ? "Next year" : "Next years"}
          className="go-to-nav"
          disabled={!canGoNext}
          onClick={() => shift(1)}
        >
          <ChevronIcon flip />
        </button>
      </div>

      {view === "days" && (
        <>
          <div className="go-to-label-row mt-3 grid-cols-[repeat(7,34px)] justify-between">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="mt-3 grid h-[226px] grid-cols-[repeat(7,34px)] content-start justify-between gap-y-1">
            {calendarCells(year, monthIndex).map((cell) => {
              if (!cell.inMonth) return <span key={cell.key} aria-hidden="true" />;
              const isSelected = selected.includes(cell.date);
              const inRange =
                !isSelected &&
                rangeStart != null &&
                rangeEnd != null &&
                cell.date > rangeStart &&
                cell.date < rangeEnd;
              return (
                <button
                  key={cell.key}
                  type="button"
                  className="go-to-day"
                  aria-pressed={isSelected}
                  aria-current={cell.date === today ? "date" : undefined}
                  data-today={cell.date === today || undefined}
                  data-in-range={inRange || undefined}
                  disabled={disableFuture && cell.date > today}
                  onClick={() => onPickDay(cell.date)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </>
      )}

      {view === "months" && (
        <>
          <div className="go-to-label-row mt-3">Months</div>
          <div className="mt-3 grid h-[226px] grid-cols-3 content-between gap-x-1">
            {MONTHS.map((label, index) => (
              <button
                key={label}
                type="button"
                className="go-to-cell"
                aria-pressed={index === monthIndex}
                disabled={disableFuture && monthKey(year, index) > todayKey}
                onClick={() => {
                  onMonthChange(new Date(year, index, 1));
                  setView("days");
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      {view === "years" && (
        <>
          <div className="go-to-label-row mt-3">Years</div>
          <div className="mt-3 grid h-[226px] grid-cols-4 content-between gap-x-1">
            {Array.from({ length: 20 }, (_, index) => blockStart + index).map((value) => (
              <button
                key={value}
                type="button"
                className="go-to-cell"
                aria-pressed={value === year}
                disabled={disableFuture && value > todayYear}
                onClick={() => {
                  onMonthChange(new Date(value, monthIndex, 1));
                  setView("months");
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function GoToDateDialog({
  timeZone,
  allowSpecificTime,
  memory,
  visibleRange,
  onApplyDate,
  onApplyRange,
  onRemember,
  onClose,
}: {
  timeZone?: string;
  allowSpecificTime: boolean;
  memory: GoToDialogMemory | null;
  /** Visible chart range (Unix seconds), the Custom range defaults. */
  visibleRange: { from: number; to: number } | null;
  onApplyDate: (time: number) => Promise<void>;
  onApplyRange: (from: number, to: number) => Promise<void>;
  onRemember: (memory: GoToDialogMemory) => void;
  onClose: () => void;
}) {
  const [today] = useState(() => formatDateInput(Date.now(), timeZone));
  const [tab, setTab] = useState<GoToDialogTab>(memory?.tab ?? "date");
  const [date, setDate] = useState(memory?.date ?? today);
  const [time, setTime] = useState(memory?.time ?? "00:00");
  const [startDate, setStartDate] = useState(() =>
    visibleRange ? formatDateInput(visibleRange.from * 1000, timeZone) : today,
  );
  const [startTime, setStartTime] = useState(() =>
    visibleRange ? formatTimeInput(visibleRange.from * 1000, timeZone) : "00:00",
  );
  const [endDate, setEndDate] = useState(() =>
    visibleRange ? formatDateInput(visibleRange.to * 1000, timeZone) : today,
  );
  const [endTime, setEndTime] = useState(() =>
    visibleRange ? formatTimeInput(visibleRange.to * 1000, timeZone) : "00:00",
  );
  const [activeField, setActiveField] = useState<RangeField>("start");
  const [month, setMonth] = useState<Date>(
    () => monthOf(tab === "date" ? date : startDate) ?? new Date(),
  );
  const [invalid, setInvalid] = useState<ReadonlySet<FieldId>>(new Set());
  const [openTimeList, setOpenTimeList] = useState<FieldId | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);

  const clearInvalid = (field: FieldId) => {
    setApplyError(null);
    setInvalid((current) => {
      if (!current.has(field)) return current;
      const next = new Set(current);
      next.delete(field);
      return next;
    });
  };

  const followMonth = (value: string) => {
    const next = monthOf(value);
    if (next && isValidDateDraft(value)) setMonth(next);
  };

  const switchTab = (next: GoToDialogTab) => {
    if (next === tab) return;
    setTab(next);
    onRemember({ tab: next, date: memory?.date ?? null, time: memory?.time ?? null });
    setInvalid(new Set());
    setApplyError(null);
    setOpenTimeList(null);
    const value = next === "date" ? date : activeField === "start" ? startDate : endDate;
    setMonth(monthOf(value) ?? new Date());
  };

  const pickDay = (picked: string) => {
    if (tab === "date") {
      setDate(picked);
      clearInvalid("date");
      return;
    }
    if (activeField === "start") {
      setStartDate(picked);
      clearInvalid("startDate");
      // TradingView moves on to the end field after the start is picked.
      endRef.current?.focus();
      return;
    }
    if (picked < startDate) {
      setStartDate(picked);
      clearInvalid("startDate");
    } else {
      setEndDate(picked);
      clearInvalid("endDate");
    }
  };

  const submit = async () => {
    if (isApplying) return;
    const bad = new Set<FieldId>();
    const timeOk = (value: string) => !allowSpecificTime || isValidTimeDraft(value);
    if (tab === "date") {
      if (!isValidDateDraft(date) || date > today) bad.add("date");
      if (!timeOk(time)) bad.add("time");
    } else {
      if (!isValidDateDraft(startDate)) bad.add("startDate");
      if (!isValidDateDraft(endDate)) bad.add("endDate");
      if (!timeOk(startTime)) bad.add("startTime");
      if (!timeOk(endTime)) bad.add("endTime");
    }
    setInvalid(bad);
    if (bad.size > 0) return;

    const at = (d: string, t: string) =>
      parseLocalDateTime(d, allowSpecificTime ? t : "00:00", timeZone);
    /** False when a picked date does not parse, so nothing was applied. */
    const apply = async (): Promise<boolean> => {
      if (tab === "date") {
        const target = at(date, time);
        if (target == null) return false;
        await onApplyDate(target);
      } else {
        const from = at(startDate, startTime);
        const to = at(endDate, endTime);
        if (from == null || to == null) return false;
        await onApplyRange(Math.min(from, to), Math.max(from, to));
      }
      return true;
    };
    setApplyError(null);
    setIsApplying(true);
    await withFinally(async () => {
      try {
        if (!(await apply())) return;
        onRemember({ tab, date, time });
        onClose();
      } catch (error) {
        setApplyError(
          error instanceof Error ? error.message : "Unable to load the selected date",
        );
      }
    }, () => setIsApplying(false));
  };

  const initialPosition = useCallback(
    () => ({
      left: Math.round((window.innerWidth - DIALOG_WIDTH) / 2),
      top: Math.round((window.innerHeight - DIALOG_HEIGHT) / 2),
    }),
    [],
  );
  const { dialogRef, dialogElementRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog({ initialPosition });

  useEffect(() => {
    const frame = window.requestAnimationFrame(() =>
      focusFirstWithin(dialogElementRef.current, 'input[aria-label="Date"], input[aria-label="Start date"]'),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [dialogElementRef]);

  const rangeSelected = [startDate, endDate].filter(isValidDateDraft);

  const dialog = (
    <div
      data-chart-ui
      className="platform-dialog-overlay fixed inset-0 z-900"
      onMouseDown={isApplying ? undefined : onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="go-to-dialog-title"
        aria-busy={isApplying}
        data-go-to-dialog={tab}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !isApplying) {
            event.preventDefault();
            onClose();
            return;
          }
          trapFocusWithin(event);
        }}
        className="tv-dialog platform-dialog fixed"
        style={{ width: DIALOG_WIDTH, ...dialogStyle }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div
          data-dialog-header
          {...dragHandleProps}
          className={cn("tv-dialog-header", dragHandleClassName)}
        >
          <div id="go-to-dialog-title" className="tv-dialog-title">Go to</div>
          <button
            type="button"
            aria-label="Close"
            disabled={isApplying}
            onClick={onClose}
            className="-mr-[3px] flex h-[34px] w-[34px] items-center justify-center rounded-[8px] text-ink-muted hover:bg-(--menu-hover) hover:text-ink focus-ring disabled:cursor-wait disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div role="tablist" data-dialog-tabs className="go-to-tabs">
          {(
            [
              ["date", "Date"],
              ["range", "Custom range"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className="go-to-tab"
              onClick={() => switchTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div data-dialog-body className="px-5 pt-[17px]">
          {tab === "date" ? (
            <div className="flex justify-between">
              <DateField
                label="Date"
                value={date}
                invalid={invalid.has("date")}
                inputRef={dateRef}
                onChange={(value) => {
                  setDate(value);
                  followMonth(value);
                  clearInvalid("date");
                }}
                onSubmit={() => void submit()}
              />
              <TimeField
                label="Time"
                value={time}
                disabled={!allowSpecificTime}
                invalid={invalid.has("time")}
                open={openTimeList === "time"}
                onOpenChange={(open) => setOpenTimeList(open ? "time" : null)}
                onChange={(value) => {
                  setTime(value);
                  clearInvalid("time");
                }}
                onSubmit={() => void submit()}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {(
                [
                  ["start", "Start", startDate, setStartDate, startTime, setStartTime, startRef],
                  ["end", "End", endDate, setEndDate, endTime, setEndTime, endRef],
                ] as const
              ).map(([field, label, dateValue, setDateValue, timeValue, setTimeValue, ref]) => {
                const dateId: FieldId = field === "start" ? "startDate" : "endDate";
                const timeId: FieldId = field === "start" ? "startTime" : "endTime";
                return (
                  <div key={field} className="flex justify-between">
                    <DateField
                      label={`${label} date`}
                      value={dateValue}
                      invalid={invalid.has(dateId)}
                      inputRef={ref}
                      onFocus={() => {
                        setActiveField(field);
                        followMonth(dateValue);
                      }}
                      onChange={(value) => {
                        setDateValue(value);
                        followMonth(value);
                        clearInvalid(dateId);
                      }}
                      onSubmit={() => void submit()}
                    />
                    <TimeField
                      label={`${label} time`}
                      value={timeValue}
                      disabled={!allowSpecificTime}
                      invalid={invalid.has(timeId)}
                      open={openTimeList === timeId}
                      onOpenChange={(open) => setOpenTimeList(open ? timeId : null)}
                      onChange={(value) => {
                        setTimeValue(value);
                        clearInvalid(timeId);
                      }}
                      onSubmit={() => void submit()}
                    />
                  </div>
                );
              })}
            </div>
          )}

          <GoToCalendar
            month={month}
            onMonthChange={setMonth}
            today={today}
            disableFuture={tab === "date"}
            selected={tab === "date" ? [date] : rangeSelected}
            rangeStart={tab === "range" ? startDate : undefined}
            rangeEnd={tab === "range" ? endDate : undefined}
            onPickDay={pickDay}
          />

          {applyError && (
            <p role="alert" className="mt-2 text-xs font-medium text-bear">
              {applyError}
            </p>
          )}
        </div>

        <div data-dialog-footer className="mt-[25px] flex h-[66px] shrink-0 items-center justify-end gap-3 px-5">
          <button
            type="button"
            disabled={isApplying}
            onClick={onClose}
            className="tv-button tv-button-secondary text-[16px] disabled:cursor-wait"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isApplying}
            onClick={() => void submit()}
            className="tv-button tv-button-primary text-[16px] disabled:cursor-wait"
          >
            {isApplying && <Loader2 size={15} className="animate-spin" />}
            {isApplying ? "Loading" : "Go to"}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(dialog, document.body);
}
