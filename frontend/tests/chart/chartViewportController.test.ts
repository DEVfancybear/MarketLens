import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { IChartApi, LogicalRange } from "lightweight-charts";
import { ChartViewportController } from "../../src/components/chart/chartViewportController";

function fakeChart(initial: LogicalRange = { from: 10, to: 40 } as LogicalRange) {
  let range: LogicalRange | null = initial;
  let handler: ((range: LogicalRange | null) => void) | null = null;
  let writes = 0;
  let resetCalls = 0;
  let animatedScrolls = 0;
  let priceScaleResetCalls = 0;
  let barSpacing = 8;
  const saved = { rightOffset: 8, barSpacing: 8, minBarSpacing: 1.5 };
  let optionWrites = 0;
  let position = 8;
  const timeScale = {
    options: () => ({ barSpacing, rightOffset: 10 }),
    scrollPosition: () => position,
    scrollToPosition: (next: number) => {
      writes += 1;
      position = next;
    },
    getVisibleLogicalRange: () => range,
    subscribeVisibleLogicalRangeChange: (next: typeof handler) => { handler = next; },
    unsubscribeVisibleLogicalRangeChange: () => { handler = null; },
    setVisibleLogicalRange: (next: LogicalRange) => {
      writes += 1;
      range = next;
      handler?.(next);
    },
    setVisibleRange: () => { writes += 1; },
    fitContent: () => {
      writes += 1;
      range = { from: 0, to: 100 } as LogicalRange;
      handler?.(range);
    },
    applyOptions: (options: { barSpacing?: number }) => {
      optionWrites++;
      Object.assign(saved, options);
      if (options.barSpacing != null) barSpacing = options.barSpacing;
    },
    resetTimeScale: () => { resetCalls += 1; barSpacing = saved.barSpacing; },
    scrollToRealTime: () => { animatedScrolls += 1; },
  };
  const chart = {
    options: () => ({ timeScale: saved, leftPriceScale: { visible: false } }),
    timeScale: () => timeScale,
    panes: () => [{ getHTMLElement: () => null }],
    priceScale: () => ({
      options: () => ({ autoScale: false }),
      setAutoScale: (enabled: boolean) => {
        if (enabled) priceScaleResetCalls += 1;
      },
    }),
  } as unknown as IChartApi;
  return {
    chart,
    emitUserRange(next: LogicalRange) {
      range = next;
      handler?.(next);
    },
    writes: () => writes,
    barSpacing: () => barSpacing,
    wheelZoom: (spacing: number) => { barSpacing = spacing; },
    optionWrites: () => optionWrites,
    position: () => position,
    resetCalls: () => resetCalls,
    animatedScrolls: () => animatedScrolls,
    priceScaleResetCalls: () => priceScaleResetCalls,
  };
}

test("viewport controller skips value-equal programmatic ranges", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);

  assert.equal(
    controller.setLogicalRange({ from: 10, to: 40 } as LogicalRange, "time-navigation"),
    false,
  );
  assert.equal(fake.writes(), 0);
  assert.equal(fake.priceScaleResetCalls(), 1);
  assert.equal(controller.snapshot().programmaticWrites, 0);
  assert.equal(controller.snapshot().cause, "time-navigation");
  controller.destroy();
});

test("date range owns paging through a passive fit until the next input", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  controller.setLogicalRange({ from: 1, to: 260 }, "date-range");
  fake.emitUserRange({ from: 0, to: 261 } as LogicalRange);
  assert.equal(controller.snapshot().cause, "date-range");
  assert.equal(fake.priceScaleResetCalls(), 1);
  controller.beginUserInteraction();
  assert.equal(controller.snapshot().cause, "user");
  controller.destroy();
});

test("time navigation restores price auto-scale for every viewport operation", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);

  controller.setLogicalRange({ from: 20, to: 50 } as LogicalRange, "time-navigation");
  controller.setTimeRange(
    { from: 1, to: 2 } as Parameters<ChartViewportController["setTimeRange"]>[0],
    "time-navigation",
  );
  controller.fitContent("time-navigation");

  assert.equal(fake.priceScaleResetCalls(), 3);
  controller.destroy();
});

test("history restores preserve a manually adjusted price scale", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);

  controller.setLogicalRange({ from: 20, to: 50 } as LogicalRange, "history-prepend");

  assert.equal(fake.priceScaleResetCalls(), 0);
  controller.destroy();
});

test("viewport controller attributes programmatic and user mutations", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);

  controller.setLogicalRange({ from: 20, to: 60 } as LogicalRange, "history-prepend");
  assert.equal(controller.snapshot().cause, "history-prepend");
  assert.equal(controller.snapshot().programmaticWrites, 1);

  controller.beginUserInteraction();
  fake.emitUserRange({ from: 21, to: 61 } as LogicalRange);
  assert.equal(controller.snapshot().cause, "user");
  assert.equal(controller.snapshot().programmaticWrites, 1);
  assert.equal(controller.snapshot().revision, 3);
  controller.destroy();
});

test("viewport controller drops a stale deferred range restore", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  const expectedRevision = controller.mutationToken();

  controller.setLogicalRange({ from: 80, to: 110 } as LogicalRange, "time-navigation");

  assert.equal(
    controller.setLogicalRangeIfRevision(
      { from: 10, to: 40 } as LogicalRange,
      "history-prepend",
      expectedRevision,
    ),
    false,
  );
  assert.equal(fake.writes(), 1);
  assert.equal(controller.snapshot().cause, "time-navigation");
  controller.destroy();
});

test("viewport controller applies a deferred range when its revision is current", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  const expectedRevision = controller.mutationToken();

  assert.equal(
    controller.setLogicalRangeIfRevision(
      { from: 20, to: 50 } as LogicalRange,
      "history-prepend",
      expectedRevision,
    ),
    true,
  );
  assert.equal(fake.writes(), 1);
  assert.equal(controller.snapshot().cause, "history-prepend");
  controller.destroy();
});

test("viewport reset is one controller transaction", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  controller.reset({ rightOffset: 8, barSpacing: 8, minBarSpacing: 1.5 });

  assert.equal(controller.snapshot().cause, "reset");
  assert.equal(controller.snapshot().programmaticWrites, 1);
  assert.equal(fake.resetCalls(), 1);
  assert.equal(
    fake.animatedScrolls(),
    0,
    "reset lands in one frame; a scrollToRealTime animation would end short of the offset",
  );
  assert.equal(fake.priceScaleResetCalls(), 1);
  controller.destroy();
});

test("starting user input invalidates a deferred market reset before range notification", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  const expectedRevision = controller.mutationToken();

  controller.beginUserInteraction();

  assert.equal(
    controller.resetIfRevision(
      { rightOffset: 8, barSpacing: 8, minBarSpacing: 1.5 },
      "market-change",
      expectedRevision,
    ),
    false,
  );
  assert.equal(fake.resetCalls(), 0);
  assert.equal(controller.snapshot().cause, "user");
  assert.equal(controller.mutationToken(), expectedRevision + 1);
  controller.destroy();
});

test("market changes use the same latest-price reset without masquerading as a user reset", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  controller.reset(
    { rightOffset: 8, barSpacing: 8, minBarSpacing: 1.5 },
    "market-change",
  );

  assert.equal(controller.snapshot().cause, "market-change");
  assert.equal(controller.snapshot().programmaticWrites, 1);
  assert.equal(fake.resetCalls(), 1);
  assert.equal(fake.animatedScrolls(), 0);
  controller.destroy();
});

const DEFAULTS = { rightOffset: 8, barSpacing: 8, minBarSpacing: 1.5 };

test("a switch resets scroll without a full layout unless stored zoom or defaults changed", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  controller.reset(DEFAULTS, "market-change");
  assert.equal(fake.optionWrites(), 0);
  fake.wheelZoom(3.5);
  controller.reset(DEFAULTS, "market-change");
  controller.reset(DEFAULTS, "market-change");
  assert.equal(fake.barSpacing(), 3.5);
  assert.equal(fake.optionWrites(), 1);
  controller.reset({ ...DEFAULTS, rightOffset: 12 }, "market-change");
  assert.equal(fake.optionWrites(), 2);
  controller.reset(DEFAULTS);
  assert.equal(fake.barSpacing(), 8);
  assert.equal(fake.resetCalls(), 5);
  controller.destroy();
});

test("an interval or symbol change keeps the zoom; Reset chart view restores it", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);

  controller.zoomBy(2);
  assert.equal(fake.barSpacing(), 16);
  controller.reset(DEFAULTS, "market-change");
  assert.equal(fake.barSpacing(), 16, "market change keeps the user's bar spacing");
  controller.reset(DEFAULTS);
  assert.equal(fake.barSpacing(), 8, "reset restores the default zoom");
  controller.destroy();
});

test("passive range notifications do not invalidate deferred viewport writes", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  const token = controller.mutationToken();

  fake.emitUserRange({ from: 12, to: 42 } as LogicalRange);
  assert.equal(controller.mutationToken(), token, "a data-driven range change is not a mutation");
  assert.equal(controller.scrollToPositionIfRevision(3, "history-prepend", token), true);
  assert.equal(fake.position(), 3);

  controller.beginUserInteraction();
  assert.equal(
    controller.scrollToPositionIfRevision(5, "history-prepend", token),
    false,
    "a real gesture makes the deferred restore stale",
  );
  assert.equal(fake.position(), 3);
  controller.destroy();
});

test("keyboard and button navigation scroll by bars from the current position", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);

  controller.scrollByBars(-10);
  assert.equal(fake.position(), -2);
  controller.scrollByBars(4);
  assert.equal(fake.position(), 2);
  controller.destroy();
});

// TradingView drops the active date-range highlight when the user pans or
// zooms, but not on a click without movement or a live bar shifting the range.
test("user intent fires for input-driven range changes and user writes only", () => {
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  let intents = 0;
  const unsubscribe = controller.subscribeUserIntent(() => { intents += 1; });

  fake.emitUserRange({ from: 11, to: 41 } as LogicalRange);
  assert.equal(intents, 0, "passive range change (live bar) is not user intent");

  controller.beginUserInteraction();
  assert.equal(intents, 0, "pointer down alone is not user intent");
  fake.emitUserRange({ from: 5, to: 35 } as LogicalRange);
  assert.equal(intents, 1, "a drag/wheel range change is user intent");

  controller.setLogicalRange({ from: 0, to: 20 } as LogicalRange, "time-navigation");
  assert.equal(intents, 1, "time navigation is programmatic");

  controller.zoomBy(1.2);
  assert.equal(intents, 2, "zoom hotkeys and buttons are user intent");

  unsubscribe();
  controller.zoomBy(1.2);
  assert.equal(intents, 2);
  controller.destroy();
});

// Lightweight Charts 5.2 removes a finished scroll animation without applying
// its end position, so "Scroll to the most recent bar" stopped bars short.
test("scroll to the most recent bar lands exactly on the default right offset", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const fake = fakeChart();
    const controller = new ChartViewportController(fake.chart);
    controller.scrollByBars(-300);
    assert.equal(controller.scrollToRealTime(), true);
    assert.equal(fake.animatedScrolls(), 1, "the scroll is still animated");
    mock.timers.tick(500);
    assert.equal(fake.position(), 10, "the end position is applied after the animation");
    controller.destroy();
  } finally {
    mock.timers.reset();
  }
});

test("user input during the realtime scroll animation cancels the landing", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const fake = fakeChart();
    const controller = new ChartViewportController(fake.chart);
    controller.scrollByBars(-300);
    controller.scrollToRealTime();
    controller.beginUserInteraction();
    mock.timers.tick(500);
    assert.equal(fake.position(), -292, "the user's new gesture is not overwritten");
    controller.destroy();
  } finally {
    mock.timers.reset();
  }
});


test("scrollToPosition writes even when the offset already reads the same", () => {
  // Lightweight Charts applies a logical range on its next paint: a range
  // queued for Replay bars must be superseded after the live data swap, even
  // though the applied right offset still reads the target value.
  const fake = fakeChart();
  const controller = new ChartViewportController(fake.chart);
  assert.equal(fake.position(), 8);
  assert.equal(controller.scrollToPosition(8, "replay-realign"), true);
  assert.equal(fake.writes(), 1);
  assert.equal(controller.snapshot().programmaticWrites, 1);
  assert.equal(controller.snapshot().cause, "replay-realign");
  controller.destroy();
});
