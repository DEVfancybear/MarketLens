import type { ReactNode } from "react";
import { Check, ChevronDown } from "@/components/ui/icons";
import {
  ColorPickerPopover,
  ColorSwatchButton,
} from "../../../ui/ColorPicker";
import type { LineStyle } from "../../../../types/drawing";
import { cn } from "../../../../utils/cn";

const LINE_STYLES: { value: LineStyle; dash: string }[] = [
  { value: "solid", dash: "" }, { value: "dashed", dash: "6 4" },
  { value: "dotted", dash: "2 4" },
];

export function CheckBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <button role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)} className={cn("flex h-4 w-4 items-center justify-center rounded-[3px] border transition-colors", checked ? "border-brand bg-brand text-(--accent-contrast)" : "border-terminal-border-strong bg-transparent hover:border-ink")}>
    {checked && <Check size={11} strokeWidth={3} />}
  </button>;
}

export function Swatch({ color, opacity, onClick }: { color: string | undefined; opacity?: number; onClick: () => void }) {
  return <ColorSwatchButton color={color} opacity={opacity} onClick={onClick} />;
}

export function ColorPopover({ value, opacity, onPick, onOpacity, allowNone, onClose }: { value: string | undefined; opacity?: number; onPick: (c: string | null) => void; onOpacity?: (o: number) => void; allowNone?: boolean; onClose: () => void }) {
  return <ColorPickerPopover
    value={value}
    opacity={opacity}
    onChange={(color) => onPick(color)}
    onOpacityChange={onOpacity}
    allowNone={allowNone}
    onClear={() => onPick(null)}
    onClose={onClose}
  />;
}

export function LineWidget({ color, width, style, open, onToggle, onWidth, onStyle, onClose }: { color: string; width: number; style: LineStyle; open: boolean; onToggle: () => void; onWidth: (w: number) => void; onStyle?: (s: LineStyle) => void; onClose: () => void }) {
  const dash = LINE_STYLES.find((item) => item.value === style)?.dash || undefined;
  return <div className="relative"><button aria-label="Line style" onClick={(event) => { event.stopPropagation(); onToggle(); }} className="flex h-[34px] items-center gap-1.5 rounded-md border border-terminal-border-strong bg-terminal-raised px-2 hover:border-brand hover:bg-terminal-hover"><svg width="32" height="12" className="text-ink" style={{ color }}><line x1="1" y1="6" x2="31" y2="6" stroke="currentColor" strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" /></svg><ChevronDown size={12} className="text-ink-faint" /></button>
    {open && <div className="mobile-popover absolute right-0 top-full z-30 mt-1 w-[160px] rounded-md border border-terminal-border-strong bg-terminal-panel-2 p-2 shadow-floating" onClick={(event) => event.stopPropagation()}><div className="mb-2 flex items-center gap-2"><span className="text-2xs text-ink-faint">Width</span><input aria-label="Line width" type="range" min={1} max={10} value={width} onChange={(event) => onWidth(Number(event.target.value))} className="flex-1 accent-brand" /><span className="w-7 text-right text-2xs text-ink-muted">{width}px</span></div>{onStyle && LINE_STYLES.map((item) => <button aria-label={`${item.value} line`} key={item.value} onClick={() => { onStyle(item.value); onClose(); }} className="flex w-full items-center justify-between gap-2 rounded-sm px-1.5 py-1 hover:bg-terminal-hover"><svg width="80" height="10" className="text-ink"><line x1="1" y1="5" x2="79" y2="5" stroke="currentColor" strokeWidth="2" strokeDasharray={item.dash || undefined} /></svg>{style === item.value && <Check size={12} className="text-brand" />}</button>)}</div>}
  </div>;
}

export function Select<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <select value={value} onChange={(event) => { const match = options.find((option) => String(option.value) === event.target.value); if (match) onChange(match.value); }} className="h-[34px] rounded-[5px] border border-terminal-border-strong bg-terminal-raised px-2.5 text-[13px] text-ink-muted outline-hidden transition-colors focus:border-brand focus:ring-1 focus:ring-brand">{options.map((option) => <option key={String(option.value)} value={String(option.value)}>{option.label}</option>)}</select>;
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
    <button type="button" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="flex h-[34px] w-full max-w-[200px] items-center justify-between gap-2 rounded-[5px] border border-terminal-border-strong bg-terminal-raised px-2.5 text-left text-[13px] text-ink hover:border-brand">
      <span className="truncate">{summary}</span>
      <ChevronDown size={14} className="shrink-0 text-ink-faint" />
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
    <button type="button" aria-label={`${side === "left" ? "Left" : "Right"} end`} aria-haspopup="listbox" aria-expanded={open} onClick={(event) => { event.stopPropagation(); onToggle(); }} className="flex h-[34px] w-[38px] items-center justify-center rounded-md border border-terminal-border-strong bg-terminal-raised text-ink hover:border-brand hover:bg-terminal-hover">{glyph(value)}</button>
    {open && <div role="listbox" className="tv-menu mobile-popover absolute left-0 top-full z-30 mt-1 min-w-[120px]" onClick={(event) => event.stopPropagation()}>
      {(["normal", "arrow"] as const).map((kind) => <button key={kind} type="button" role="option" aria-selected={value === kind} onClick={() => { onChange(kind); onToggle(); }} className="tv-menu-item w-full gap-3">
        {glyph(kind)}<span className="flex-1 text-left capitalize">{kind}</span>{value === kind && <Check size={12} className="text-brand" />}
      </button>)}
    </div>}
  </div>;
}

/** Bold / Italic toggle pair used wherever TradingView offers font styling. */
export function FontStyleToggles({ bold, italic, onChange }: { bold: boolean; italic: boolean; onChange: (patch: { bold?: boolean; italic?: boolean }) => void }) {
  const toggle = (label: "Bold" | "Italic", active: boolean, glyph: ReactNode, next: { bold?: boolean; italic?: boolean }) =>
    <button type="button" aria-label={label} aria-pressed={active} onClick={() => onChange(next)} className={cn("flex h-8 w-8 items-center justify-center rounded-sm border border-terminal-border-strong text-ink transition-colors", active ? "bg-terminal-hover" : "hover:border-brand hover:bg-terminal-hover")}>{glyph}</button>;
  return <>
    {toggle("Bold", bold, <span className="text-[13px] font-bold">B</span>, { bold: !bold })}
    {toggle("Italic", italic, <span className="font-serif text-[13px] italic">I</span>, { italic: !italic })}
  </>;
}
