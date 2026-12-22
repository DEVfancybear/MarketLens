/**
 * Text and label boxes shared by the Measurers (Price range, Date range,
 * Date and price range) and Position forecast, in TradingView's formats
 * (read on tradingview.com, XAUUSD 1h, 2026-12-03):
 *   price  "97.631 (2.74%) 9,763.1"  (delta, percent of the first price, pips)
 *   bars   "45 bars, 1d 23h"
 *   volume "Vol 1.71 M"
 * Negative values use the minus sign U+2212 in the price row.
 */
import type { Drawing, RangeStat } from "@/types";
import type { Projector } from "../../drawingRenderer";
import { axisPriceFormat, formatAxisPrice, timeTextCache } from "./axisLabels";
import { barsBetween } from "../../data/drawingBars";
import { canvasFont } from "./shared";

const MINUS = "−";

function signedText(value: number, text: string): string {
  return value < 0 ? `${MINUS}${text}` : text;
}

function grouped(value: number, decimals: number): string {
  return axisPriceFormat(decimals).format(value);
}

function priceDecimals(proj: Pick<Projector, "market">, price: number): number {
  const text = formatAxisPrice(price, proj);
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** Price delta with the symbol's precision and thousands separators. */
export function formatPriceDelta(delta: number, proj: Pick<Projector, "market">, reference: number): string {
  return signedText(delta, grouped(Math.abs(delta), priceDecimals(proj, reference)));
}

/** A pip is ten ticks where a quote has a fraction of one: 5 decimals, or 3 with the yen. */
function pipSize(proj: Pick<Projector, "market">, price: number): { pip: number; decimals: 0 | 1 } {
  const tick = proj.market?.tickSize;
  if (!tick || !Number.isFinite(tick) || tick <= 0) return { pip: Math.abs(price) < 10 ? 0.0001 : 0.01, decimals: 1 };
  const decimals = tick.toFixed(12).replace(/0+$/, "").split(".")[1].length;
  return decimals === 5 || decimals === 3 ? { pip: tick * 10, decimals: 1 } : { pip: tick, decimals: 0 };
}

/** A price move in pips, "9,763.1"; whole where the symbol has no part of a pip. */
export function formatPips(delta: number, proj: Pick<Projector, "market">, reference: number): string {
  const { pip, decimals } = pipSize(proj, reference);
  return signedText(delta, grouped(Math.abs(delta) / pip, decimals));
}

/** "-33 bars": bars of the chart, see `barsBetween`. */
export function formatBars(proj: Pick<Projector, "market" | "barIntervalSeconds">, from: number, to: number): string {
  const market = { candles: proj.market?.candles ?? [], barIntervalSeconds: proj.barIntervalSeconds ?? 60 };
  return `${barsBetween(market, from, to)} bars`;
}

/** TradingView duration: the two largest non-zero units ("1d 23h", "5h 30m", "45m"). */
export function formatRangeDuration(seconds: number): string {
  const total = Math.round(Math.abs(seconds));
  const units: [number, string][] = [
    [Math.floor(total / 86_400), "d"],
    [Math.floor((total % 86_400) / 3_600), "h"],
    [Math.floor((total % 3_600) / 60), "m"],
    [total % 60, "s"],
  ];
  const first = units.findIndex(([value]) => value > 0);
  if (first < 0) return "0m";
  return units
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, unit]) => `${value}${unit}`)
    .join(" ");
}

/** "-6d 22h" for a time before the first. */
export const formatSignedDuration = (seconds: number) => `${seconds < 0 ? "-" : ""}${formatRangeDuration(seconds)}`;

/** TradingView volume: "1.71 M", "950.25 K", plain integers below 1 000. */
export function formatVolume(volume: number): string {
  const abs = Math.abs(volume);
  if (abs >= 1e9) return `${(volume / 1e9).toFixed(2)} B`;
  if (abs >= 1e6) return `${(volume / 1e6).toFixed(2)} M`;
  if (abs >= 1e3) return `${(volume / 1e3).toFixed(2)} K`;
  return String(Math.round(volume));
}

function lowerBound(candles: readonly { time: number }[], time: number): number {
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (candles[mid].time < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Sum of the chart's bar volume between two times (both bars included), or
 * null when the series carries no volume there.
 */
export function volumeBetween(proj: Pick<Projector, "market">, firstTime: number, secondTime: number): number | null {
  const candles = proj.market?.candles ?? [];
  if (candles.length === 0) return null;
  const from = Math.min(firstTime, secondTime);
  const to = Math.max(firstTime, secondTime);
  let sum = 0;
  let seen = false;
  for (let index = lowerBound(candles, from); index < candles.length && candles[index].time <= to; index += 1) {
    const volume = candles[index].volume;
    if (volume == null || !Number.isFinite(volume)) continue;
    sum += volume;
    seen = true;
  }
  return seen ? sum : null;
}

/** Info lines of a range for its enabled stats, in TradingView's order. */
export function rangeStatLines(d: Drawing, stats: readonly RangeStat[], proj: Projector): string[] {
  const [a, b] = d.points;
  if (!a || !b || stats.length === 0) return [];
  const enabled = new Set(stats);
  const lines: string[] = [];

  const delta = b.price - a.price;
  const priceParts: string[] = [];
  if (enabled.has("priceRange")) priceParts.push(formatPriceDelta(delta, proj, a.price));
  if (enabled.has("percentChange")) {
    const percent = a.price === 0 ? 0 : (delta / Math.abs(a.price)) * 100;
    const text = formatPercent(percent);
    priceParts.push(enabled.has("priceRange") ? `(${text})` : text);
  }
  if (enabled.has("pips")) priceParts.push(formatPips(delta, proj, a.price));
  if (priceParts.length) lines.push(priceParts.join(" "));

  const timeParts: string[] = [];
  if (enabled.has("barsRange")) timeParts.push(formatBars(proj, a.time, b.time));
  if (enabled.has("dateTimeRange")) timeParts.push(formatSignedDuration(b.time - a.time));
  if (timeParts.length) lines.push(timeParts.join(", "));

  if (enabled.has("volume")) {
    const volume = volumeBetween(proj, a.time, b.time);
    if (volume != null) lines.push(`Vol ${formatVolume(volume)}`);
  }
  return lines;
}

export interface LabelBoxStyle {
  fontSize: number;
  textColor: string;
  /** Box fill; null draws the text only. */
  background: string | null;
  border?: string | null;
  /** Horizontal text alignment inside the box. */
  align?: "left" | "center";
  shadow?: boolean;
}

export interface LabelBoxMetrics {
  width: number;
  height: number;
  lineHeight: number;
}

const PAD_X = 8;
const PAD_Y = 5;

export function measureLabelBox(g: CanvasRenderingContext2D, lines: readonly string[], fontSize: number): LabelBoxMetrics {
  g.save();
  g.font = canvasFont(fontSize);
  const textWidth = Math.max(0, ...lines.map((text) => g.measureText(text).width));
  g.restore();
  const lineHeight = Math.round(fontSize * 1.5);
  return { width: Math.ceil(textWidth) + PAD_X * 2, height: lines.length * lineHeight + PAD_Y * 2, lineHeight };
}

/** Rounded multi-line label box with its top-left corner at (x, y). */
export function drawLabelBox(
  g: CanvasRenderingContext2D,
  lines: readonly string[],
  x: number,
  y: number,
  style: LabelBoxStyle,
  metrics = measureLabelBox(g, lines, style.fontSize),
): void {
  if (lines.length === 0) return;
  g.save();
  g.setLineDash([]);
  if (style.background) {
    if (style.shadow) {
      g.shadowColor = "rgba(0, 0, 0, 0.4)";
      g.shadowBlur = 4;
      g.shadowOffsetY = 1;
    }
    g.fillStyle = style.background;
    g.beginPath();
    g.roundRect(x, y, metrics.width, metrics.height, 4);
    g.fill();
    g.shadowColor = "transparent";
    if (style.border) {
      g.strokeStyle = style.border;
      g.lineWidth = 1;
      g.stroke();
    }
  }
  g.font = canvasFont(style.fontSize);
  g.fillStyle = style.textColor;
  g.textBaseline = "middle";
  const center = style.align !== "left";
  g.textAlign = center ? "center" : "left";
  const textX = center ? x + metrics.width / 2 : x + PAD_X;
  lines.forEach((text, index) => {
    g.fillText(text, textX, y + PAD_Y + metrics.lineHeight * (index + 0.5));
  });
  g.restore();
}

const labelDateTimeFormats = new Map<string, Intl.DateTimeFormat>();

function labelDateTimeFormat(timeZone: string): Intl.DateTimeFormat {
  let format = labelDateTimeFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    labelDateTimeFormats.set(timeZone, format);
  }
  return format;
}

/** "2026-11-30 18:00" in the chart's display zone (TradingView forecast labels). */
export const formatLabelDateTime = timeTextCache((timeSec, timeZone) => {
  const parts = labelDateTimeFormat(timeZone).formatToParts(new Date(timeSec * 1000));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
});

/** Price with the symbol's precision and thousands separators ("3,651.367"). */
export function formatGroupedPrice(price: number, proj: Pick<Projector, "market">): string {
  return signedText(price, grouped(Math.abs(price), priceDecimals(proj, price)));
}

/** Percent with two decimals and the U+2212 minus ("1.60%", "−0.42%"). */
export function formatPercent(value: number): string {
  return `${signedText(value, grouped(Math.abs(value), 2))}%`;
}
