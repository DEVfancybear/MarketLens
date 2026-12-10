import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Time } from "lightweight-charts";
import { paintsWholeGuideLine, referenceExtensionFor } from "../../src/components/chart/referenceExtensionPrimitive";

const points = [
  { time: 100 as Time, value: 1 },
  { time: 200 as Time, value: 2 },
];

describe("referenceExtensionFor", () => {
  it("continues a drawing box past the last bar with its future extension", () => {
    const result = referenceExtensionFor(
      { type: "baselineFill", color: "#089981", baseValue: 0.5, futureExtension: { bars: 20, value: 2 } },
      points,
    );
    assert.ok(result);
    const [extension, span] = result;
    assert.equal(extension.kind, "future");
    assert.equal(span.lastTime, 200);
    if (extension.kind !== "future") return;
    assert.equal(extension.shape, "band");
    assert.equal(extension.fromValue, 2);
    assert.deepEqual(extension.future, { bars: 20, value: 2 });
    assert.equal(extension.baseValue, 0.5);
  });

  it("continues a drawing line to the pane edge for extend.right", () => {
    const result = referenceExtensionFor(
      { type: "line", color: "#2962ff", lineWidth: 1, futureExtension: { bars: 1, value: 3, toEdge: true } },
      points,
    );
    assert.equal(result?.[0].kind, "future");
    if (result?.[0].kind !== "future") return;
    assert.equal(result[0].shape, "line");
    assert.equal(result[0].future.toEdge, true);
  });

  it("paints hline guides as one stroke and leaves plots, fills and drawings to their series", () => {
    assert.equal(paintsWholeGuideLine({ type: "line", extendToVisibleRange: true }), true);
    assert.equal(paintsWholeGuideLine({ extendToVisibleRange: true }), true);
    assert.equal(paintsWholeGuideLine({ type: "baselineFill", extendToVisibleRange: true }), false);
    assert.equal(paintsWholeGuideLine({ type: "line" }), false);
    assert.equal(
      paintsWholeGuideLine({ type: "line", extendToVisibleRange: true, futureExtension: { bars: 1, value: 1 } }),
      false,
    );
  });

  it("keeps hline guides and skips series without an extension", () => {
    assert.equal(referenceExtensionFor({ type: "line", color: "#787b86", extendToVisibleRange: true }, points)?.[0].kind, "line");
    assert.equal(referenceExtensionFor({ type: "line", color: "#787b86" }, points), null);
    assert.equal(referenceExtensionFor({ type: "histogram", color: "#787b86", extendToVisibleRange: true }, points), null);
  });
});
