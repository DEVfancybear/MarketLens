import type { LineStyle } from "./drawing";
import type { RegressionTrendSource } from "./regressionTrend";

/**
 * Drawings that are an indicator tied to anchors: Anchored VWAP and the two
 * volume profiles. Like TradingView, each has a table of inputs and styles
 * (its study metadata, 2026-12-22); the drawing stores in `study` only what
 * the user changed. The renderer, the codec, the templates and the settings
 * dialog all read the tables below, so a new option is one entry here.
 */
export type StudyKind = "anchored-vwap" | "fixed-profile" | "anchored-profile";

export interface StudyLine {
  visible: boolean;
  color: string;
  width: number;
  style: LineStyle;
}

export interface StudyFill {
  visible: boolean;
  /** Carries its own alpha. */
  color: string;
}

/** Default colour that follows the theme: near-white on dark, near-black on light. */
export const STUDY_THEME_INK = "theme";

export type VwapBandMode = "stdev" | "percentage";
export type VwapSource = Exclude<RegressionTrendSource, "hlcc4">;

/** The VWAP line itself is the drawing's own stroke (`color`, `lineWidth`). */
export interface VwapStudy {
  bandMode: VwapBandMode;
  band1: boolean;
  multiplier1: number;
  band2: boolean;
  multiplier2: number;
  band3: boolean;
  multiplier3: number;
  source: VwapSource;
  lower1: StudyLine;
  upper1: StudyLine;
  background1: StudyFill;
  lower2: StudyLine;
  upper2: StudyLine;
  lower3: StudyLine;
  upper3: StudyLine;
  priceLabel: boolean;
}

export type ProfileRowsLayout = "rows" | "ticks";
export type ProfileVolumeMode = "up-down" | "total" | "delta";
export type ProfilePlacement = "left" | "right";

export interface ProfileStudy {
  rowsLayout: ProfileRowsLayout;
  /** Number of rows, or ticks in a row. */
  rowSize: number;
  volume: ProfileVolumeMode;
  /** Share of the volume in the value area, percent. */
  valueArea: number;
  /** Fixed range: keeps building to the last bar. */
  extendRight: boolean;
  histogram: boolean;
  values: StudyFill;
  /** Longest row, percent of the box. */
  width: number;
  placement: ProfilePlacement;
  up: string;
  down: string;
  valueAreaUp: string;
  valueAreaDown: string;
  valueAreaHigh: StudyLine;
  valueAreaLow: StudyLine;
  poc: StudyLine;
  developingPoc: StudyLine;
  developingValueArea: StudyLine;
  box: string;
}

interface StudyValuesByKind {
  "anchored-vwap": VwapStudy;
  "fixed-profile": ProfileStudy;
  "anchored-profile": ProfileStudy;
}
export type StudyValues<K extends StudyKind = StudyKind> = StudyValuesByKind[K];
/** What a drawing stores: the changed values only. */
export type StudyOverrides = Partial<VwapStudy> & Partial<ProfileStudy>;

/**
 * One row of the Inputs or Style tab. The control follows from the value:
 * check box, number, list (with `options`), colour, or line.
 */
export interface StudyRow<T = Record<string, unknown>> {
  tab: "inputs" | "style";
  label: string;
  /** Omitted: the drawing's own stroke. */
  id?: keyof T & string;
  options?: readonly { value: string; label: string }[];
  /** Check box in front of the row, stored on its own. */
  check?: keyof T & string;
  /** Small heading above the row. */
  heading?: string;
  /** Belongs to the check box above it. */
  indent?: boolean;
}

interface StudyDefinition<T> {
  defaults: T;
  limits: Partial<Record<keyof T, { min: number; max: number; integer?: boolean }>>;
  rows: readonly StudyRow<T>[];
}

const line = (color: string, width = 1, visible = true): StudyLine => ({ visible, color, width, style: "solid" });

const VWAP: StudyDefinition<VwapStudy> = {
  defaults: {
    bandMode: "stdev",
    band1: true,
    multiplier1: 1,
    band2: false,
    multiplier2: 2,
    band3: false,
    multiplier3: 3,
    source: "hlc3",
    lower1: line("#4caf50"),
    upper1: line("#4caf50"),
    background1: { visible: true, color: "rgba(76, 175, 80, 0.05)" },
    lower2: line("#808000"),
    upper2: line("#808000"),
    lower3: line("#00897b"),
    upper3: line("#00897b"),
    priceLabel: true,
  },
  limits: {
    multiplier1: { min: 0, max: 1_000 },
    multiplier2: { min: 0, max: 1_000 },
    multiplier3: { min: 0, max: 1_000 },
  },
  rows: [
    {
      tab: "inputs", id: "bandMode", label: "Bands Calculation Mode", heading: "Bands Settings",
      options: [{ value: "stdev", label: "Standard Deviation" }, { value: "percentage", label: "Percentage" }],
    },
    { tab: "inputs", id: "multiplier1", check: "band1", label: "Bands Multiplier #1" },
    { tab: "inputs", id: "multiplier2", check: "band2", label: "Bands Multiplier #2" },
    { tab: "inputs", id: "multiplier3", check: "band3", label: "Bands Multiplier #3" },
    {
      tab: "inputs", id: "source", label: "Source",
      options: [
        { value: "open", label: "Open" },
        { value: "high", label: "High" },
        { value: "low", label: "Low" },
        { value: "close", label: "Close" },
        { value: "hl2", label: "(H + L)/2" },
        { value: "hlc3", label: "(H + L + C)/3" },
        { value: "ohlc4", label: "(O + H + L + C)/4" },
      ],
    },
    { tab: "style", label: "VWAP" },
    { tab: "style", id: "lower1", label: "Lower band #1" },
    { tab: "style", id: "upper1", label: "Upper band #1" },
    { tab: "style", id: "background1", label: "Background #1" },
    { tab: "style", id: "lower2", label: "Lower band #2" },
    { tab: "style", id: "upper2", label: "Upper band #2" },
    { tab: "style", id: "lower3", label: "Lower band #3" },
    { tab: "style", id: "upper3", label: "Upper band #3" },
    { tab: "style", id: "priceLabel", label: "Price label" },
  ],
};

const PROFILE_DEFAULTS: ProfileStudy = {
  rowsLayout: "rows",
  rowSize: 24,
  volume: "up-down",
  valueArea: 70,
  extendRight: false,
  histogram: true,
  values: { visible: false, color: STUDY_THEME_INK },
  width: 30,
  placement: "left",
  up: "rgba(38, 198, 218, 0.5)",
  down: "rgba(236, 64, 122, 0.5)",
  valueAreaUp: "rgba(38, 198, 218, 0.75)",
  valueAreaDown: "rgba(236, 64, 122, 0.75)",
  valueAreaHigh: line(STUDY_THEME_INK, 2, false),
  valueAreaLow: line(STUDY_THEME_INK, 2, false),
  poc: line(STUDY_THEME_INK, 2),
  developingPoc: line(STUDY_THEME_INK, 1, false),
  developingValueArea: line("#00bcd4", 1, false),
  box: "rgba(38, 198, 218, 0.05)",
};
const PROFILE_LIMITS: StudyDefinition<ProfileStudy>["limits"] = {
  rowSize: { min: 1, max: 1_000_000, integer: true },
  valueArea: { min: 0, max: 100, integer: true },
  width: { min: 0, max: 100, integer: true },
};
const profileRows = (extendRight: boolean): readonly StudyRow<ProfileStudy>[] => [
  {
    tab: "inputs", id: "rowsLayout", label: "Rows Layout",
    options: [{ value: "rows", label: "Number Of Rows" }, { value: "ticks", label: "Ticks Per Row" }],
  },
  { tab: "inputs", id: "rowSize", label: "Row Size" },
  {
    tab: "inputs", id: "volume", label: "Volume",
    options: [
      { value: "up-down", label: "Up/Down" },
      { value: "total", label: "Total" },
      { value: "delta", label: "Delta" },
    ],
  },
  { tab: "inputs", id: "valueArea", label: "Value Area Volume" },
  ...(extendRight ? [{ tab: "inputs", id: "extendRight", label: "Extend Right" } as const] : []),
  { tab: "style", id: "histogram", label: "Volume profile" },
  { tab: "style", id: "values", label: "Values", indent: true },
  { tab: "style", id: "width", label: "Width (% of the box)", indent: true },
  {
    tab: "style", id: "placement", label: "Placement", indent: true,
    options: [{ value: "left", label: "Left" }, { value: "right", label: "Right" }],
  },
  { tab: "style", id: "up", label: "Up Volume", indent: true },
  { tab: "style", id: "down", label: "Down Volume", indent: true },
  { tab: "style", id: "valueAreaUp", label: "Value Area Up", indent: true },
  { tab: "style", id: "valueAreaDown", label: "Value Area Down", indent: true },
  { tab: "style", id: "valueAreaHigh", label: "VAH" },
  { tab: "style", id: "valueAreaLow", label: "VAL" },
  { tab: "style", id: "poc", label: "POC" },
  { tab: "style", id: "developingPoc", label: "Developing Poc" },
  { tab: "style", id: "developingValueArea", label: "Developing VA" },
  { tab: "style", id: "box", label: "Histogram Box" },
];

const STUDIES: { readonly [K in StudyKind]: StudyDefinition<StudyValuesByKind[K]> } = {
  "anchored-vwap": VWAP,
  "fixed-profile": { defaults: PROFILE_DEFAULTS, limits: PROFILE_LIMITS, rows: profileRows(true) },
  "anchored-profile": {
    defaults: { ...PROFILE_DEFAULTS, placement: "right" },
    limits: PROFILE_LIMITS,
    rows: profileRows(false),
  },
};

export function studyRows(kind: StudyKind): readonly StudyRow[] {
  return STUDIES[kind].rows as unknown as readonly StudyRow[];
}

type UnknownRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const COLOR = /^(?:theme|#[0-9a-f]{3}(?:[0-9a-f]{3}(?:[0-9a-f]{2})?)?|rgba?\([\d\s.,%/]+\))$/i;
const LINE_STYLES: readonly LineStyle[] = ["solid", "dashed", "dotted"];

/** `value` when it can stand in for `fallback`, else undefined. */
function validStudyValue(
  value: unknown,
  fallback: unknown,
  limit?: { min: number; max: number; integer?: boolean },
  options?: StudyRow["options"],
): unknown {
  if (typeof fallback === "boolean") return typeof value === "boolean" ? value : undefined;
  if (typeof fallback === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    const bounded = Math.max(limit?.min ?? -Infinity, Math.min(limit?.max ?? Infinity, value));
    return limit?.integer ? Math.floor(bounded) : bounded;
  }
  if (typeof fallback === "string") {
    if (typeof value !== "string") return undefined;
    return options ? options.find((option) => option.value === value)?.value : COLOR.test(value) ? value : undefined;
  }
  if (!isRecord(value) || !isRecord(fallback)) return undefined;
  const color = validStudyValue(value.color, fallback.color) ?? fallback.color;
  const visible = typeof value.visible === "boolean" ? value.visible : fallback.visible;
  if (!("width" in fallback)) return { visible, color };
  return {
    visible,
    color,
    width: validStudyValue(value.width, fallback.width, { min: 1, max: 10 }) ?? fallback.width,
    style: LINE_STYLES.find((style) => style === value.style) ?? fallback.style,
  };
}

/** The known, valid values of `stored`; undefined when it holds none. */
function studyOverrides(kind: StudyKind, stored: unknown): StudyOverrides | undefined {
  if (!isRecord(stored)) return undefined;
  const { defaults, limits, rows } = STUDIES[kind] as unknown as StudyDefinition<UnknownRecord>;
  const overrides: UnknownRecord = {};
  for (const [id, fallback] of Object.entries(defaults)) {
    if (stored[id] === undefined) continue;
    const value = validStudyValue(stored[id], fallback, limits[id], rows.find((row) => row.id === id)?.options);
    if (value !== undefined) overrides[id] = value;
  }
  return Object.keys(overrides).length > 0 ? overrides as StudyOverrides : undefined;
}

/** The drawing's values over TradingView's defaults. */
export function resolveStudy<K extends StudyKind>(kind: K, stored: StudyOverrides | undefined): StudyValues<K> {
  return { ...STUDIES[kind].defaults, ...studyOverrides(kind, stored) } as StudyValues<K>;
}

/** Flat profile fields of drawings, defaults and templates saved before 2026-12-22. */
const LEGACY_PROFILE_FIELDS = [
  "volumeProfileRows", "volumeProfileValueAreaPercent", "volumeProfileWidthPercent", "volumeProfilePlacement",
  "volumeProfileVolumeMode", "volumeProfileShowHistogram", "volumeProfileShowPointOfControl",
  "volumeProfileShowValueAreaHigh", "volumeProfileShowValueAreaLow",
] as const;
const LEGACY_UP_COLOR = "#26c6da";
const LEGACY_LINE_COLOR = "#dbdbdb";

function legacyProfileValues(kind: StudyKind, value: UnknownRecord): UnknownRecord {
  const defaults = STUDIES[kind].defaults as ProfileStudy;
  // The Fixed range default until 2026-12-22: one account's saved settings,
  // mistaken for TradingView's own. Nobody chose it here, so it goes.
  const oldDefault = kind === "fixed-profile" &&
    value.volumeProfileRows === 1000 && value.volumeProfileValueAreaPercent === 100;
  const color = typeof value.color === "string" && value.color.toLowerCase() !== LEGACY_LINE_COLOR
    ? value.color
    : STUDY_THEME_INK;
  const width = typeof value.lineWidth === "number" ? value.lineWidth : 2;
  const lineOf = (visible: unknown, fallback: StudyLine, style: LineStyle = "solid") =>
    typeof visible === "boolean" && (visible !== fallback.visible || (visible && (color !== fallback.color || width !== fallback.width)))
      ? { visible, color, width, style }
      : undefined;
  const legacy: UnknownRecord = {
    rowSize: oldDefault ? undefined : value.volumeProfileRows,
    valueArea: oldDefault ? undefined : value.volumeProfileValueAreaPercent,
    width: value.volumeProfileWidthPercent,
    placement: value.volumeProfilePlacement,
    volume: value.volumeProfileVolumeMode,
    histogram: value.volumeProfileShowHistogram,
    poc: lineOf(value.volumeProfileShowPointOfControl ?? true, defaults.poc),
    valueAreaHigh: lineOf(value.volumeProfileShowValueAreaHigh, defaults.valueAreaHigh, "dashed"),
    valueAreaLow: lineOf(value.volumeProfileShowValueAreaLow, defaults.valueAreaLow, "dashed"),
  };
  const opacity = typeof value.opacity === "number" ? Math.max(0, Math.min(1, value.opacity)) : 1;
  const fill = typeof value.fillColor === "string" ? /^#([0-9a-f]{6})$/i.exec(value.fillColor)?.[1] : undefined;
  if (fill && (`#${fill}`.toLowerCase() !== LEGACY_UP_COLOR || opacity !== 1)) {
    const alpha = (share: number) => Math.round(share * opacity * 255).toString(16).padStart(2, "0");
    legacy.up = `#${fill}${alpha(0.5)}`;
    legacy.valueAreaUp = `#${fill}${alpha(0.75)}`;
    legacy.box = `#${fill}0d`;
  }
  for (const [id, item] of Object.entries(legacy)) {
    if (item === undefined || item === defaults[id as keyof ProfileStudy]) delete legacy[id];
  }
  return legacy;
}

/**
 * `study` of an untrusted payload (stored drawing, saved defaults, template).
 * Older profiles kept their options in flat fields: those move into it.
 */
export function decodeStudy(kind: StudyKind, value: unknown): StudyOverrides | undefined {
  if (!isRecord(value)) return undefined;
  const legacy = kind !== "anchored-vwap" && hasLegacyStudyFields(value) ? legacyProfileValues(kind, value) : {};
  return studyOverrides(kind, { ...legacy, ...(isRecord(value.study) ? value.study : {}) });
}

export function hasLegacyStudyFields(value: object): boolean {
  return LEGACY_PROFILE_FIELDS.some((field) => (value as UnknownRecord)[field] !== undefined);
}

/** Drops the flat fields once `decodeStudy` has read them. */
export function dropLegacyStudyFields(value: object): void {
  for (const field of [...LEGACY_PROFILE_FIELDS, "fillColor", "opacity"]) delete (value as UnknownRecord)[field];
}
