import assert from "node:assert/strict";
import test from "node:test";
import { closedBars, withFormingBar } from "../../src/services/formingBar";
import { indicatorCandleSignature } from "../../src/services/indicatorRuntimePolicy";
import { indicatorRuntimeRequestBlob } from "../../src/services/indicatorRuntimePayload";
import { candleTimesUnchanged, resolveIndicatorSeriesWrite } from "../../src/services/indicatorSeriesWritePlan";
import { projectIndicatorPoints, indicatorSeriesDataForCandles } from "../../src/services/indicatorSeriesProjection";
import { resolveRealtimeSeriesUpdatePlan } from "../../src/services/market-data/candleSeries";
import type { IndicatorSeries } from "../../src/types";

for (const count of [900, 5000]) {
  test(`M1 forming bar never reads closed rows again after warm-up (${count})`, async () => {
    let reads = 0;
    const observed = <T>(items: T[]) => new Proxy(items, {
      get(array, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key) && +key < count - 1) reads++;
        return Reflect.get(array, key, receiver);
      },
    });
    const base = observed(Array.from({ length: count }, (_, i) => ({
      time: 1700000000 + 60 * i, open: 10, high: 15, low: 9, close: 11, volume: 30,
    })));
    const data = observed(base.map(({ time, close }) => ({ time, value: close })));
    const project = (points: typeof data, candles: typeof base) => projectIndicatorPoints(
      indicatorSeriesDataForCandles({ data: points } as IndicatorSeries, candles),
    );
    let before = base;
    let projected = project(data, base);
    indicatorCandleSignature(base);
    indicatorRuntimeRequestBlob({}, base);
    reads = 0;
    for (let i = 1; i <= 100; i++) {
      const next = withFormingBar(before, { ...before[count - 1], close: 11 + i / 100 });
      assert.equal(closedBars(next), base);
      assert.equal(resolveRealtimeSeriesUpdatePlan(before, next, true), "update-latest");
      assert.ok(candleTimesUnchanged(base, next));
      indicatorCandleSignature(next);
      indicatorRuntimeRequestBlob({}, next);
      const points = withFormingBar(data, { ...data[count - 1], value: 11 + i / 200 });
      const updated = project(points, next);
      assert.deepEqual(resolveIndicatorSeriesWrite(projected, updated), { plan: "update-latest", from: count - 1 });
      projected = updated;
      before = next;
    }
    assert.equal(reads, 0);
    assert.equal(base.at(-1)?.close, 11);
    assert.equal(before.at(-1)?.close, 12);
    assert.equal(projected.at(-1)?.value, 11.5);
    assert.equal(indicatorCandleSignature(before), indicatorCandleSignature(Array.from(before)));
    assert.equal(await indicatorRuntimeRequestBlob({}, before).text(), JSON.stringify({ candles: before }));
    const correction = before.slice();
    correction[34] = { ...correction[34], close: 12 };
    assert.equal(resolveRealtimeSeriesUpdatePlan(before, correction, true), "replace");
    assert.notEqual(indicatorCandleSignature(before), indicatorCandleSignature(correction));
  });
}
