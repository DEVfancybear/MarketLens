"use client";
/**
 * Style tab of the Forecasting / Measurers tools (Price range, Date range,
 * Date and price range, Position forecast, Sector). Rows and their order come
 * from the manifest `measureSettings` (dumped from tradingview.com dialogs,
 * 2026-12-03); values resolve "drawing value, else tool default" like the
 * renderers.
 */
import type { ReactNode } from "react";
import type { Drawing, RangeStat, RangeVerticalExtend } from "@/types";
import { RANGE_STAT_LABELS } from "@/types/measureTools";
import {
  resolveDrawingProperty,
  type MeasureSettingsLayout,
  type MeasureSettingsRow,
} from "@/types/drawingToolManifest";
import { Row, SectionTitle } from "../../PositionSettingsDialog";
import { DRAWING_FONT_SIZES } from "./drawingSettingsSchema";
import { ColorLineField, ColorPopover, CheckRow, MultiSelect, Select, Swatch } from "./DrawingSettingsFields";
import { ExtendRow } from "./LineStyleSections";

type VerticalSide = "top" | "bottom";
const VERTICAL_SIDES: readonly { value: VerticalSide; label: string }[] = [
  { value: "top", label: "Extend top" },
  { value: "bottom", label: "Extend bottom" },
];
const verticalSides = (extend: RangeVerticalExtend): VerticalSide[] =>
  extend === "both" ? ["top", "bottom"] : extend === "none" ? [] : [extend];
const sidesVertical = (sides: readonly VerticalSide[]): RangeVerticalExtend =>
  sides.length === 2 ? "both" : sides[0] ?? "none";

type ColorKey = {
  [K in keyof Drawing]-?: NonNullable<Drawing[K]> extends string ? K : never;
}[keyof Drawing];

/** Position forecast colour rows, in TradingView's dialog order. */
const FORECAST_COLOR_ROWS: readonly { label: string; key: ColorKey }[] = [
  { label: "Source text", key: "forecastSourceTextColor" },
  { label: "Source background", key: "forecastSourceBackColor" },
  { label: "Source border", key: "forecastSourceBorderColor" },
  { label: "Target text", key: "forecastTargetTextColor" },
  { label: "Target background", key: "forecastTargetBackColor" },
  { label: "Target border", key: "forecastTargetBorderColor" },
  { label: "Success text", key: "forecastSuccessTextColor" },
  { label: "Success background", key: "forecastSuccessBackColor" },
  { label: "Failure text", key: "forecastFailureTextColor" },
  { label: "Failure background", key: "forecastFailureBackColor" },
];

export interface MeasureStyleFieldsProps {
  drawing: Drawing;
  layout: MeasureSettingsLayout;
  patch: (patch: Partial<Drawing>) => void;
  pop: string | null;
  setPop: (value: string | null) => void;
}

export function MeasureStyleFields({ drawing, layout, patch, pop, setPop }: MeasureStyleFieldsProps) {
  const value = <K extends keyof Drawing & string>(key: K) => resolveDrawingProperty(drawing, key);
  const toggle = (id: string) => setPop(pop === id ? null : id);
  const opacity = value("opacity") ?? 0.15;

  const colorButton = (
    id: string,
    color: string,
    onPick: (color: string) => void,
    withOpacity = false,
  ) => (
    <div className="relative">
      <Swatch expanded={pop === id} color={color} opacity={withOpacity ? opacity : undefined} onClick={() => toggle(id)} />
      {pop === id && (
        <ColorPopover
          value={color}
          opacity={withOpacity ? opacity : undefined}
          onOpacity={withOpacity ? (next) => patch({ opacity: next }) : undefined}
          onPick={(next) => next && onPick(next)}
          onClose={() => setPop(null)}
        />
      )}
    </div>
  );
  /** Colour + width in one TradingView button (no line style on these rows). */
  const colorWidthButton = (id: string, color: string, onPick: (color: string) => void, width: number, onWidth: (width: number) => void) => (
    <ColorLineField
      color={color}
      onPick={onPick}
      open={pop === id}
      onToggle={() => toggle(id)}
      onClose={() => setPop(null)}
      width={width}
      style="solid"
      onWidth={onWidth}
    />
  );

  const stroke = value("color") ?? drawing.color;
  const fill = value("fillColor") ?? stroke;

  const rows: Record<MeasureSettingsRow, () => ReactNode> = {
    line: () => (
      <Row label="Line">
        {colorWidthButton("measure-line-color", stroke, (color) => patch({ color }), value("lineWidth") ?? drawing.lineWidth, (lineWidth) => patch({ lineWidth }))}
      </Row>
    ),
    border: () => {
      const color = value("rangeBorderColor") ?? stroke;
      return (
        <CheckRow label="Border" checked={!!value("rangeBorder")} onChange={(rangeBorder) => patch({ rangeBorder })}>
          {colorWidthButton("measure-border-color", color, (rangeBorderColor) => patch({ rangeBorderColor }), value("rangeBorderWidth") ?? 1, (rangeBorderWidth) => patch({ rangeBorderWidth }))}
        </CheckRow>
      );
    },
    background: () => (
      <CheckRow
        label="Background"
        checked={value("rangeBackground") !== false}
        onChange={(rangeBackground) => patch({ rangeBackground })}
      >
        {colorButton("measure-fill", fill, (fillColor) => patch({ fillColor }), true)}
      </CheckRow>
    ),
    "extend-horizontal": () => <ExtendRow drawing={drawing} patch={patch} pop={pop} setPop={setPop} sides="box" />,
    "extend-vertical": () => (
      <Row label="Extend">
        <MultiSelect<VerticalSide>
          label="Extend"
          options={VERTICAL_SIDES}
          values={verticalSides(value("rangeExtendVertical") ?? "none")}
          emptyLabel="Don't extend"
          open={pop === "extend"}
          onToggle={() => toggle("extend")}
          onChange={(next) => patch({ rangeExtendVertical: sidesVertical(next) })}
        />
      </Row>
    ),
    stats: () => {
      const options = (layout.stats ?? []).map((stat) => ({ value: stat, label: RANGE_STAT_LABELS[stat] }));
      return (
        <>
          <SectionTitle>Info</SectionTitle>
          <Row label="Stats">
            <MultiSelect<RangeStat>
              label="Stats"
              options={options}
              values={value("rangeStats") ?? []}
              emptyLabel="None"
              summaryCase="as-is"
              open={pop === "measure-stats"}
              onToggle={() => toggle("measure-stats")}
              onChange={(rangeStats) => patch({ rangeStats })}
            />
          </Row>
        </>
      );
    },
    label: () => (
      <Row label="Label">
        {colorButton("measure-label-color", value("rangeLabelColor") ?? "#ffffff", (rangeLabelColor) => patch({ rangeLabelColor }))}
        <Select
          className="w-[97px]"
          value={value("rangeLabelFontSize") ?? 12}
          options={DRAWING_FONT_SIZES.map((size) => ({ value: size, label: String(size) }))}
          onChange={(rangeLabelFontSize) => patch({ rangeLabelFontSize })}
        />
      </Row>
    ),
    "label-background": () => (
      <CheckRow
        label="Label background"
        checked={value("rangeLabelBackground") !== false}
        onChange={(rangeLabelBackground) => patch({ rangeLabelBackground })}
      >
        {colorButton(
          "measure-label-back",
          value("rangeLabelBackgroundColor") ?? "#222222",
          (rangeLabelBackgroundColor) => patch({ rangeLabelBackgroundColor }),
        )}
      </CheckRow>
    ),
    "forecast-colors": () => (
      <>
        {FORECAST_COLOR_ROWS.map(({ label, key }) => (
          <Row key={key} label={label}>
            {colorButton(`measure-${key}`, (value(key) as string | undefined) ?? stroke, (color) =>
              patch({ [key]: color } as Partial<Drawing>),
            )}
          </Row>
        ))}
      </>
    ),
    "sector-background": () => (
      <Row label="Background">
        {colorButton("measure-fill", fill, (fillColor) => patch({ fillColor }), true)}
        {colorButton("measure-fill-2", value("fillColor2") ?? fill, (fillColor2) => patch({ fillColor2 }), true)}
      </Row>
    ),
    "sector-border": () => (
      <Row label="Border">
        {colorWidthButton("measure-line-color", stroke, (color) => patch({ color }), value("lineWidth") ?? drawing.lineWidth, (lineWidth) => patch({ lineWidth }))}
      </Row>
    ),
  };

  return (
    <div className="space-y-1" data-measure-style>
      {layout.rows.map((row) => (
        <div key={row} data-measure-row={row}>
          {rows[row]()}
        </div>
      ))}
    </div>
  );
}
