"use client";
/**
 * Inputs and Style tabs of the drawings that are an indicator (Anchored VWAP,
 * volume profiles). Labels, order and options come from `studyRows`; the
 * control follows from the value (TradingView dialogs, 2026-12-22).
 */
import type { ReactNode } from "react";
import { colorOpacity, colorWithOpacity, normalizeHexColor } from "@/components/ui/colorPickerModel";
import type { Drawing } from "@/types";
import {
  decodeStudy,
  resolveStudy,
  studyRows,
  type StudyKind,
  type StudyLine,
  type StudyOverrides,
  type StudyRow,
} from "@/types/studyTools";
import { cn } from "../../../../utils/cn";
import { NumberField, SectionTitle } from "../../PositionSettingsDialog";
import { themeColor } from "../tools/plugins/shared";
import { CheckBox, ColorLineField, Select } from "./DrawingSettingsFields";

export interface StudyFieldsProps {
  drawing: Drawing;
  kind: StudyKind;
  tab: "inputs" | "style";
  patch: (patch: Partial<Drawing>) => void;
  pop: string | null;
  setPop: (value: string | null) => void;
}

const isPaint = (value: unknown): value is { visible: boolean; color: string } & Partial<StudyLine> =>
  typeof value === "object" && value !== null;

export function StudyFields({ drawing, kind, tab, patch, pop, setPop }: StudyFieldsProps) {
  const values = resolveStudy(kind, drawing.study) as unknown as Record<string, unknown>;
  const set = (id: string, value: unknown) =>
    // Decoding keeps a typed number inside the option's limits.
    patch({ study: decodeStudy(kind, { study: { ...drawing.study, [id]: value } as StudyOverrides }) });

  /** One colour button; a study colour carries its own opacity. */
  const colorField = (row: StudyRow, color: string, disabled: boolean, onColor: (color: string) => void, line?: Pick<StudyLine, "width" | "style">, onLine?: (line: Partial<StudyLine>) => void) => {
    const shown = themeColor(color);
    const key = row.id ?? "stroke";
    return (
      <ColorLineField
        label={`${row.label} color`}
        disabled={disabled}
        color={normalizeHexColor(shown)}
        opacity={colorOpacity(shown)}
        onPick={(next) => onColor(colorWithOpacity(next, colorOpacity(shown)))}
        onOpacity={(opacity) => onColor(colorWithOpacity(normalizeHexColor(shown), opacity))}
        open={pop === key}
        onToggle={() => setPop(pop === key ? null : key)}
        onClose={() => setPop(null)}
        width={line?.width}
        style={line?.style}
        onWidth={onLine && ((width) => onLine({ width }))}
        onStyle={onLine && ((style) => onLine({ style }))}
      />
    );
  };

  const control = (row: StudyRow): ReactNode => {
    if (!row.id) {
      return colorField(
        row,
        drawing.color,
        false,
        (color) => patch({ color }),
        { width: drawing.lineWidth, style: drawing.lineStyle ?? "solid" },
        ({ width, style }) => patch({ ...(width && { lineWidth: width }), ...(style && { lineStyle: style }) }),
      );
    }
    const id = row.id;
    const value = values[id];
    if (row.options) {
      return (
        <Select
          className="w-[150px]"
          aria-label={row.label}
          value={String(value)}
          options={[...row.options]}
          onChange={(next) => set(id, next)}
        />
      );
    }
    if (typeof value === "number") {
      return <NumberField className="h-[34px] w-[100px]" value={value} onCommit={(next) => set(id, next)} />;
    }
    if (typeof value === "string") return colorField(row, value, false, (color) => set(id, color));
    if (!isPaint(value)) return null;
    const onColor = (color: string) => set(id, { ...value, color });
    const { width, style } = value;
    return width !== undefined && style
      ? colorField(row, value.color, !value.visible, onColor, { width, style }, (line) => set(id, { ...value, ...line }))
      : colorField(row, value.color, !value.visible, onColor);
  };

  /** The check box in front of a row, and what it stores. */
  const check = (row: StudyRow): { checked: boolean; onChange: (checked: boolean) => void } | null => {
    if (row.check) {
      const id = row.check;
      return { checked: values[id] === true, onChange: (checked) => set(id, checked) };
    }
    const id = row.id;
    const value = id ? values[id] : undefined;
    if (!id) return null;
    if (typeof value === "boolean") return { checked: value, onChange: (checked) => set(id, checked) };
    return isPaint(value) ? { checked: value.visible, onChange: (visible) => set(id, { ...value, visible }) } : null;
  };

  return (
    <div data-study-fields={tab}>
      {studyRows(kind).filter((row) => row.tab === tab).map((row) => {
        const box = check(row);
        return (
          <div key={row.label} data-study-row={row.id ?? "stroke"}>
            {row.heading && <SectionTitle>{row.heading}</SectionTitle>}
            <div className={cn("dialog-field-row flex min-h-[34px] items-center gap-3 py-[7px]", row.indent && "pl-7")}>
              <div className={cn("flex shrink-0 items-center gap-3", row.indent ? "w-[142px]" : "w-[170px]")}>
                {box && <CheckBox label={row.label} checked={box.checked} onChange={box.onChange} />}
                <span className="text-[14px] text-ink">{row.label}</span>
              </div>
              <div className="dialog-field-controls flex flex-1 items-center gap-2">{control(row)}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
