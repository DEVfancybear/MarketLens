import type { Drawing, DrawingTemplate, LineStat, Point } from "@/types";
import { resolveGannConfig } from "../../../../types/gann";
import { resolveRegressionTrendConfig } from "../../../../types/regressionTrend";
import { isElliottDegree } from "../../../../types/patternTools";
import { emojiKindOf, isEmojiKind, type EmojiPickerKind } from "../../../../types/emojiCatalog";
import { decodeStudy, dropLegacyStudyFields, hasLegacyStudyFields } from "../../../../types/studyTools";
import { sanitizeDrawingDataSamples } from "../data/drawingDataSamples";
import { normalizeDrawingIntervalVisibility } from "../visibility/drawingIntervalVisibility";
import { normalizeDrawingSyncMode } from "./drawingSyncScope";
import {
  DRAWING_TOOLS,
  getDrawingToolManifestEntry,
  type DrawingTool,
} from "../../../../types/drawingToolManifest";

export const CURRENT_DRAWING_SCHEMA_VERSION = 1;

export type DrawingDecodeIssueCode =
  | "not-object"
  | "unsupported-version"
  | "unknown-tool"
  | "invalid-id"
  | "invalid-points"
  | "invalid-style";

export interface DrawingDecodeIssue {
  code: DrawingDecodeIssueCode;
  message: string;
  tool?: string;
  schemaVersion?: number;
}

export interface DrawingDecodeResult {
  drawing: Drawing | null;
  issue?: DrawingDecodeIssue;
  /** Original value is retained in memory for quarantine persistence. */
  quarantined?: unknown;
  migrated: boolean;
}

export interface DrawingListDecodeResult {
  drawings: Drawing[];
  quarantined: Array<{ value: unknown; issue: DrawingDecodeIssue }>;
  migrated: number;
}

type UnknownRecord = Record<string, unknown>;
const MAX_OBJECT_NAME_LENGTH = 120;
const MAX_DATA_SAMPLES = 1000;
const MAX_CONTENT_TEXT = 200;
const MIN_IMAGE_CSS_PX = 8;
const MAX_IMAGE_CSS_PX = 4000;
const MIN_ICON_CSS_PX = 1;
const LINE_STAT_IDS = new Set<LineStat>([
  "priceRange",
  "percentChange",
  "pips",
  "barsRange",
  "dateTimeRange",
  "distance",
  "angle",
]);

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizedName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim().slice(0, MAX_OBJECT_NAME_LENGTH);
  return name || undefined;
}

function normalizedGroup(value: unknown): Drawing["group"] {
  if (!isRecord(value) || typeof value.id !== "string") return undefined;
  const id = value.id.trim().slice(0, MAX_OBJECT_NAME_LENGTH);
  if (!id) return undefined;
  return { id, name: normalizedName(value.name) ?? "Group" };
}

function normalizedSync(value: unknown): Drawing["sync"] {
  if (!isRecord(value) || typeof value.symbol !== "string") return undefined;
  const symbol = value.symbol.trim().slice(0, MAX_OBJECT_NAME_LENGTH);
  if (!symbol) return undefined;
  const mode = normalizeDrawingSyncMode(value.mode);
  if (mode === "global") return { mode, symbol };
  if (typeof value.layoutId !== "string" || !value.layoutId.trim()) return undefined;
  const layoutId = value.layoutId.trim().slice(0, MAX_OBJECT_NAME_LENGTH);
  if (mode === "layout-symbol") return { mode, symbol, layoutId };
  if (typeof value.chartId !== "string" || !value.chartId.trim()) return undefined;
  return {
    mode,
    symbol,
    layoutId,
    chartId: value.chartId.trim().slice(0, MAX_OBJECT_NAME_LENGTH),
  };
}

function normalizedExecution(value: unknown): Drawing["execution"] {
  if (
    !isRecord(value) ||
    typeof value.accountId !== "string" ||
    typeof value.clientCommandId !== "string" ||
    !["submitting", "pending", "running", "closed", "rejected"].includes(
      String(value.status),
    ) ||
    !finite(value.updatedAt)
  ) {
    return undefined;
  }
  const accountId = value.accountId.trim().slice(0, 96);
  const clientCommandId = value.clientCommandId.trim().slice(0, 128);
  if (!accountId || !clientCommandId) return undefined;
  const brokerOrderId =
    typeof value.brokerOrderId === "string"
      ? value.brokerOrderId.trim().slice(0, 128)
      : "";
  const brokerPositionId =
    typeof value.brokerPositionId === "string"
      ? value.brokerPositionId.trim().slice(0, 128)
      : "";
  return {
    accountId,
    clientCommandId,
    status: value.status as NonNullable<Drawing["execution"]>["status"],
    updatedAt: Math.max(0, value.updatedAt),
    ...(brokerOrderId ? { brokerOrderId } : {}),
    ...(brokerPositionId ? { brokerPositionId } : {}),
  };
}

function normalizedDataSnapshot(value: unknown): Drawing["dataSnapshot"] {
  if (!isRecord(value) || value.version !== 1 || typeof value.symbol !== "string" || !finite(value.capturedAt) || !Array.isArray(value.samples)) return undefined;
  const samples = sanitizeDrawingDataSamples(value.samples, MAX_DATA_SAMPLES);
  if (samples.length === 0) return undefined;
  return { version: 1, symbol: value.symbol.trim().slice(0, MAX_OBJECT_NAME_LENGTH), capturedAt: value.capturedAt, samples };
}

function safeContentUrl(value: unknown, kind: "image" | "social"): string | undefined {
  if (typeof value !== "string") return undefined;
  const source = value.trim();
  if (kind === "image" && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(source) && source.length <= 2_800_000) return source;
  if (source.length > 2048) return undefined;
  try {
    const url = new URL(source);
    if (url.protocol !== "https:") return undefined;
    if (kind === "social" && !["x.com", "twitter.com", "tradingview.com", "www.tradingview.com"].includes(url.hostname.toLowerCase())) return undefined;
    return url.toString();
  } catch { return undefined; }
}

function normalizedContent(value: unknown): Drawing["content"] {
  if (!isRecord(value) || !["table", "image", "social"].includes(String(value.kind))) return undefined;
  const kind = value.kind as "table" | "image" | "social";
  if (kind === "table") {
    if (!Array.isArray(value.cells)) return { kind, cells: [["Header", "Value"]] };
    const cells = value.cells.slice(0, 20).map((row) => Array.isArray(row) ? row.slice(0, 12).map((cell) => String(cell).slice(0, MAX_CONTENT_TEXT)) : []);
    return { kind, cells: cells.filter((row) => row.length > 0) };
  }
  const sourceUrl = safeContentUrl(value.sourceUrl, kind);
  return { kind, ...(sourceUrl ? { sourceUrl } : {}), ...(typeof value.alt === "string" ? { alt: value.alt.trim().slice(0, MAX_CONTENT_TEXT) } : {}) };
}

/** Image size in CSS px, bounded so a corrupt payload cannot cover the screen. */
function normalizedImageSize(value: unknown): Drawing["imageSize"] {
  if (!isRecord(value) || !finite(value.width) || !finite(value.height)) return undefined;
  if (value.width <= 0 || value.height <= 0) return undefined;
  return {
    width: Math.min(MAX_IMAGE_CSS_PX, Math.max(MIN_IMAGE_CSS_PX, value.width)),
    height: Math.min(MAX_IMAGE_CSS_PX, Math.max(MIN_IMAGE_CSS_PX, value.height)),
  };
}

function decodePoints(value: unknown): Point[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const points: Point[] = [];
  for (const point of value) {
    if (!isRecord(point) || !finite(point.time) || !finite(point.price)) {
      return null;
    }
    points.push({
      time: point.time,
      price: point.price,
      ...(finite(point.pressure)
        ? { pressure: Math.max(0, Math.min(1, point.pressure)) }
        : {}),
    });
  }
  return points;
}

/**
 * Shape-based migrations for tools whose stored anchors changed meaning.
 * Each entry recognises only the legacy shape, so current payloads pass
 * through untouched and no schema-version bump (and mass re-sync) is needed.
 */
const LEGACY_POINT_MIGRATIONS: Partial<Record<DrawingTool, (points: Point[]) => Point[] | null>> = {
  // Before 2026-12: a two-corner placeholder box. TradingView's Image keeps one
  // anchor at the picture centre and its size in CSS px (`imageSize`).
  image: (points) => {
    if (points.length !== 2) return null;
    const [a, b] = points;
    return [{ time: Math.round((a.time + b.time) / 2), price: (a.price + b.price) / 2 }];
  },
  // Before 2026-12-22: two corners of an upright box. TradingView's Ellipse has
  // three points: both ends of one axis, then half the length of the other.
  ellipse: (points) => {
    if (points.length !== 2) return null;
    const [a, b] = points;
    const price = (a.price + b.price) / 2;
    return [
      { time: Math.min(a.time, b.time), price },
      { time: Math.max(a.time, b.time), price },
      { time: Math.round((a.time + b.time) / 2), price: Math.max(a.price, b.price) },
    ];
  },
  // Before 2026-12: four free anchors (line 1 = p1→p2, line 2 = p3→p4).
  // TradingView's Disjoint channel stores three: the second line mirrors the
  // first and ends at the third anchor's price on the second anchor's bar.
  disjointChannel: (points) => {
    if (points.length !== 4) return null;
    const [first, second, start, end] = points;
    const span = end.time - start.time;
    const price = span === 0
      ? end.price
      : start.price + ((second.time - start.time) / span) * (end.price - start.price);
    return [first, second, { time: second.time, price }];
  },
};

/**
 * Long/Short made before 2026-12-03 stored the global draw colour (#2962ff)
 * as `color`, which the renderer then ignored. Since `color` became
 * TradingView's "Lines" colour, those positions drew a blue entry line. Only
 * that payload shape (legacy `positionStats`, no `positionInfoBlocks`) is
 * reset to TradingView's #808080, so a blue chosen later stays blue.
 */
function legacyPositionLineColor(value: Record<string, unknown>): string | null {
  if (value.tool !== "long" && value.tool !== "short") return null;
  if (typeof value.color !== "string" || value.color.toLowerCase() !== "#2962ff") return null;
  if (!Array.isArray(value.positionStats) || value.positionInfoBlocks !== undefined) return null;
  const color: unknown = getDrawingToolManifestEntry(value.tool).defaultProperties.color;
  return typeof color === "string" ? color : null;
}

/**
 * Shapes saved by the removed "No fill" picker button have no `fillColor`
 * (they rendered without a body). TradingView keeps the colour and switches
 * `fillBackground` off instead, so such payloads become Background off with
 * the tool's default colour: same picture, and ticking Background works.
 */
function legacyClearedShapeFill(
  value: Record<string, unknown>,
): Pick<Drawing, "channelBackground" | "fillColor"> | null {
  if (value.channelBackground !== undefined) return null;
  if (typeof value.fillColor === "string" && value.fillColor !== "none") return null;
  const metadata = getDrawingToolManifestEntry(value.tool as DrawingTool);
  const hasBackground = metadata.patternSettings
    ? metadata.patternSettings.rows.includes("background")
    : metadata.settingsProfile === "shape" && metadata.settingsFeatures.includes("fill");
  if (!hasBackground) return null;
  const fillColor: unknown = metadata.defaultProperties.fillColor;
  return typeof fillColor === "string" ? { channelBackground: false, fillColor } : null;
}

/**
 * Emoji placed before 2026-12-23: one tool for the pictures of all three tabs
 * of the picker, as large as its font. It becomes the tool of its tab and keeps
 * about its size on screen.
 */
function legacyIcon(value: Record<string, unknown>): Pick<Drawing, "tool" | "iconSize"> | null {
  if (value.tool !== "emoji" || value.iconSize !== undefined) return null;
  const tool = typeof value.text === "string" ? emojiKindOf(value.text) : "emoji";
  return { tool, iconSize: Math.round(LEGACY_ICON_EMS[tool] * (finite(value.fontSize) ? value.fontSize : 32)) };
}
/** Width of the old glyphs in font sizes: a sticker is two emoji side by side. */
const LEGACY_ICON_EMS: Record<EmojiPickerKind, number> = { emoji: 1.2, sticker: 2.4, icon: 1 };

function normalizedLineStats(value: unknown): LineStat[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result = [...new Set(
    value.filter((item): item is LineStat =>
      typeof item === "string" && LINE_STAT_IDS.has(item as LineStat),
    ),
  )];
  return result;
}

function persistentTool(value: unknown): value is DrawingTool {
  return (
    typeof value === "string" &&
    (DRAWING_TOOLS as readonly string[]).includes(value) &&
    getDrawingToolManifestEntry(value as DrawingTool).persistent
  );
}

function issue(
  value: unknown,
  code: DrawingDecodeIssueCode,
  message: string,
  details: Partial<DrawingDecodeIssue> = {},
): DrawingDecodeResult {
  return {
    drawing: null,
    issue: { code, message, ...details },
    quarantined: value,
    migrated: false,
  };
}

/** Decode current versioned flat payloads and historical unversioned payloads. */
export function decodeDrawing(value: unknown): DrawingDecodeResult {
  if (!isRecord(value)) return issue(value, "not-object", "Drawing must be an object");
  const version = value.schemaVersion;
  if (
    version !== undefined &&
    (!Number.isInteger(version) || Number(version) < 0 || Number(version) > CURRENT_DRAWING_SCHEMA_VERSION)
  ) {
    return issue(value, "unsupported-version", "Drawing schema version is not supported", {
      schemaVersion: typeof version === "number" ? version : undefined,
    });
  }
  if (!persistentTool(value.tool)) {
    return issue(value, "unknown-tool", "Drawing tool is unknown or non-persistent", {
      tool: typeof value.tool === "string" ? value.tool : undefined,
      schemaVersion: typeof version === "number" ? version : undefined,
    });
  }
  if (typeof value.id !== "string" || value.id.trim() === "") {
    return issue(value, "invalid-id", "Drawing id is required", { tool: value.tool });
  }
  const decodedPoints = decodePoints(value.points);
  const migratedPoints = decodedPoints
    ? LEGACY_POINT_MIGRATIONS[value.tool]?.(decodedPoints) ?? null
    : null;
  const points = migratedPoints ?? decodedPoints;
  const metadata = getDrawingToolManifestEntry(value.tool);
  if (
    !points ||
    points.length < metadata.minPoints ||
    (metadata.maxPoints !== undefined && points.length > metadata.maxPoints)
  ) {
    return issue(value, "invalid-points", "Drawing points must contain finite coordinates", {
      tool: value.tool,
    });
  }
  if (
    value.color !== undefined && typeof value.color !== "string" ||
    value.lineWidth !== undefined && (!finite(value.lineWidth) || value.lineWidth <= 0)
  ) {
    return issue(value, "invalid-style", "Drawing style fields are invalid", { tool: value.tool });
  }

  const legacyColor = legacyPositionLineColor(value);
  const legacyFill = legacyClearedShapeFill(value);
  const oldIcon = legacyIcon(value);
  const drawing = {
    ...value,
    ...legacyFill,
    schemaVersion: CURRENT_DRAWING_SCHEMA_VERSION,
    id: value.id.trim(),
    tool: value.tool,
    ...oldIcon,
    color: legacyColor ?? (typeof value.color === "string" ? value.color : "#2962ff"),
    lineWidth:
      finite(value.lineWidth) && value.lineWidth > 0
        ? value.lineWidth
        : metadata.defaultProperties.lineWidth,
    points,
  } as Drawing;
  const lineStats = normalizedLineStats(value.lineStats);
  if (lineStats) drawing.lineStats = lineStats;
  else if (value.showStats === true) {
    // Compatibility with the audit-slice combined delta/percent chip.
    drawing.lineStats = ["priceRange", "percentChange"];
    drawing.alwaysShowLineStats = true;
  } else delete drawing.lineStats;
  if (["left", "center", "right", "auto"].includes(String(value.lineStatsPosition))) {
    drawing.lineStatsPosition = value.lineStatsPosition as Drawing["lineStatsPosition"];
  } else delete drawing.lineStatsPosition;
  if (typeof value.alwaysShowLineStats === "boolean") {
    drawing.alwaysShowLineStats = value.alwaysShowLineStats;
  } else if (value.showStats !== true) delete drawing.alwaysShowLineStats;
  if (metadata.gannFamily && value.gann !== undefined) {
    drawing.gann = resolveGannConfig(value.gann, metadata.gannFamily);
  } else if (!metadata.gannFamily) {
    delete drawing.gann;
  }
  const intervalVisibility = normalizeDrawingIntervalVisibility(value.intervalVisibility);
  if (intervalVisibility) drawing.intervalVisibility = intervalVisibility;
  else delete drawing.intervalVisibility;
  const name = normalizedName(value.name);
  if (name) drawing.name = name;
  else delete drawing.name;
  const group = normalizedGroup(value.group);
  if (group) drawing.group = group;
  else delete drawing.group;
  const sync = normalizedSync(value.sync);
  if (sync) drawing.sync = sync;
  else delete drawing.sync;
  const execution = normalizedExecution(value.execution);
  if (execution) drawing.execution = execution;
  else delete drawing.execution;
  const dataSnapshot = normalizedDataSnapshot(value.dataSnapshot);
  if (dataSnapshot) drawing.dataSnapshot = dataSnapshot;
  else delete drawing.dataSnapshot;
  const content = normalizedContent(value.content);
  if (content) drawing.content = content;
  else delete drawing.content;
  const imageSize = normalizedImageSize(value.imageSize);
  if (imageSize && metadata.contentKind === "image") drawing.imageSize = imageSize;
  else delete drawing.imageSize;
  if (isEmojiKind(drawing.tool)) {
    if (!(finite(drawing.iconSize) && drawing.iconSize >= MIN_ICON_CSS_PX)) delete drawing.iconSize;
    if (!finite(drawing.rotation)) delete drawing.rotation;
    if (oldIcon) delete drawing.fontSize;
  }
  if (!(finite(value.textWrapWidth) && value.textWrapWidth > 0)) delete drawing.textWrapWidth;
  if (value.textOrigin !== "top-left") delete drawing.textOrigin;
  if (value.widthOrigin !== "axis") delete drawing.widthOrigin;
  if (value.strokeSmoothing !== "average") delete drawing.strokeSmoothing;
  if (value.pointOrder !== "ends-first") delete drawing.pointOrder;
  if (drawing.tool === "regressionTrend") {
    Object.assign(drawing, resolveRegressionTrendConfig(value));
  }
  const study = metadata.study && decodeStudy(metadata.study, value);
  if (study) drawing.study = study;
  else delete drawing.study;
  const legacyStudy = metadata.study !== undefined && hasLegacyStudyFields(value);
  if (legacyStudy) dropLegacyStudyFields(drawing);
  if (value.elliottDegree !== undefined && !isElliottDegree(value.elliottDegree)) delete drawing.elliottDegree;
  delete drawing._dragging;
  return {
    drawing,
    migrated:
      version !== CURRENT_DRAWING_SCHEMA_VERSION || migratedPoints !== null || legacyColor !== null ||
      legacyFill !== null || oldIcon !== null || legacyStudy,
  };
}

export function decodeDrawingList(value: unknown): DrawingListDecodeResult {
  const result: DrawingListDecodeResult = { drawings: [], quarantined: [], migrated: 0 };
  if (!Array.isArray(value)) {
    result.quarantined.push({
      value,
      issue: { code: "not-object", message: "Drawing collection must be an array" },
    });
    return result;
  }
  for (const candidate of value) {
    const decoded = decodeDrawing(candidate);
    if (decoded.drawing) {
      result.drawings.push(decoded.drawing);
      if (decoded.migrated) result.migrated++;
    } else if (decoded.issue) {
      result.quarantined.push({ value: candidate, issue: decoded.issue });
    }
  }
  return result;
}

/** Encode only persistable fields; render/session transients never cross a boundary. */
export function encodeDrawing(drawing: Drawing): Drawing {
  const decoded = decodeDrawing({
    ...drawing,
    schemaVersion: CURRENT_DRAWING_SCHEMA_VERSION,
    _dragging: undefined,
  });
  if (!decoded.drawing) {
    throw new Error(decoded.issue?.message ?? "Drawing cannot be encoded");
  }
  const encoded = structuredClone(decoded.drawing);
  delete encoded._dragging;
  return encoded;
}

export function encodeDrawingList(drawings: readonly Drawing[]): Drawing[] {
  return drawings.map(encodeDrawing);
}

const TEMPLATE_FAMILIES = new Set<DrawingTemplate["family"]>(["line", "shape", "text"]);

export function decodeDrawingTemplateList(value: unknown): DrawingTemplate[] {
  if (!Array.isArray(value)) return [];
  const templates: DrawingTemplate[] = [];
  for (const candidate of value) {
    if (!isRecord(candidate)) continue;
    if (
      typeof candidate.name !== "string" ||
      candidate.name.trim() === "" ||
      !TEMPLATE_FAMILIES.has(candidate.family as DrawingTemplate["family"]) ||
      typeof candidate.color !== "string"
    ) {
      continue;
    }
    templates.push({
      ...(candidate as unknown as DrawingTemplate),
      name: candidate.name.trim(),
    });
  }
  return templates;
}
