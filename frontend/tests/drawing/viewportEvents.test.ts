import assert from "node:assert/strict";
import { test } from "node:test";

import { subscribeChartViewportEvents } from "../../src/components/chart/chartViewportEvents";
import { watchPriceScales } from "../../src/components/chart/priceScaleEvents";

class FakeTimeScale {
  range?: () => void;
  size?: () => void;
  subscribeVisibleLogicalRangeChange(callback: () => void) {
    this.range = callback;
  }
  unsubscribeVisibleLogicalRangeChange(callback: () => void) {
    if (this.range === callback) this.range = undefined;
  }
  subscribeSizeChange(callback: () => void) {
    this.size = callback;
  }
  unsubscribeSizeChange(callback: () => void) {
    if (this.size === callback) this.size = undefined;
  }
}

class FakePointerEvent extends Event {
  constructor(type: string, readonly buttons: number) {
    super(type);
  }
}

test("shared viewport contract observes range, size, wheel, and active pointers", () => {
  const root = new EventTarget();
  const timeScale = new FakeTimeScale();
  const sources: string[] = [];
  const chartElement = { parentElement: root };
  const chart = {
    timeScale: () => timeScale,
    chartElement: () => chartElement,
  };

  const unsubscribe = subscribeChartViewportEvents(
    chart as never,
    (source) => sources.push(source),
  );

  timeScale.range?.();
  timeScale.size?.();
  root.dispatchEvent(new Event("wheel"));
  root.dispatchEvent(new FakePointerEvent("pointermove", 0));
  root.dispatchEvent(new FakePointerEvent("pointermove", 1));

  assert.deepEqual(sources, ["range", "size", "input", "input"]);

  unsubscribe();
  timeScale.range?.();
  timeScale.size?.();
  root.dispatchEvent(new Event("wheel"));
  assert.deepEqual(sources, ["range", "size", "input", "input"]);
});

class FakePane {
  height = 400;
  range: { from: number; to: number } | null = { from: 100, to: 110 };
  mode = 0;
  watcher?: { updateAllViews(): void };
  attached = 0;
  getHeight() { return this.height; }
  priceScale(id: string) {
    return {
      getVisibleRange: () => id === "right" ? this.range : null,
      options: () => ({ mode: id === "right" ? this.mode : 0, invertScale: false }),
    };
  }
  attachPrimitive(primitive: { updateAllViews(): void }) {
    this.watcher = primitive;
    this.attached += 1;
  }
}

test("a price scale that moves without input is reported once per paint, for any pane", async () => {
  const panes = [new FakePane(), new FakePane()];
  const root = new EventTarget();
  const timeScale = new FakeTimeScale();
  const chart = {
    timeScale: () => timeScale,
    chartElement: () => ({ parentElement: root }),
    panes: () => panes,
  } as never;
  /** The chart updates the primitives of every pane in a paint, then the frame's microtasks run. */
  const paint = async () => {
    for (const pane of panes) pane.watcher?.updateAllViews();
    await Promise.resolve();
  };
  const sources: string[] = [];
  watchPriceScales(chart);
  const unsubscribe = subscribeChartViewportEvents(chart, (source) => sources.push(source));
  await paint();
  sources.length = 0;

  await paint();
  assert.deepEqual(sources, [], "a paint on the same scales is silent");

  panes[0].range = { from: 100, to: 118 };
  panes[1].range = { from: 0, to: 80 };
  await paint();
  assert.deepEqual(sources, ["scale"], "two panes that move in one paint are one event");

  panes[1].mode = 1;
  await paint();
  panes[1].height = 200;
  await paint();
  assert.equal(sources.length, 3, "mode and height place prices too");

  const added = new FakePane();
  panes.push(added);
  watchPriceScales(chart);
  assert.deepEqual(panes.map((pane) => pane.attached), [1, 1, 1], "only the new pane gets a watcher");
  await paint();
  assert.equal(sources.length, 4);

  unsubscribe();
  panes[0].range = { from: 90, to: 118 };
  await paint();
  assert.equal(sources.length, 4);
});
