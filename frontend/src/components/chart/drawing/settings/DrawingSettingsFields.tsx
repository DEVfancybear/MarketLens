import type { ReactNode } from "react";
import { Bold, Check, ChevronDown, Italic } from "@/components/ui/icons";
import { TvSelect } from "@/components/ui/TvSelect";
import {
  ColorPickerPopover,
  ColorSwatchButton,
  LineOptionsView,
  LinePreview,
  type ColorLineOptions,
} from "../../../ui/ColorPicker";
import type { LineStyle } from "../../../../types/drawing";
import { cn } from "../../../../utils/cn";

export function CheckBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <button role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)} className={cn("flex h-4 w-4 items-center justify-center rounded-[3px] border transition-colors", checked ? "border-brand bg-brand text-(--accent-contrast)" : "border-terminal-border-strong bg-transparent hover:border-ink")}>
    {checked && <Check size={11} strokeWidth={3} />}
  </button>;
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
  return <div className="relative">
    <Swatch color={color} opacity={opacity} onClick={onToggle} expanded={open} disabled={disabled} label={label} line={line && { width: line.width, style: line.style }} />
    {open && !disabled && <ColorPopover value={color} opacity={opacity} onPick={onPick} onOpacity={onOpacity} onClose={onClose} line={line} />}
  </div>;
}

/** Line-only control (Fibonacci "Levels line"): line sample + Thickness / Line style. */
export function LineWidget({ color, width, style, open, onToggle, onWidth, onStyle }: { color: string; width: number; style: LineStyle; open: boolean; onToggle: () => void; onWidth: (w: number) => void; onStyle?: (s: LineStyle) => void; onClose: () => void }) {
  return <div className="relative">
    <button type="button" aria-label="Line style" aria-haspopup="dialog" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="tv-color-button">
      <span className="tv-color-button-frame"><span className="tv-color-button-line ml-[3px]"><LinePreview color={color} width={width} style={style} /></span></span>
    </button>
    {open && <div role="dialog" aria-label="Line options" className="tv-menu tv-color-picker mobile-popover absolute left-0 top-full z-30" onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
      <LineOptionsView line={{ width, style, onWidth, onStyle }} />
    </div>}
  </div>;
}

/** TradingView dialog select (custom listbox, see `TvSelect`). */
export function Select<T extends string | number>({ value, options, onChange, className, "aria-label": ariaLabel }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; className?: string; "aria-label"?: string }) {
  return <TvSelect value={value} options={options} onChange={onChange} className={className} aria-label={ariaLabel} />;
}

/** TradingView option row: the checkbox leads and its label follows. */
export function CheckRow({ label, checked, onChange, children }: { label: string; checked: boolean; onChange: (v: boolean) => void; children?: ReactNode }) {
  return <div className="dialog-field-row flex min-h-[34px] items-center gap-3 py-[7px]">
    <CheckBox checked={checked} onChange={onChange} />
    <span className="text-[14px] text-ink">{label}</span>
    {children && <div className="flex items-center gap-2">{children}</div>}
  </div>;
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
  return <div className="relative min-w-0 flex-1">
    <button type="button" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="tv-field w-full max-w-[200px] justify-between gap-2 pl-2 pr-1.5 text-left">
      <span className="truncate">{summary}</span>
      <ChevronDown size={17} className="shrink-0 text-ink-faint" />
    </button>
    {open && <div role="listbox" aria-multiselectable="true" className="tv-menu mobile-popover absolute left-0 top-full z-30 mt-1 min-w-[200px]" onClick={(event) => event.stopPropagation()}>
      {options.map((option) => {
        const selected = checked.has(option.value);
        return <button key={option.value} type="button" role="option" aria-selected={selected} onClick={() => onChange(options.filter((item) => (item.value === option.value ? !selected : checked.has(item.value))).map((item) => item.value))} className="tv-menu-item w-full gap-3">
          <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border", selected ? "border-brand bg-brand text-(--accent-contrast)" : "border-terminal-border-strong")}>{selected && <Check size={11} strokeWidth={3} />}</span>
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
  return <div className="relative">
    <button type="button" aria-label={`${side === "left" ? "Left" : "Right"} end`} aria-haspopup="listbox" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="tv-field w-[38px] justify-center">{glyph(value)}</button>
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
