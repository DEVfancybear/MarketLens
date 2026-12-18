import assert from "node:assert/strict";
import { test } from "node:test";

import type { Mutable, TickMark, TimeScalePoint } from "lightweight-charts";
import {
  ZoneClock,
  createZonedTimeScaleBehavior,
  fillZonedWeights,
  type ZonedTimeScaleBehavior,
} from "../../src/components/chart/zonedTimeScaleBehavior";

// lightweight-charts is ESM-only; the compiled tests are CommonJS.
const loadLightweightCharts = new Function("return import('lightweight-charts')") as () => Promise<
  typeof import("lightweight-charts")
>;
import { makeTickMarkFormatter } from "../../src/components/chart/chartTheme";

const BANGKOK = "Asia/Bangkok"; // UTC+7, the zone of the production report
const utc = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const DAY = 50;
const HOUR1 = 30;

test("intraday offset reuse respects both sides of daylight saving transitions", () => {
  const clock = new ZoneClock("America/New_York");
  for (const [iso, hours] of [
    ["2026-03-08T06:45:00", -5], ["2026-03-08T07:00:00", -4],
    ["2026-11-01T05:45:00", -4], ["2026-11-01T06:00:00", -5],
    ["2026-11-02T09:15:00", -5], ["2026-11-01T05:45:00", -4],
  ] as const) {
    const time = utc(iso);
    assert.equal(clock.wallClockMs(time), (time + hours * 3600) * 1000);
  }
});

function weightsFor(times: number[], timeZone: string): number[] {
  const weights = times.map(() => -1);
  fillZonedWeights(times.length, (i) => times[i], 0, new ZoneClock(timeZone), (i, w) => {
    weights[i] = w;
  });
  return weights;
}

test("UTC midnight is an hour mark in UTC+7, local midnight is the day mark", () => {
  // USDCHFm 1m, Monday 7 Dec 2026: 06:59 and 07:00 local = 23:59 and 00:00 UTC.
  const times = [utc("2026-12-06T23:58:00"), utc("2026-12-06T23:59:00"), utc("2026-12-07T00:00:00")];
  assert.equal(weightsFor(times, "UTC")[2], DAY, "the library's UTC weight");
  assert.equal(weightsFor(times, BANGKOK)[2], HOUR1, "07:00 local is only an hour");

  const midnight = [utc("2026-12-07T16:58:00"), utc("2026-12-07T16:59:00"), utc("2026-12-07T17:00:00")];
  assert.equal(weightsFor(midnight, BANGKOK)[2], DAY, "00:00 local on 8 Dec");
  assert.equal(weightsFor(midnight, "UTC")[2], HOUR1, "the library labels it 17:00");
});

test("a history prepend reweights new bars and the join, retaining the full-window average", () => {
  const times = [utc("2026-12-04T21:58:00"), utc("2026-12-06T22:06:00"),
    utc("2026-12-06T22:07:00"), utc("2026-12-06T22:08:00"), utc("2026-12-06T22:09:00")];
  for (const zone of [BANGKOK, "America/New_York"]) {
    const weights = [-1, ...weightsFor(times.slice(1), zone)];
    const written: number[] = [];
    fillZonedWeights(times.length, i => times[i], 0, new ZoneClock(zone), (i, w) => {
      weights[i] = w;
      written.push(i);
    }, 2);
    assert.deepEqual(weights, weightsFor(times, zone));
    assert.deepEqual(written.sort(), [0, 1]);
  }
});

test("the weekend gap opens a day mark in the chart zone", () => {
  // Friday's last bar 04:58 Sat local, Monday's first 05:06 local.
  const times = [utc("2026-12-04T21:57:00"), utc("2026-12-04T21:58:00"), utc("2026-12-06T22:06:00")];
  assert.equal(weightsFor(times, BANGKOK)[2], DAY);
});

async function behaviorWithPoints(timeZone: string, times: number[]) {
  const { defaultHorzScaleBehavior } = await loadLightweightCharts();
  const behavior = createZonedTimeScaleBehavior(defaultHorzScaleBehavior(), timeZone);
  behavior.setOptions({
    localization: { dateFormat: "dd MMM 'yy", locale: "en-US" },
    timeScale: {
      timeVisible: true,
      secondsVisible: false,
      tickMarkFormatter: makeTickMarkFormatter(timeZone),
    },
  } as unknown as Parameters<ZonedTimeScaleBehavior["setOptions"]>[0]);
  const points = times.map((time) => ({
    time: behavior.convertHorzItemToInternal(time as never),
    timeWeight: 0,
    originalTime: time,
  })) as unknown as Mutable<TimeScalePoint>[];
  behavior.fillWeightsForPoints(points, 0);
  const mark = (index: number, weight: number): TickMark => ({
    index: index as TickMark["index"],
    time: points[index].time,
    weight: weight as TickMark["weight"],
    originalTime: times[index],
  });
  return { behavior, points, mark };
}

test("labels follow the chart zone, also after a runtime zone change", async () => {
  const times = [utc("2026-12-06T23:58:00"), utc("2026-12-06T23:59:00"), utc("2026-12-07T00:00:00")];
  const { behavior, points, mark } = await behaviorWithPoints(BANGKOK, times);
  assert.equal(points[2].timeWeight, HOUR1);
  const locale = { locale: "en-US" } as Parameters<ZonedTimeScaleBehavior["formatTickmark"]>[1];
  // A mark the library placed with its UTC day weight is still labelled as a time in UTC+7.
  assert.equal(behavior.formatTickmark(mark(2, DAY), locale), "07:00");

  behavior.setOptions({
    localization: { dateFormat: "dd MMM 'yy", locale: "en-US" },
    timeScale: { timeVisible: true, secondsVisible: false, tickMarkFormatter: makeTickMarkFormatter("UTC") },
  } as unknown as Parameters<ZonedTimeScaleBehavior["setOptions"]>[0]);
  assert.equal(behavior.setTimeZone("UTC"), true);
  assert.equal(points[2].timeWeight, DAY, "weights are refilled in place");
  // TradingView labels a day mark with the day alone.
  assert.equal(behavior.formatTickmark(mark(2, HOUR1), locale), "7");
  assert.equal(behavior.setTimeZone("UTC"), false);
});
