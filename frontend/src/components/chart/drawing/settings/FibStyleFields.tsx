"use client";
/**
 * Style tab of every Fibonacci tool. The rows and their order come from the
 * tool's manifest `fibSettings` (measured on tradingview.com, 2026-12-03);
 * values resolve "drawing value, else tool default" like the renderers do.
 */
import type { ReactNode } from "react";
import type {
  Drawing,
  FibAlignH,
  FibAlignV,
  FibLevelConfig,
  FibTextMode,
  LineStyle,
} from "@/types";
import {
  resolveDrawingProperty,
  type FibSettingsLayout,
  type FibSettingsRow,
} from "@/types/drawingToolManifest";
import { cn } from "@/utils/cn";
import { NumberField, Row, SectionTitle } from "../../PositionSettingsDialog";
import { resolvedFibLevels, type FibLevelsKey } from "../tools/plugins/fibGeometry";
import { DRAWING_FONT_SIZES } from "./drawingSettingsSchema";
import { CheckBox, CheckRow, ColorLineField, ColorPopover, LineWidget, Select, Swatch } from "./DrawingSettingsFields";

const EXTEND_OPTIONS: { value: NonNullable<Drawing["extend"]>; label: string }[] = [
  { value: "none", label: "Don't extend" },
  { value: "left", label: "Extend left" },
  { value: "right", label: "Extend right" },
  { value: "both", label: "Extend both" },
];
const LEVEL_FORMATS: { value: FibTextMode; label: string }[] = [
  { value: "values", label: "Values" },
  { value: "percent", label: "Percents" },
];
const H_ALIGN: { value: FibAlignH; label: string }[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];
const V_ALIGN: { value: FibAlignV; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "middle", label: "Middle" },
  { value: "bottom", label: "Bottom" },
];

export interface FibStyleFieldsProps {
  drawing: Drawing;
  layout: FibSettingsLayout;
  patch: (patch: Partial<Drawing>) => void;
  pop: string | null;
  setPop: (value: string | null) => void;
}

export function FibStyleFields({ drawing, layout, patch, pop, setPop }: FibStyleFieldsProps) {
  const value = <K extends keyof Drawing & string>(key: K) => resolveDrawingProperty(drawing, key);
  const toggle = (id: string) => setPop(pop === id ? null : id);

  const colorButton = (id: string, color: string, onPick: (color: string) => void) => (
    <div className="relative">
      <Swatch expanded={pop === id} color={color} onClick={() => toggle(id)} />
      {pop === id && (
        <ColorPopover value={color} onPick={(next) => next && onPick(next)} onClose={() => setPop(null)} />
      )}
    </div>
  );
  /** Colour + line in one TradingView button (picker adds Thickness / Line style). */
  const colorLineButton = (
    id: string,
    color: string,
    onPick: (color: string) => void,
    width: number,
    style: LineStyle,
    onWidth: (width: number) => void,
    onStyle?: (style: LineStyle) => void,
  ) => (
    <ColorLineField
      color={color}
      onPick={onPick}
      open={pop === id}
      onToggle={() => toggle(id)}
      onClose={() => setPop(null)}
      width={width}
      style={style}
      onWidth={onWidth}
      onStyle={onStyle}
    />
  );
  const lineButton = (
    id: string,
    color: string,
    width: number,
    style: LineStyle,
    onWidth: (width: number) => void,
    onStyle?: (style: LineStyle) => void,
  ) => (
    <LineWidget
      color={color}
      width={width}
      style={style}
      open={pop === id}
      onToggle={() => toggle(id)}
      onWidth={onWidth}
      onStyle={onStyle}
      onClose={() => setPop(null)}
    />
  );

  const levelGrid = (key: FibLevelsKey) => {
    const levels = resolvedFibLevels(drawing, key);
    const patchLevel = (index: number, next: Partial<FibLevelConfig>) => {
      const rows = resolvedFibLevels(drawing, key);
      rows[index] = { ...rows[index], ...next };
      patch({ [key]: rows } as Partial<Drawing>);
    };
    return (
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 py-2">
        {levels.map((level, index) => (
          <div key={`${key}-${index}`} className="flex items-center gap-2">
            <CheckBox checked={level.enabled} onChange={(enabled) => patchLevel(index, { enabled })} />
            <NumberField
              value={Number(level.value)}
              onCommit={(next) => patchLevel(index, { value: next })}
              className={cn("h-[34px] w-[72px]", !level.enabled && "opacity-45")}
            />
            {layout.levelStroke === "line"
              ? colorLineButton(`${key}-${index}-color`, level.color, (color) => patchLevel(index, { color }),
                level.lineWidth ?? 2,
                level.lineStyle ?? "solid",
                (lineWidth) => patchLevel(index, { lineWidth }))
              : colorButton(`${key}-${index}-color`, level.color, (color) => patchLevel(index, { color }))}
          </div>
        ))}
      </div>
    );
  };

  const alignSelects = (
    hKey: "fibLabelsHAlign" | "fibTextHAlign",
    vKey: "fibLabelsVAlign" | "fibTextVAlign",
    fallbackH: FibAlignH,
    fallbackV: FibAlignV,
  ) => (
    <>
      <Select value={value(hKey) ?? fallbackH} options={H_ALIGN} onChange={(next) => patch({ [hKey]: next })} />
      <Select value={value(vKey) ?? fallbackV} options={V_ALIGN} onChange={(next) => patch({ [vKey]: next })} />
    </>
  );

  const hasTimeLevels = layout.rows.includes("time-levels");
  const extend = value("extend") ?? "none";
  const extendLeft = extend === "left" || extend === "both";
  const extendRight = extend === "right" || extend === "both";
  const setExtend = (left: boolean, right: boolean) =>
    patch({ extend: left && right ? "both" : left ? "left" : right ? "right" : "none" });

  const rows: Record<FibSettingsRow, () => ReactNode> = {
    "trend-line": () => {
      const color = value("fibTrendLineColor") ?? "#808080";
      return (
        <CheckRow label="Trend line" checked={!!value("fibTrendLine")} onChange={(fibTrendLine) => patch({ fibTrendLine })}>
          {colorLineButton(
            "fib-trend-color",
            color,
            (fibTrendLineColor) => patch({ fibTrendLineColor }),
            value("fibTrendLineWidth") ?? 1,
            value("fibTrendLineStyle") ?? "dashed",
            (fibTrendLineWidth) => patch({ fibTrendLineWidth }),
            (fibTrendLineStyle) => patch({ fibTrendLineStyle }),
          )}
        </CheckRow>
      );
    },
    "spiral-line": () => (
      <Row label="Line">
        {colorLineButton(
          "fib-spiral-color",
          drawing.color,
          (color) => patch({ color }),
          drawing.lineWidth,
          value("lineStyle") ?? "solid",
          (lineWidth) => patch({ lineWidth }),
          (lineStyle) => patch({ lineStyle }),
        )}
      </Row>
    ),
    "levels-line": () => (
      <Row label="Levels line">
        {lineButton(
          "fib-levels-line",
          value("fibLevelLineColor") ?? "#808080",
          value("fibLevelLineWidth") ?? 2,
          value("fibLevelLineStyle") ?? "solid",
          (fibLevelLineWidth) => patch({ fibLevelLineWidth }),
          (fibLevelLineStyle) => patch({ fibLevelLineStyle }),
        )}
      </Row>
    ),
    extend: () => (
      <Row label="Extend">
        <Select value={extend} options={EXTEND_OPTIONS} onChange={(next) => patch({ extend: next })} />
      </Row>
    ),
    "extend-sides": () => (
      <>
        <CheckRow label="Extend left" checked={extendLeft} onChange={(left) => setExtend(left, extendRight)} />
        <CheckRow label="Extend right" checked={extendRight} onChange={(right) => setExtend(extendLeft, right)} />
      </>
    ),
    levels: () => (
      <>
        {hasTimeLevels && <SectionTitle>Price levels</SectionTitle>}
        {levelGrid("fibLevels")}
      </>
    ),
    "time-levels": () => (
      <>
        <SectionTitle>Time levels</SectionTitle>
        {levelGrid("fibTimeLevels")}
      </>
    ),
    "use-one-color": () => {
      const color = value("fibLevelLineColor") ?? "#808080";
      return (
        <CheckRow label="Use one color" checked={!!value("fibUseOneColor")} onChange={(fibUseOneColor) => patch({ fibUseOneColor })}>
          {colorButton("fib-one-color", color, (fibLevelLineColor) => patch({ fibUseOneColor: true, fibLevelLineColor }))}
        </CheckRow>
      );
    },
    background: () => (
      <CheckRow label="Background" checked={!!value("fibBackground")} onChange={(fibBackground) => patch({ fibBackground })}>
        <input
          type="range"
          aria-label="Background opacity"
          min={0}
          max={100}
          value={Math.round((value("opacity") ?? 0.2) * 100)}
          onChange={(event) => patch({ opacity: Number(event.target.value) / 100 })}
          className="w-[150px] accent-brand"
        />
      </CheckRow>
    ),
    grid: () => {
      const color = value("fibGridColor") ?? "rgba(21, 56, 153, 0.8)";
      return (
        <CheckRow label="Grid" checked={!!value("fibGrid")} onChange={(fibGrid) => patch({ fibGrid })}>
          {colorLineButton(
            "fib-grid-color",
            color,
            (fibGridColor) => patch({ fibGridColor }),
            value("fibGridWidth") ?? 1,
            value("fibGridStyle") ?? "solid",
            (fibGridWidth) => patch({ fibGridWidth }),
            (fibGridStyle) => patch({ fibGridStyle }),
          )}
        </CheckRow>
      );
    },
    reverse: () => (
      <CheckRow label="Reverse" checked={!!value("fibReverse")} onChange={(fibReverse) => patch({ fibReverse })} />
    ),
    prices: () => (
      <CheckRow label="Prices" checked={!!value("fibShowPrices")} onChange={(fibShowPrices) => patch({ fibShowPrices })} />
    ),
    "levels-format": () => (
      <CheckRow label="Levels" checked={value("fibShowLevels") !== false} onChange={(fibShowLevels) => patch({ fibShowLevels })}>
        <Select value={value("fibLevelsFormat") ?? "values"} options={LEVEL_FORMATS} onChange={(fibLevelsFormat) => patch({ fibLevelsFormat })} />
      </CheckRow>
    ),
    "show-levels": () => (
      <CheckRow label="Levels" checked={value("fibShowLevels") !== false} onChange={(fibShowLevels) => patch({ fibShowLevels })} />
    ),
    "coeffs-percent": () => (
      <CheckRow label="Coeffs as percents" checked={!!value("fibCoeffsAsPercents")} onChange={(fibCoeffsAsPercents) => patch({ fibCoeffsAsPercents })} />
    ),
    labels: () => <Row label="Labels">{alignSelects("fibLabelsHAlign", "fibLabelsVAlign", "left", "middle")}</Row>,
    "labels-toggle": () => (
      <CheckRow label="Labels" checked={value("fibShowLevels") !== false} onChange={(fibShowLevels) => patch({ fibShowLevels })}>
        {alignSelects("fibLabelsHAlign", "fibLabelsVAlign", "right", "bottom")}
      </CheckRow>
    ),
    "price-labels-sides": () => (
      <>
        <CheckRow label="Left labels" checked={!!value("fibLabelsLeft")} onChange={(fibLabelsLeft) => patch({ fibLabelsLeft })} />
        <CheckRow label="Right labels" checked={!!value("fibLabelsRight")} onChange={(fibLabelsRight) => patch({ fibLabelsRight })} />
      </>
    ),
    "time-labels-sides": () => (
      <>
        <CheckRow label="Top labels" checked={!!value("fibLabelsTop")} onChange={(fibLabelsTop) => patch({ fibLabelsTop })} />
        <CheckRow label="Bottom labels" checked={!!value("fibLabelsBottom")} onChange={(fibLabelsBottom) => patch({ fibLabelsBottom })} />
      </>
    ),
    "text-align": () => <Row label="Text">{alignSelects("fibTextHAlign", "fibTextVAlign", "center", "middle")}</Row>,
    "font-size": () => (
      <Row label="Font size">
        <Select
          className="w-[97px]"
          value={value("fontSize") ?? 12}
          options={DRAWING_FONT_SIZES.map((size) => ({ value: size, label: String(size) }))}
          onChange={(fontSize) => patch({ fontSize })}
        />
      </Row>
    ),
    "log-scale": () => (
      <CheckRow label="Fib levels based on log scale" checked={!!value("fibLogScale")} onChange={(fibLogScale) => patch({ fibLogScale })} />
    ),
    "full-circles": () => (
      <CheckRow label="Full circles" checked={!!value("fibFullCircles")} onChange={(fibFullCircles) => patch({ fibFullCircles })} />
    ),
    counterclockwise: () => (
      <CheckRow label="Counterclockwise" checked={!!value("fibReverse")} onChange={(fibReverse) => patch({ fibReverse })} />
    ),
  };

  return (
    <div className="space-y-1" data-fib-style>
      {layout.rows.map((row) => (
        <div key={row} data-fib-row={row}>
          {rows[row]()}
        </div>
      ))}
    </div>
  );
}
