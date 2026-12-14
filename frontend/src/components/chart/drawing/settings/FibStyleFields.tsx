"use client";
/**
 * Style tab of every Fibonacci tool. The rows and their order come from the
 * tool's manifest `fibSettings` (measured on tradingview.com, 2026-12-03,
 * re-checked 2026-12-14); values resolve "drawing value, else tool default"
 * like the renderers do.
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
import {
  effectiveFibLevels,
  fibAllLinesColor,
  fibAllLinesColorPatch,
  type FibLevelsKey,
} from "../tools/plugins/fibGeometry";
import { LINE_STYLE_OPTIONS, LINE_THICKNESSES, LinePreview } from "@/components/ui/ColorPicker";
import { TvSelect } from "@/components/ui/TvSelect";
import { DRAWING_FONT_SIZES } from "./drawingSettingsSchema";
import { CheckBox, CheckRow, ColorLineField, ColorPopover, Select, Swatch } from "./DrawingSettingsFields";

/** "Use one color" swatch while the lines differ (TradingView's split swatch). */
const MIXED_SWATCH = "linear-gradient(135deg, #f23645 0 50%, #089981 50% 100%)";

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

  const colorButton = (id: string, color: string | undefined, onPick: (color: string) => void, faded = false) => (
    <div className={cn("relative", faded && "opacity-45")}>
      <Swatch expanded={pop === id} color={color ?? MIXED_SWATCH} onClick={() => toggle(id)} />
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
    faded = false,
  ) => (
    <div className={cn(faded && "opacity-45")}>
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
    </div>
  );

  const levelGrid = (key: FibLevelsKey) => {
    // Rows carry the colour they are painted in, so a drawing saved with the
    // old one-colour flag shows (and keeps) that colour once a row is edited.
    const levels = effectiveFibLevels(drawing, key);
    const patchLevel = (index: number, next: Partial<FibLevelConfig>) => {
      const rows = effectiveFibLevels(drawing, key);
      rows[index] = { ...rows[index], ...next };
      patch({ [key]: rows, ...(drawing.fibUseOneColor ? { fibUseOneColor: false } : {}) } as Partial<Drawing>);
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
                (lineWidth) => patchLevel(index, { lineWidth }),
                undefined,
                !level.enabled)
              : colorButton(`${key}-${index}-color`, level.color, (color) => patchLevel(index, { color }), !level.enabled)}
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
    median: () => (
      <Row label="Median">
        {colorLineButton(
          "fib-median-color",
          drawing.color,
          (color) => patch({ color }),
          drawing.lineWidth,
          value("lineStyle") ?? "solid",
          (lineWidth) => patch({ lineWidth }),
          (lineStyle) => patch({ lineStyle }),
        )}
      </Row>
    ),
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
    // TradingView: a 74px width list and a 33px style list (line-width-select,
    // line-style-select), each option a line sample.
    "levels-line": () => {
      const width = value("fibLevelLineWidth") ?? 2;
      const style = value("fibLevelLineStyle") ?? "solid";
      return (
        <Row label="Levels line">
          <TvSelect
            iconTrigger
            aria-label="Levels line width"
            className="tv-line-width-select"
            listClassName="tv-line-sample-list"
            value={width}
            options={LINE_THICKNESSES.map((size) => ({
              value: size,
              label: `${size}px`,
              icon: <LinePreview color="currentColor" width={size} style={style} />,
            }))}
            onChange={(fibLevelLineWidth) => patch({ fibLevelLineWidth })}
          />
          <TvSelect
            iconTrigger
            aria-label="Levels line style"
            className="tv-line-style-select"
            listClassName="tv-line-sample-list"
            value={style}
            options={LINE_STYLE_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
              icon: <LinePreview color="currentColor" width={1} style={option.value} />,
            }))}
            onChange={(fibLevelLineStyle) => patch({ fibLevelLineStyle })}
          />
        </Row>
      );
    },
    extend: () => (
      <Row label="Extend">
        <Select value={extend} options={EXTEND_OPTIONS} onChange={(next) => patch({ extend: next })} />
      </Row>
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
    // TradingView has no checkbox here: picking a colour writes it into every
    // level and guide line ("Undo change ... all lines color"); the swatch is
    // split while the lines differ.
    "use-one-color": () => (
      <Row label="Use one color">
        {colorButton("fib-one-color", fibAllLinesColor(drawing), (color) => patch(fibAllLinesColorPatch(drawing, color)))}
      </Row>
    ),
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
    "text-align": () => (
      <CheckRow label="Text" checked={value("fibShowText") !== false} onChange={(fibShowText) => patch({ fibShowText })}>
        {alignSelects("fibTextHAlign", "fibTextVAlign", "center", "middle")}
      </CheckRow>
    ),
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
