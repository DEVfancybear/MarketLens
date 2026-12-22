import assert from "node:assert/strict";
import test from "node:test";
import { isChartRemoved, removeChartAfterCurrentStack } from "../../src/components/chart/chartLifecycle";

test("chart removal waits until the active chart call stack has unwound", async () => {
  let removeCalls = 0;

  const chart = {
    remove: () => {
      removeCalls += 1;
      // What still paints during the removal must not read the chart either.
      assert.equal(isChartRemoved(chart), true);
    },
  };
  removeChartAfterCurrentStack(chart);

  assert.equal(removeCalls, 0);
  assert.equal(isChartRemoved(chart), false);
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  assert.equal(removeCalls, 1);
  assert.equal(isChartRemoved(chart), true);
});
