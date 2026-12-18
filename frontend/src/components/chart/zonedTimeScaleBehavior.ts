import type {
  IHorzScaleBehavior,
  LocalizationOptions,
  Mutable,
  Time,
  TickMark,
  TickMarkType,
  TickMarkWeightValue,
  TimeScaleOptions,
  TimeScalePoint,
} from "lightweight-charts";

/**
 * lightweight-charts decides which time-axis marks are days, months and years
 * from UTC dates, and `tickMarkFormatter` only reformats them. With a chart
 * time zone of UTC+7 the day mark lands on 07:00 (UTC midnight, shown as a
 * second "7 Dec") and local midnight is labelled as a time. TradingView marks
 * days at the chart zone's midnight.
 *
 * This behavior computes the same weights as the library, on wall-clock time
 * in the chart zone, and picks the label type from that zone when a mark is
 * formatted, so a runtime zone change relabels marks the library already
 * placed.
 */

// Mirrors lightweight-charts' TickMarkWeight (5.x).
const WEIGHT = {
  LessThanSecond: 0,
  Second: 10,
  Minute1: 20,
  Minute5: 21,
  Minute30: 22,
  Hour1: 30,
  Hour3: 31,
  Hour6: 32,
  Hour12: 33,
  Day: 50,
  Month: 60,
  Year: 70,
} as const;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const INTRADAY_DIVISORS: readonly { divisor: number; weight: number }[] = [
  { divisor: 1000, weight: WEIGHT.Second },
  { divisor: MINUTE_MS, weight: WEIGHT.Minute1 },
  { divisor: 5 * MINUTE_MS, weight: WEIGHT.Minute5 },
  { divisor: 30 * MINUTE_MS, weight: WEIGHT.Minute30 },
  { divisor: HOUR_MS, weight: WEIGHT.Hour1 },
  { divisor: 3 * HOUR_MS, weight: WEIGHT.Hour3 },
  { divisor: 6 * HOUR_MS, weight: WEIGHT.Hour6 },
  { divisor: 12 * HOUR_MS, weight: WEIGHT.Hour12 },
];

/** Zone offsets change only on quarter-hour boundaries, so cache per 15 minutes. */
const OFFSET_BUCKET_SEC = 900;
const OFFSET_CACHE_LIMIT = 50_000;
const DAY_MS = 24 * HOUR_MS;
const BUCKETS_PER_DAY = DAY_MS / (OFFSET_BUCKET_SEC * 1000);

export class ZoneClock {
  private readonly formatter: Intl.DateTimeFormat;
  private readonly offsets = new Map<number, number>();
  private day = NaN;
  private dayOffset: number | undefined;

  constructor(readonly timeZone: string | undefined) {
    this.formatter = new Intl.DateTimeFormat("en-US", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    });
  }

  /** Milliseconds whose UTC fields read as the wall clock in the zone. */
  wallClockMs(timeSec: number): number {
    return timeSec * 1000 + this.offsetMs(timeSec);
  }

  private offsetMs(timeSec: number): number {
    const bucket = Math.floor(timeSec / OFFSET_BUCKET_SEC);
    // Sorted intraday windows used to call Intl once per 15-minute candle.
    // IANA transitions are separated by more than a day. Only use a
    // day-wide offset if its first and last buckets agree. On transition
    // days keep the exact bucket lookup, including half-hour DST changes.
    const day = Math.floor(bucket / BUCKETS_PER_DAY);
    if (day !== this.day) {
      const start = day * BUCKETS_PER_DAY;
      const offset = this.bucketOffset(start);
      this.dayOffset = offset === this.bucketOffset(start + BUCKETS_PER_DAY - 1) ? offset : undefined;
      this.day = day;
    }
    return this.dayOffset ?? this.bucketOffset(bucket);
  }

  private bucketOffset(bucket: number): number {
    const cached = this.offsets.get(bucket);
    if (cached !== undefined) return cached;
    const at = bucket * OFFSET_BUCKET_SEC * 1000;
    const parts = this.formatter.formatToParts(new Date(at));
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value ?? 0);
    const wall = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    );
    const offset = wall - at;
    if (this.offsets.size >= OFFSET_CACHE_LIMIT) this.offsets.clear();
    this.offsets.set(bucket, offset);
    return offset;
  }
}

/** lightweight-charts' `weightByTime`, on wall-clock milliseconds. */
export function zonedTickWeight(currentWallMs: number, prevWallMs: number): number {
  if (Math.floor(currentWallMs / DAY_MS) !== Math.floor(prevWallMs / DAY_MS)) {
    const current = new Date(currentWallMs);
    const prev = new Date(prevWallMs);
    if (current.getUTCFullYear() !== prev.getUTCFullYear()) return WEIGHT.Year;
    if (current.getUTCMonth() !== prev.getUTCMonth()) return WEIGHT.Month;
    return WEIGHT.Day;
  }
  for (let i = INTRADAY_DIVISORS.length - 1; i >= 0; i -= 1) {
    const { divisor, weight } = INTRADAY_DIVISORS[i];
    if (Math.floor(prevWallMs / divisor) !== Math.floor(currentWallMs / divisor)) return weight;
  }
  return WEIGHT.LessThanSecond;
}

/** lightweight-charts' `weightToTickMarkType`. */
export function tickMarkTypeForWeight(
  weight: number,
  timeVisible: boolean,
  secondsVisible: boolean,
): TickMarkType {
  if (weight >= WEIGHT.Year) return 0 as TickMarkType;
  if (weight >= WEIGHT.Month) return 1 as TickMarkType;
  if (weight >= WEIGHT.Day) return 2 as TickMarkType;
  if (weight >= WEIGHT.Minute1) return (timeVisible ? 3 : 2) as TickMarkType;
  if (!timeVisible) return 2 as TickMarkType;
  return (secondsVisible ? 4 : 3) as TickMarkType;
}

/**
 * Weights for `points[startIndex..]` in the zone. The first point of a full
 * fill gets the library's guess: one average step before it.
 */
export function fillZonedWeights(
  count: number,
  timeAt: (index: number) => number,
  startIndex: number,
  clock: ZoneClock,
  assign: (index: number, weight: number) => void,
  endExclusive = count,
): void {
  if (count === 0 || startIndex >= count) return;
  let prevWall = startIndex === 0 ? null : clock.wallClockMs(timeAt(startIndex - 1));
  for (let index = startIndex; index < endExclusive; index += 1) {
    const wall = clock.wallClockMs(timeAt(index));
    if (prevWall !== null) assign(index, zonedTickWeight(wall, prevWall));
    prevWall = wall;
  }
  if (startIndex === 0 && count > 1) {
    const first = timeAt(0);
    const averageStep = Math.ceil((timeAt(count - 1) - first) / (count - 1));
    assign(0, zonedTickWeight(clock.wallClockMs(first), clock.wallClockMs(first - averageStep)));
  }
}

export interface ZonedTimeScaleBehavior extends IHorzScaleBehavior<Time> {
  readonly timeZone: string | undefined;
  /** Returns true when the zone changed (marks need new labels). */
  setTimeZone(timeZone: string | undefined): boolean;
}

type TimeBehaviorClass = new () => IHorzScaleBehavior<Time>;

/**
 * Pass `defaultHorzScaleBehavior()` from lightweight-charts (the library is
 * ESM-only, so this module takes the base class instead of importing it).
 */
export function createZonedTimeScaleBehavior(
  Base: TimeBehaviorClass,
  timeZone?: string,
): ZonedTimeScaleBehavior {
  return new (zonedBehaviorClass(Base))(timeZone);
}

const zonedClasses = new WeakMap<TimeBehaviorClass, new (timeZone?: string) => ZonedTimeScaleBehavior>();

function zonedBehaviorClass(Base: TimeBehaviorClass) {
  const cached = zonedClasses.get(Base);
  if (cached) return cached;
  class Zoned extends Base implements ZonedTimeScaleBehavior {
    private clock: ZoneClock;
    /** The time scale's latest sorted points, to find a mark's previous bar. */
    private points: readonly TimeScalePoint[] = [];

    constructor(timeZone?: string) {
      super();
      this.clock = new ZoneClock(timeZone);
    }

    get timeZone(): string | undefined {
      return this.clock.timeZone;
    }

    /** Returns true when the zone changed (marks need new labels). */
    setTimeZone(timeZone: string | undefined): boolean {
      if (timeZone === this.clock.timeZone) return false;
      this.clock = new ZoneClock(timeZone);
      this.refillWeights(this.points as readonly Mutable<TimeScalePoint>[], 0);
      return true;
    }

    override fillWeightsForPoints(
      sortedTimePoints: readonly Mutable<TimeScalePoint>[],
      startIndex: number,
      endExclusive = sortedTimePoints.length,
    ): void {
      this.points = sortedTimePoints;
      this.refillWeights(sortedTimePoints, startIndex, endExclusive);
    }

    override formatTickmark(
      tickMark: TickMark,
      localizationOptions: LocalizationOptions<Time>,
    ): string {
      const timeScale = this.options().timeScale as TimeScaleOptions;
      const weight = this.zonedWeightOf(tickMark);
      const type = tickMarkTypeForWeight(weight, timeScale.timeVisible, timeScale.secondsVisible);
      const formatter = timeScale.tickMarkFormatter;
      const label = formatter?.(tickMark.originalTime as Time, type, localizationOptions.locale);
      if (label != null) return label;
      return super.formatTickmark({ ...tickMark, weight: weight as TickMarkWeightValue }, localizationOptions);
    }

    private zonedWeightOf(tickMark: TickMark): number {
      const index = tickMark.index as number;
      const prev = this.points[index - 1];
      const current = this.points[index];
      const time = this.key(tickMark.time) as number;
      if (!prev || !current || (this.key(current.time) as number) !== time) return tickMark.weight;
      return zonedTickWeight(
        this.clock.wallClockMs(time),
        this.clock.wallClockMs(this.key(prev.time) as number),
      );
    }

    private refillWeights(points: readonly Mutable<TimeScalePoint>[], startIndex: number, endExclusive = points.length): void {
      fillZonedWeights(
        points.length,
        (index) => this.key(points[index].time) as number,
        startIndex,
        this.clock,
        (index, weight) => {
          points[index].timeWeight = weight as TickMarkWeightValue;
        },
        endExclusive,
      );
    }
  }
  zonedClasses.set(Base, Zoned);
  return Zoned;
}
