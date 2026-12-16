import type { PushAlertCondition } from "@/types/pushAlerts";
import type {
  ChannelAlertOperator,
  TechnicalAlertTarget,
} from "@/types/technicalAlerts";

/** Every human-readable channel uses this same Vietnamese/timezone contract. */
export interface AlertNotificationMessage {
  symbol: string;
  condition: PushAlertCondition;
  /** Optional Vietnamese label for a dynamic line/channel condition. */
  conditionLabel?: string;
  technicalTarget?: TechnicalAlertTarget;
  targetPrice: number;
  triggerPrice: number;
  triggeredAt: number;
  /** Effective IANA chart time zone. Missing/invalid values fail closed to UTC. */
  timeZone?: string;
  note?: string;
  source?: "browser-open" | "closed-browser-worker" | "test";
}

export const CONDITION_LABEL: Record<PushAlertCondition, string> = {
  above: "Giá chạm hoặc vượt mức cảnh báo",
  below: "Giá chạm hoặc giảm xuống dưới mức cảnh báo",
  crossUp: "Giá cắt lên mức cảnh báo",
  crossDown: "Giá cắt xuống mức cảnh báo",
};

const TRENDLINE_LABEL: Partial<Record<PushAlertCondition, string>> = {
  above: "Giá chạm hoặc vượt đường xu hướng",
  below: "Giá chạm hoặc giảm xuống dưới đường xu hướng",
  crossUp: "Giá cắt lên đường xu hướng",
  crossDown: "Giá cắt xuống đường xu hướng",
};

/** Vertical line alert: the market reached the line's time (no price level). */
const TIME_LABEL = "Đã đến thời điểm của đường thẳng đứng";

const CHANNEL_OPERATOR_LABEL: Record<ChannelAlertOperator, string> = {
  "cross-upper-up": "Giá cắt lên biên trên của kênh",
  "cross-upper-down": "Giá cắt xuống biên trên của kênh",
  "cross-lower-up": "Giá cắt lên biên dưới của kênh",
  "cross-lower-down": "Giá cắt xuống biên dưới của kênh",
  enter: "Giá đi vào kênh",
  exit: "Giá đi ra khỏi kênh",
  inside: "Giá đang nằm trong kênh",
  outside: "Giá đang nằm ngoài kênh",
};

const SOURCE_LABEL = {
  "browser-open": "Ứng dụng web đang mở",
  "closed-browser-worker": "Bộ xử lý nền",
  test: "Kiểm tra tích hợp",
} as const;

export function alertConditionLabel(
  condition: PushAlertCondition,
  technicalTarget?: TechnicalAlertTarget,
): string {
  if (technicalTarget?.kind === "dynamic-channel") {
    return (
      CHANNEL_OPERATOR_LABEL[technicalTarget.operator] ??
      CONDITION_LABEL[condition] ??
      "Điều kiện cảnh báo"
    );
  }
  if (technicalTarget?.kind === "dynamic-line") {
    return TRENDLINE_LABEL[condition] ?? CONDITION_LABEL[condition];
  }
  if (technicalTarget?.kind === "time") return TIME_LABEL;
  return CONDITION_LABEL[condition] ?? "Điều kiện cảnh báo";
}

function cleanNotificationText(value: string | undefined, limit: number): string {
  const normalized = (value ?? "").trim().replace(/[\r\n]+/g, " ");
  return Array.from(normalized).slice(0, limit).join("");
}

export function formatAlertPrice(value: number): string {
  if (!Number.isFinite(value)) return "Không xác định";
  return new Intl.NumberFormat("en-US", {
    useGrouping: true,
    maximumFractionDigits: 8,
  }).format(value);
}

function fractionDigits(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const text = String(value);
  if (text.includes("e")) return 8;
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/**
 * A trendline/channel level is the line projected at the trigger time
 * (1556.39967598) and a dragged level carries the chart's float; show those at
 * the quote's precision like TradingView. A level the user typed keeps its digits.
 */
export function formatAlertTargetPrice(target: number, triggerPrice: number): string {
  if (!Number.isFinite(target) || fractionDigits(target) <= 5) return formatAlertPrice(target);
  const digits = Math.max(2, Math.min(8, fractionDigits(triggerPrice)));
  return new Intl.NumberFormat("en-US", {
    useGrouping: true,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(target);
}

export function normalizeAlertTimeZone(value: unknown): string {
  if (typeof value !== "string") return "UTC";
  const normalized = value.trim();
  if (!normalized || normalized === "exchange" || normalized.length > 80) {
    return "UTC";
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: normalized }).format(0);
    return normalized;
  } catch {
    return "UTC";
  }
}

/**
 * A stored device zone, or undefined when the device never sent a usable one.
 * Unlike `normalizeAlertTimeZone` it never invents "UTC": the closed-browser
 * worker then falls back to a sibling device and the account's chart setting.
 */
export function storedAlertTimeZone(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "exchange") return undefined;
  const zone = normalizeAlertTimeZone(trimmed);
  return zone === "UTC" && trimmed !== "UTC" ? undefined : zone;
}

type AlertTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function alertTimeParts(date: Date, timeZone: string): AlertTimeParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    second: value("second"),
  };
}

function utcOffsetLabel(date: Date, timeZone: string, parts: AlertTimeParts): string {
  const zonedAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const epochWithoutMilliseconds = date.getTime() - date.getUTCMilliseconds();
  const offsetMinutes = Math.round(
    (zonedAsUtc - epochWithoutMilliseconds) / 60_000,
  );
  if (offsetMinutes === 0) return "UTC";
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absolute = Math.abs(offsetMinutes);
  const hours = Math.floor(absolute / 60);
  const minutes = absolute % 60;
  return minutes === 0
    ? `UTC${sign}${hours}`
    : `UTC${sign}${hours}:${String(minutes).padStart(2, "0")}`;
}

export function formatAlertTime(
  timestamp: number,
  requestedTimeZone?: string,
): { value: string; timeZoneLabel: string; timeZone: string } {
  const timeZone = normalizeAlertTimeZone(requestedTimeZone);
  const normalizedTimestamp =
    Math.abs(timestamp) < 100_000_000_000 ? timestamp * 1000 : timestamp;
  const date = new Date(normalizedTimestamp);
  const fallbackLabel = timeZone === "UTC" ? "UTC" : timeZone;
  if (!Number.isFinite(timestamp) || timestamp <= 0 || !Number.isFinite(date.getTime())) {
    return {
      value: "Không xác định",
      timeZoneLabel: fallbackLabel,
      timeZone,
    };
  }
  const parts = alertTimeParts(date, timeZone);
  const offset = utcOffsetLabel(date, timeZone, parts);
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    value: `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)} ${offset}`,
    timeZoneLabel: timeZone === "UTC" ? "UTC" : `${timeZone} (${offset})`,
    timeZone,
  };
}

/** Backwards-compatible explicit UTC helper used by existing callers/tests. */
export function formatAlertUtcTime(timestamp: number): string {
  return formatAlertTime(timestamp, "UTC").value;
}

export function alertSourceLabel(
  source: AlertNotificationMessage["source"],
): string {
  return source && source in SOURCE_LABEL
    ? SOURCE_LABEL[source as keyof typeof SOURCE_LABEL]
    : "Hệ thống cảnh báo";
}

export function formatAlertNotificationMessage(
  message: AlertNotificationMessage,
): { title: string; body: string } {
  const condition =
    cleanNotificationText(message.conditionLabel, 160) ||
    alertConditionLabel(message.condition, message.technicalTarget);
  const symbol = cleanNotificationText(message.symbol, 40) || "Không xác định";
  const alertTime = formatAlertTime(message.triggeredAt, message.timeZone);
  const lines = [
    `🚨 CẢNH BÁO GIAO DỊCH — ${symbol}`,
    `Sự kiện: ${condition}`,
    `Mức cảnh báo: ${formatAlertTargetPrice(message.targetPrice, message.triggerPrice)}`,
    `Giá thị trường khi kích hoạt: ${formatAlertPrice(message.triggerPrice)}`,
    `Thời điểm kích hoạt: ${alertTime.value}`,
    `Múi giờ hiển thị: ${alertTime.timeZoneLabel}`,
    `Nguồn xử lý: ${alertSourceLabel(message.source)}`,
  ];
  const note = cleanNotificationText(message.note, 500);
  if (note) lines.push(`Ghi chú: ${note}`);
  return {
    title: `🚨 ${symbol} — Cảnh báo đã kích hoạt`,
    body: lines.join("\n"),
  };
}

/**
 * Push and system notifications: the lock screen shows about two body lines,
 * so lead with the level and the trigger price instead of repeating the title.
 * Telegram/Discord and the in-app toast keep the full message.
 */
export function formatAlertPushMessage(
  message: AlertNotificationMessage,
): { title: string; body: string } {
  const full = formatAlertNotificationMessage(message);
  const condition =
    cleanNotificationText(message.conditionLabel, 160) ||
    alertConditionLabel(message.condition, message.technicalTarget);
  const alertTime = formatAlertTime(message.triggeredAt, message.timeZone);
  // "2026-07-18 07:19:57 UTC-7" -> "07:19:57 UTC-7": the date is today's.
  const clock = alertTime.value.includes(" ")
    ? alertTime.value.slice(alertTime.value.indexOf(" ") + 1)
    : alertTime.value;
  const lines = [
    `${condition}: ${formatAlertTargetPrice(message.targetPrice, message.triggerPrice)}`,
    `Giá kích hoạt: ${formatAlertPrice(message.triggerPrice)} · ${clock}`,
  ];
  const note = cleanNotificationText(message.note, 500);
  if (note) lines.push(`Ghi chú: ${note}`);
  return { title: full.title, body: lines.join("\n") };
}
