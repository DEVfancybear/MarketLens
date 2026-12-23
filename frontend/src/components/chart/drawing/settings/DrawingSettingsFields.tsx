import type { ComponentProps, ReactNode } from "react";
import { Bold, Check, ChevronDown, Italic, Pencil } from "@/components/ui/icons";
import { TvSelect } from "@/components/ui/TvSelect";
import {
  ColorPickerPopover,
  ColorSwatchButton,
  LINE_THICKNESSES,
  LinePreview,
  OpacitySlider,
  type ColorLineOptions,
} from "../../../ui/ColorPicker";
import type { LineStyle } from "../../../../types/drawing";
import { cn } from "../../../../utils/cn";
import { ExactNumberField } from "./DrawingCoordinatesFields";

/** Swatch of one colour button for several lines while their colours differ (TradingView's split swatch). */
export const MIXED_SWATCH = "linear-gradient(45deg, #f7525f 0 50%, #22ab94 50% 100%)";

export function CheckBox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return <button type="button" role="checkbox" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="tv-check" />;
}

/** Dialog title with TradingView's 17px pencil; `children` stand between them. */
export function SettingsTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="flex items-center gap-2.5">
    <span className="tv-dialog-title">{title}</span>
    {children}
    <Pencil size={26} strokeWidth={1.1} className="shrink-0 text-ink-muted" />
  </div>;
}

/**
 * The rows of one dialog tab. All drawing dialogs of TradingView share this
 * grid (2026-12-22): 50px per row, and the controls of every row start 20px
 * right of the widest label that has a control. A row wrapper needs `contents`.
 */
export function SettingsRows({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("dialog-rows", className)} />;
}

/** `gap` keeps the row apart from the group above it. */
export function Row({ label, gap, children }: { label: string; gap?: boolean; children: ReactNode }) {
  return <div className={cn("dialog-field-row", gap && "mt-4")}>
    <span className="dialog-field-label">{label}</span>
    <div className="dialog-field-controls">{children}</div>
  </div>;
}

/** TradingView option row: the checkbox leads and its label follows; a click on either switches it. */
export function CheckRow({ label, checked, onChange, disabled, children }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; children?: ReactNode }) {
  return <div className="dialog-field-row">
    <label className={cn("dialog-field-label", disabled && "opacity-50")}>
      <CheckBox checked={checked} onChange={onChange} disabled={disabled} label={label} />
      <span>{label}</span>
    </label>
    {children && <div className="dialog-field-controls">{children}</div>}
  </div>;
}

/** "Background" of level bands: they keep their levels' colours, only the opacity is set. */
export function BandBackgroundRow({ checked, onChange, opacity, onOpacity }: { checked: boolean; onChange: (v: boolean) => void; opacity: number; onOpacity: (opacity: number) => void }) {
  return <CheckRow label="Background" checked={checked} onChange={onChange}>
    <OpacitySlider className="w-[150px] flex-none" label="Background opacity" color="#2962ff" opacity={opacity} onChange={onOpacity} />
  </CheckRow>;
}

/** Heading of a group; `gap` keeps the group apart from the rows above it. */
export function SectionTitle({ gap, children }: { gap?: boolean; children: ReactNode }) {
  return <div className={cn("dialog-group-title", gap && "mt-4")}>{children}</div>;
}

/** TradingView's 100x34 number box: a typed value counts from Enter or blur on, a chevron steps by 1. */
export function NumberField({ label = "", ...props }: Omit<ComponentProps<typeof ExactNumberField>, "label"> & { label?: string }) {
  return <ExactNumberField label={label} {...props} />;
}

/** Dialog colour button (TradingView `color-select`): blue frame while open. */
export function Swatch({ color, opacity, onClick, expanded, disabled, line, label }: { color: string | undefined; opacity?: number; onClick: () => void; expanded?: boolean; disabled?: boolean; line?: { width: number; style?: LineStyle }; label?: string }) {
  return <ColorSwatchButton color={color} opacity={opacity} onClick={onClick} expanded={expanded} disabled={disabled} line={line} label={label} />;
}

export function ColorPopover({ value, opacity, onPick, onOpacity, onClose, line }: { value: string | undefined; opacity?: number; onPick: (c: string) => void; onOpacity?: (o: number) => void; onClose: () => void; line?: ColorLineOptions }) {
  return <ColorPickerPopover
    value={value}
    opacity={opacity}
    onChange={(color) => onPick(color)}
    onOpacityChange={onOpacity}
    onClose={onClose}
    line={line}
  />;
}

/**
 * One TradingView colour button with its picker. With `width` it is the
 * line form (Border, Line, Middle line, level rows): the button shows the
 * colour and a line sample, the picker adds Thickness and, with `onStyle`,
 * Line style.
 */
export function ColorLineField({ color, opacity, onPick, onOpacity, open, onToggle, onClose, width, style, onWidth, onStyle, disabled, label }: {
  color: string | undefined;
  opacity?: number;
  onPick: (color: string) => void;
  onOpacity?: (opacity: number) => void;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  width?: number;
  style?: LineStyle;
  onWidth?: (width: number) => void;
  onStyle?: (style: LineStyle) => void;
  disabled?: boolean;
  label?: string;
}) {
  const line = width !== undefined && onWidth ? { width, style, onWidth, onStyle } : undefined;
  return <div className="relative flex">
    <Swatch color={color} opacity={opacity} onClick={onToggle} expanded={open} disabled={disabled} label={label} line={line && { width: line.width, style: line.style }} />
    {open && !disabled && <ColorPopover value={color} opacity={opacity} onPick={onPick} onOpacity={onOpacity} onClose={onClose} line={line} />}
  </div>;
}

/** TradingView dialog select (custom listbox, see `TvSelect`). */
export function Select<T extends string | number>({ value, options, onChange, className, "aria-label": ariaLabel }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string; "aria-label"?: string }) {
  return <TvSelect value={value} options={options} onChange={onChange} className={className ?? "w-[100px]"} aria-label={ariaLabel} />;
}

/** TradingView's 76px width list without a colour: each option is a line sample. */
export function LineWidthSelect({ value, lineStyle, onChange, "aria-label": ariaLabel }: { value: number; lineStyle?: LineStyle; onChange: (width: number) => void; "aria-label": string }) {
  return <TvSelect
    iconTrigger
    aria-label={ariaLabel}
    className="tv-line-width-select"
    listClassName="tv-line-sample-list"
    value={value}
    options={LINE_THICKNESSES.map((width) => ({
      value: width,
      label: `${width}px`,
      icon: <LinePreview color="currentColor" width={width} style={lineStyle} length={50} />,
    }))}
    onChange={onChange}
  />;
}

/**
 * Dropdown with independently checkable options (TradingView's "Extend" and
 * "Stats" selectors). The button lists the checked labels in sentence case,
 * or `emptyLabel` when nothing is checked.
 */
export function MultiSelect<T extends string>({ label, options, values, emptyLabel, summaryCase = "sentence", open, onToggle, onChange }: { label: string; options: readonly { value: T; label: string }[]; values: readonly T[]; emptyLabel: string; summaryCase?: "sentence" | "as-is"; open: boolean; onToggle: () => void; onChange: (values: T[]) => void }) {
  const checked = new Set(values);
  const names = options.filter((option) => checked.has(option.value)).map((option) => option.label);
  // Long/Short "Stats" keeps every label as written ("TP price offset, TP percent offset").
  const summary = names.length === 0
    ? emptyLabel
    : names.map((name, index) => (index === 0 || summaryCase === "as-is" ? name : name.charAt(0).toLowerCase() + name.slice(1))).join(", ");
  return <div className="relative min-w-0">
    <button type="button" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="tv-field w-[180px] justify-between gap-2 pl-2 pr-1.5 text-left">
      <span className="truncate">{summary}</span>
      <ChevronDown size={17} className="shrink-0 text-ink-faint" />
    </button>
    {open && <div role="listbox" aria-multiselectable="true" className="tv-menu mobile-popover absolute left-0 top-full z-30 mt-1 min-w-[200px]" onClick={(event) => event.stopPropagation()}>
      {options.map((option) => {
        const selected = checked.has(option.value);
        return <button key={option.value} type="button" role="option" aria-selected={selected} onClick={() => onChange(options.filter((item) => (item.value === option.value ? !selected : checked.has(item.value))).map((item) => item.value))} className="tv-menu-item w-full gap-3">
          <span className="tv-check" data-checked={selected || undefined} />
          <span className="flex-1 text-left">{option.label}</span>
        </button>;
      })}
    </div>}
  </div>;
}

/** Icon selector for one end of a line: plain or arrow. */
export function LineEndSelect({ side, value, open, onToggle, onChange }: { side: "left" | "right"; value: "normal" | "arrow"; open: boolean; onToggle: () => void; onChange: (v: "normal" | "arrow") => void }) {
  const glyph = (kind: "normal" | "arrow") => <svg width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="currentColor" strokeWidth="1.2" style={side === "right" ? { transform: "scaleX(-1)" } : undefined}>
    <path d="M5 6h16" />
    {kind === "arrow" ? <path d="M6.5 2.5L2.5 6l4 3.5" /> : <circle cx="3.5" cy="6" r="2" />}
  </svg>;
  return <div className="relative flex">
    <button type="button" aria-label={`${side === "left" ? "Left" : "Right"} end`} aria-haspopup="listbox" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="tv-field w-[34px] justify-center">{glyph(value)}</button>
    {open && <div role="listbox" className="tv-menu mobile-popover absolute left-0 top-full z-30 mt-1 min-w-[120px]" onClick={(event) => event.stopPropagation()}>
      {(["normal", "arrow"] as const).map((kind) => <button key={kind} type="button" role="option" aria-selected={value === kind} onClick={() => { onChange(kind); onToggle(); }} className="tv-menu-item w-full gap-3">
        {glyph(kind)}<span className="flex-1 text-left capitalize">{kind}</span>{value === kind && <Check size={12} className="text-brand" />}
      </button>)}
    </div>}
  </div>;
}

/** Bold / Italic toggle pair used wherever TradingView offers font styling (`.tv-toggle`, measured 2026-12-09). */
export function FontStyleToggles({ bold, italic, onChange }: { bold: boolean; italic: boolean; onChange: (patch: { bold?: boolean; italic?: boolean }) => void }) {
  const toggle = (label: "Bold" | "Italic", active: boolean, glyph: ReactNode, next: { bold?: boolean; italic?: boolean }) =>
    <button type="button" aria-label={label} aria-pressed={active} onClick={() => onChange(next)} className="tv-toggle">{glyph}</button>;
  return <>
    {toggle("Bold", bold, <Bold size={18} strokeWidth={2.4} />, { bold: !bold })}
    {toggle("Italic", italic, <Italic size={18} strokeWidth={2} />, { italic: !italic })}
  </>;
}
