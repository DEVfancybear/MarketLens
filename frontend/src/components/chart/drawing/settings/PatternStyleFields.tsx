"use client";
/**
 * Style tab of the Patterns group (chart patterns, Elliott waves, cycles).
 * Rows and their order come from the manifest `patternSettings` (TradingView
 * dialogs, 2026-12-22); values resolve "drawing value, else tool default" like
 * the renderers.
 */
import type { ReactNode } from "react";
import type { Drawing } from "@/types";
import {
  DEFAULT_ELLIOTT_DEGREE,
  ELLIOTT_DEGREES,
  type PatternSettingsLayout,
  type PatternSettingsRow,
} from "@/types/patternTools";
import { resolveDrawingProperty } from "@/types/drawingToolManifest";
import { Row } from "../../PositionSettingsDialog";
import { shapeBackground, shapeBackgroundPatch } from "../tools/plugins/shared";
import { DRAWING_FONT_SIZES } from "./drawingSettingsSchema";
import { CheckRow, ColorLineField, FontStyleToggles, LineWidthSelect, Select } from "./DrawingSettingsFields";

const FONT_SIZE_OPTIONS = DRAWING_FONT_SIZES.map((size) => ({ value: size, label: String(size) }));
const DEGREE_OPTIONS = ELLIOTT_DEGREES.map((label, value) => ({ value, label }));

export interface PatternStyleFieldsProps {
  drawing: Drawing;
  layout: PatternSettingsLayout;
  /** The line has a style next to its width (Time cycles). */
  lineStyle: boolean;
  patch: (patch: Partial<Drawing>) => void;
  pop: string | null;
  setPop: (value: string | null) => void;
}

export function PatternStyleFields({ drawing, layout, lineStyle, patch, pop, setPop }: PatternStyleFieldsProps) {
  const value = <K extends keyof Drawing & string>(key: K) => resolveDrawingProperty(drawing, key);
  /** One colour button; only one picker is open at a time. */
  const picker = (id: string) => ({
    open: pop === id,
    onToggle: () => setPop(pop === id ? null : id),
    onClose: () => setPop(null),
  });

  const width = value("lineWidth") ?? 2;
  const onWidth = (lineWidth: number) => patch({ lineWidth });
  const line = (styled: boolean) => (
    <ColorLineField
      {...picker("pattern-line")}
      color={drawing.color}
      onPick={(color) => patch({ color })}
      width={width}
      onWidth={onWidth}
      style={styled ? value("lineStyle") ?? "solid" : "solid"}
      onStyle={styled ? (style) => patch({ lineStyle: style }) : undefined}
    />
  );

  const rows: Record<PatternSettingsRow, () => ReactNode> = {
    label: () => (
      <Row label="Label">
        <ColorLineField
          {...picker("pattern-label")}
          color={value("textColor")}
          onPick={(textColor) => patch({ textColor })}
        />
        <Select
          className="w-[72px]"
          aria-label="Label font size"
          value={value("fontSize") ?? 12}
          options={FONT_SIZE_OPTIONS}
          onChange={(fontSize) => patch({ fontSize })}
        />
        <FontStyleToggles bold={!!value("bold")} italic={!!value("italic")} onChange={patch} />
      </Row>
    ),
    border: () => <Row label="Border">{line(false)}</Row>,
    line: () => <Row label={layout.lineLabel ?? "Line"}>{line(lineStyle)}</Row>,
    background: () => (
      <CheckRow
        label="Background"
        checked={shapeBackground(drawing) !== null}
        onChange={(enabled) => patch(shapeBackgroundPatch(drawing, enabled))}
      >
        <ColorLineField
          {...picker("pattern-fill")}
          color={value("fillColor")}
          opacity={value("opacity")}
          onPick={(fillColor) => patch({ fillColor })}
          onOpacity={(opacity) => patch({ opacity })}
        />
      </CheckRow>
    ),
    color: () => (
      <Row label="Color">
        <ColorLineField {...picker("pattern-line")} color={drawing.color} onPick={(color) => patch({ color })} />
      </Row>
    ),
    wave: () => (
      <CheckRow
        label="Wave"
        checked={value("elliottShowWave") !== false}
        onChange={(elliottShowWave) => patch({ elliottShowWave })}
      >
        <LineWidthSelect aria-label="Wave width" value={width} onChange={onWidth} />
      </CheckRow>
    ),
    degree: () => (
      <Row label="Degree">
        <Select
          className="w-[180px]"
          aria-label="Degree"
          value={value("elliottDegree") ?? DEFAULT_ELLIOTT_DEGREE}
          options={DEGREE_OPTIONS}
          onChange={(elliottDegree) => patch({ elliottDegree })}
        />
      </Row>
    ),
  };

  return (
    <div className="space-y-1" data-pattern-style>
      {layout.rows.map((row) => (
        <div key={row} data-pattern-row={row}>{rows[row]()}</div>
      ))}
    </div>
  );
}
