/**
 * Style-tab sections for the line profile (lines, channels, pitchforks,
 * regression). Every block is keyed on a manifest settings feature, never on
 * a tool id, so a tool gets a control by declaring the feature.
 */
import {
  DEFAULT_CHANNEL_LEVELS,
  LINE_STATS,
  PITCHFORK_STYLES,
  resolveRegressionTrendConfig,
  type ChannelLevelConfig,
  type Drawing,
  type LineStat,
  type LineStatsPosition,
} from "@/types";
import { resolveDrawingProperty } from "@/types/drawingToolManifest";
import { cn } from "@/utils/cn";
import { NumberField, Row, SectionTitle } from "../../PositionSettingsDialog";
import { pitchforkLevels } from "../tools/plugins/PitchforkTools";
import { resolveEnabledLineStats } from "../tools/plugins/lineStats";
import type { DrawingSettingsSchema } from "./drawingSettingsSchema";
import {
  CheckBox,
  CheckRow,
  ColorPopover,
  FontStyleToggles,
  LineEndSelect,
  LineWidget,
  MultiSelect,
  Select,
  Swatch,
} from "./DrawingSettingsFields";

type Extension = NonNullable<Drawing["extend"]>;
type ExtensionSide = "left" | "right";

/** TradingView labels: lines/curves say "... line", box shapes do not. */
const EXTEND_SIDES: Record<"line" | "box", readonly { value: ExtensionSide; label: string }[]> = {
  line: [
    { value: "left", label: "Extend left line" },
    { value: "right", label: "Extend right line" },
  ],
  box: [
    { value: "left", label: "Extend left" },
    { value: "right", label: "Extend right" },
  ],
};
const STATS_POSITIONS: { value: LineStatsPosition; label: string }[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
  { value: "auto", label: "Auto" },
];
const PRICE_FONT_SIZES = [10, 11, 12, 14, 16, 20, 24, 28, 32, 40];

const extensionSides = (extend: Extension): ExtensionSide[] =>
  extend === "both" ? ["left", "right"] : extend === "none" ? [] : [extend];
const sidesExtension = (sides: readonly ExtensionSide[]): Extension =>
  sides.length === 2 ? "both" : sides[0] ?? "none";

interface SectionProps {
  drawing: Drawing;
  patch: (patch: Partial<Drawing>) => void;
  /** Id of the open popover; one at a time across the whole dialog. */
  pop: string | null;
  setPop: (id: string | null) => void;
}

/** TradingView's "Extend" row: a "Don't extend" multi-select of the two sides. */
export function ExtendRow({
  drawing,
  patch,
  pop,
  setPop,
  sides = "line",
}: SectionProps & { sides?: "line" | "box" }) {
  return (
    <Row label="Extend">
      <MultiSelect
        label="Extend"
        options={EXTEND_SIDES[sides]}
        values={extensionSides(resolveDrawingProperty(drawing, "extend") ?? "none")}
        emptyLabel="Don't extend"
        open={pop === "extend"}
        onToggle={() => setPop(pop === "extend" ? null : "extend")}
        onChange={(next) => patch({ extend: sidesExtension(next) })}
      />
    </Row>
  );
}

/** Colour swatch with its popover, sharing the dialog's single-popover state. */
function ColorField({
  id,
  color,
  opacity,
  onPick,
  onOpacity,
  pop,
  setPop,
}: {
  id: string;
  color: string;
  opacity?: number;
  onPick: (color: string) => void;
  onOpacity?: (opacity: number) => void;
} & Pick<SectionProps, "pop" | "setPop">) {
  return (
    <div className="relative">
      <Swatch color={color} opacity={opacity} onClick={() => setPop(pop === id ? null : id)} />
      {pop === id && (
        <ColorPopover
          value={color}
          opacity={opacity}
          onPick={(next) => next && onPick(next)}
          onOpacity={onOpacity}
          onClose={() => setPop(null)}
        />
      )}
    </div>
  );
}

/** Level editor shared by the parallel channel and the pitchforks. */
function LevelRows({
  levels,
  alwaysOn,
  drawing,
  patch,
  pop,
  setPop,
}: SectionProps & {
  levels: readonly ChannelLevelConfig[];
  /** Levels the geometry requires (the channel's two sides). */
  alwaysOn?: (level: ChannelLevelConfig) => boolean;
}) {
  const patchLevel = (index: number, change: Partial<ChannelLevelConfig>) =>
    patch({
      channelLevels: levels.map((level, itemIndex) =>
        itemIndex === index ? { ...level, ...change } : { ...level },
      ),
    });
  return (
    <div className="space-y-2">
      {levels.map((level, index) => {
        const locked = alwaysOn?.(level) === true;
        const enabled = locked || level.enabled;
        const color = level.color ?? drawing.color;
        return (
          <div key={index} className="flex items-center gap-2">
            <span className="flex w-4 justify-center">
              {!locked && (
                <CheckBox checked={enabled} onChange={(next) => patchLevel(index, { enabled: next })} />
              )}
            </span>
            <NumberField
              value={level.value}
              onCommit={(value) => patchLevel(index, { value })}
              className={cn("h-[34px] w-[100px]", !enabled && "pointer-events-none opacity-45")}
            />
            <ColorField
              id={`level-color-${index}`}
              color={color}
              onPick={(next) => patchLevel(index, { color: next })}
              pop={pop}
              setPop={setPop}
            />
            <LineWidget
              color={color}
              width={level.lineWidth ?? drawing.lineWidth ?? 2}
              style={level.lineStyle ?? drawing.lineStyle ?? "solid"}
              open={pop === `level-line-${index}`}
              onToggle={() => setPop(pop === `level-line-${index}` ? null : `level-line-${index}`)}
              onWidth={(lineWidth) => patchLevel(index, { lineWidth })}
              onStyle={(lineStyle) => patchLevel(index, { lineStyle })}
              onClose={() => setPop(null)}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Colour + width(/style) of the drawing's own stroke. The manifest's
 * `strokeControls` decide whether a style list is offered, whether the colour
 * carries the stroke opacity, and whether widths are tool presets (rendered by
 * the caller as a separate Thickness row, TradingView's Highlighter).
 */
function LineControl({
  drawing,
  patch,
  pop,
  setPop,
  settings,
}: SectionProps & { settings?: DrawingSettingsSchema }) {
  const opacity = settings?.strokeOpacity
    ? resolveDrawingProperty(drawing, "opacity") ?? 1
    : undefined;
  return (
    <>
      <ColorField
        id="line-color"
        color={drawing.color}
        opacity={opacity}
        onPick={(color) => patch({ color })}
        onOpacity={settings?.strokeOpacity ? (next) => patch({ opacity: next }) : undefined}
        pop={pop}
        setPop={setPop}
      />
      {!settings?.presetLineWidths && (
        <LineWidget
          color={drawing.color}
          width={drawing.lineWidth ?? 2}
          style={drawing.lineStyle ?? "solid"}
          open={pop === "line-style"}
          onToggle={() => setPop(pop === "line-style" ? null : "line-style")}
          onWidth={(lineWidth) => patch({ lineWidth })}
          onStyle={settings?.lineStyleEditable === false ? undefined : (lineStyle) => patch({ lineStyle })}
          onClose={() => setPop(null)}
        />
      )}
    </>
  );
}

export function LineStyleSections({
  settings,
  ...section
}: SectionProps & { settings: DrawingSettingsSchema }) {
  const { drawing, patch, pop, setPop } = section;
  const has = settings.hasFeature;
  const toggle = (id: string) => setPop(pop === id ? null : id);
  const hasLineEnds = has("line-ends");
  const hasExtend = has("extend") || has("trendline-parity") || has("channel-levels");
  const regression = resolveRegressionTrendConfig(drawing);
  const stats = resolveEnabledLineStats(drawing);
  const channelLevels = drawing.channelLevels?.length
    ? drawing.channelLevels
    : DEFAULT_CHANNEL_LEVELS;

  return (
    <div className="space-y-1">
      {has("pitchfork") && (
        <>
          <CheckRow
            label="Extend lines"
            checked={!!drawing.pitchforkExtendLines}
            onChange={(pitchforkExtendLines) => patch({ pitchforkExtendLines })}
          />
          <Row label="Median">
            <LineControl {...section} />
          </Row>
          <LevelRows {...section} levels={pitchforkLevels(drawing)} />
          <Row label="Use one color">
            {/* TradingView: an action, not a mode; recolours the median and every level. */}
            <ColorField
              id="one-color"
              color={drawing.color}
              onPick={(color) => patch({
                color,
                channelLevels: pitchforkLevels(drawing).map((level) => ({ ...level, color })),
              })}
              pop={pop}
              setPop={setPop}
            />
          </Row>
          <CheckRow
            label="Background"
            checked={drawing.channelBackground !== false}
            onChange={(channelBackground) => patch({ channelBackground })}
          >
            <input
              type="range"
              aria-label="Background opacity"
              min={0}
              max={100}
              value={Math.round((drawing.opacity ?? 0.2) * 100)}
              onChange={(event) => patch({ opacity: Number(event.target.value) / 100 })}
              className="w-[150px] accent-brand"
            />
          </CheckRow>
          <Row label="Style">
            <Select
              value={resolveDrawingProperty(drawing, "pitchforkStyle") ?? "original"}
              options={PITCHFORK_STYLES.map((style) => ({ value: style.id, label: style.label }))}
              onChange={(pitchforkStyle) => patch({ pitchforkStyle })}
            />
          </Row>
        </>
      )}

      {has("channel-levels") && (
        <LevelRows
          {...section}
          levels={channelLevels}
          alwaysOn={(level) => level.value === 0 || level.value === 1}
        />
      )}

      {has("regression-style") && (
        <>
          <CheckRow
            label="Base"
            checked={regression.regressionShowBaseLine}
            onChange={(regressionShowBaseLine) => patch({ regressionShowBaseLine })}
          >
            <LineControl {...section} />
          </CheckRow>
          <CheckRow
            label="Up"
            checked={regression.regressionShowUpperLine}
            onChange={(regressionShowUpperLine) => patch({ regressionShowUpperLine })}
          >
            <ColorField
              id="regression-up"
              color={regression.regressionUpColor}
              onPick={(regressionUpColor) => patch({ regressionUpColor })}
              pop={pop}
              setPop={setPop}
            />
          </CheckRow>
          <CheckRow
            label="Down"
            checked={regression.regressionShowLowerLine}
            onChange={(regressionShowLowerLine) => patch({ regressionShowLowerLine })}
          >
            <ColorField
              id="regression-down"
              color={regression.regressionDownColor}
              onPick={(regressionDownColor) => patch({ regressionDownColor })}
              pop={pop}
              setPop={setPop}
            />
          </CheckRow>
          <CheckRow
            label="Extend lines"
            checked={regression.regressionExtendLines}
            onChange={(regressionExtendLines) => patch({ regressionExtendLines })}
          />
          <CheckRow
            label="Pearson's R"
            checked={regression.regressionShowPearsonR}
            onChange={(regressionShowPearsonR) => patch({ regressionShowPearsonR })}
          />
        </>
      )}

      {has("line") && (
        <Row label="Line">
          <LineControl {...section} settings={settings} />
          {hasLineEnds && (
            <>
              <LineEndSelect
                side="left"
                value={resolveDrawingProperty(drawing, "lineStart") ?? "normal"}
                open={pop === "line-start"}
                onToggle={() => toggle("line-start")}
                onChange={(lineStart) => patch({ lineStart })}
              />
              <LineEndSelect
                side="right"
                value={resolveDrawingProperty(drawing, "lineEnd") ?? "normal"}
                open={pop === "line-end"}
                onToggle={() => toggle("line-end")}
                onChange={(lineEnd) => patch({ lineEnd })}
              />
            </>
          )}
        </Row>
      )}

      {has("line") && settings.presetLineWidths && (
        <Row label="Thickness">
          <Select
            value={drawing.lineWidth ?? settings.lineWidths[0]}
            options={settings.lineWidths.map((width) => ({ value: width, label: `${width}px` }))}
            onChange={(lineWidth) => patch({ lineWidth })}
          />
        </Row>
      )}

      {hasExtend && <ExtendRow {...section} />}

      {has("trendline-parity") && (
        <>
          <CheckRow
            label="Middle point"
            checked={resolveDrawingProperty(drawing, "showMidpoint") === true}
            onChange={(showMidpoint) => patch({ showMidpoint })}
          />
          <CheckRow
            label="Price labels"
            checked={!!resolveDrawingProperty(drawing, "showPriceLabels")}
            onChange={(showPriceLabels) => patch({ showPriceLabels })}
          />
          <SectionTitle>Info</SectionTitle>
          <Row label="Stats">
            <MultiSelect<LineStat>
              label="Stats"
              options={LINE_STATS.map((stat) => ({ value: stat.id, label: stat.label }))}
              values={stats}
              emptyLabel="Hidden"
              open={pop === "stats"}
              onToggle={() => toggle("stats")}
              onChange={(lineStats) => patch({ lineStats, showStats: undefined })}
            />
          </Row>
          <Row label="Stats position">
            <Select
              value={resolveDrawingProperty(drawing, "lineStatsPosition") ?? "right"}
              options={STATS_POSITIONS}
              onChange={(lineStatsPosition) => patch({ lineStatsPosition })}
            />
          </Row>
          <CheckRow
            label="Always show stats"
            checked={
              resolveDrawingProperty(drawing, "alwaysShowLineStats") ?? drawing.showStats === true
            }
            onChange={(alwaysShowLineStats) => patch({ alwaysShowLineStats })}
          />
        </>
      )}

      {has("price-text") && (
        <CheckRow
          label="Prices"
          checked={!!drawing.showPriceLabels}
          onChange={(showPriceLabels) => patch({ showPriceLabels })}
        >
          <ColorField
            id="prices-color"
            color={drawing.textColor ?? drawing.color}
            onPick={(textColor) => patch({ textColor })}
            pop={pop}
            setPop={setPop}
          />
          <Select
            className="w-[97px]"
            value={drawing.fontSize ?? 12}
            options={PRICE_FONT_SIZES.map((size) => ({ value: size, label: String(size) }))}
            onChange={(fontSize) => patch({ fontSize })}
          />
          <FontStyleToggles bold={!!drawing.bold} italic={!!drawing.italic} onChange={patch} />
        </CheckRow>
      )}

      {has("price-label") && (
        <CheckRow
          label="Price label"
          checked={drawing.showPriceLabels !== false}
          onChange={(showPriceLabels) => patch({ showPriceLabels })}
        />
      )}
      {has("time-label") && (
        <CheckRow
          label="Time label"
          checked={drawing.showTimeLabel !== false}
          onChange={(showTimeLabel) => patch({ showTimeLabel })}
        />
      )}

      {has("fill") && (
        <CheckRow
          label="Background"
          checked={resolveDrawingProperty(drawing, "channelBackground") !== false}
          onChange={(channelBackground) => patch({ channelBackground })}
        >
          <ColorField
            id="background"
            color={drawing.fillColor ?? drawing.color}
            opacity={drawing.opacity ?? 0.2}
            onPick={(fillColor) => patch({ fillColor })}
            onOpacity={(opacity) => patch({ opacity })}
            pop={pop}
            setPop={setPop}
          />
        </CheckRow>
      )}
    </div>
  );
}
