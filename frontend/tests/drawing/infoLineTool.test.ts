import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import type { Projector } from "../../src/components/chart/drawing/drawingRenderer";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import "../../src/components/chart/drawing/tools/plugins/LineFamilyTools";

const fixture: Drawing = {
  id: "info-line-fixture",
  tool: "infoLine",
  color: "#2962ff",
  lineWidth: 2,
  points: [
    { time: 0, price: 1.1 },
    { time: 900, price: 1.101 },
  ],
};

const toX = (time: number) => time / 15;
const toY = (price: number) => (price - 1) * 1_000;

function recordingContext() {
  const methodCalls: string[] = [];
  const renderedText: string[] = [];
  const canvasCalls: Array<{ method: string; args: unknown[] }> = [];
  const propertyWrites: Array<{ property: string; value: unknown }> = [];
  const target: Record<string, unknown> = {
    canvas: { width: 800, height: 600 },
    measureText: (text: string) => ({
      width: text.length * 7,
      actualBoundingBoxAscent: 9,
      actualBoundingBoxDescent: 3,
    }),
    fillText: (text: string) => {
      methodCalls.push("fillText");
      renderedText.push(text);
      canvasCalls.push({ method: "fillText", args: [text] });
    },
  };
  const context = new Proxy(target, {
    get(object, property) {
      if (property in object) return object[property as string];
      return (...args: unknown[]) => {
        methodCalls.push(String(property));
        canvasCalls.push({ method: String(property), args });
      };
    },
    set(object, property, value) {
      object[property as string] = value;
      propertyWrites.push({ property: String(property), value });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, methodCalls, renderedText, canvasCalls, propertyWrites };
}

function projector(barIntervalSeconds: number, width = 800, height = 600): Projector {
  return {
    toX,
    toY,
    width,
    height,
    barIntervalSeconds,
  };
}

test("Info Line shows TradingView's three-row stats panel by default", () => {
  const adapter = getTool("infoLine");
  assert.ok(adapter);

  const fiveMinute = recordingContext();
  adapter.render(fiveMinute.context, fixture, projector(300), false);
  assert.ok(fiveMinute.methodCalls.includes("stroke"));
  // Without market precision the price uses the host's decimal separator.
  const price = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(0.001);
  assert.deepEqual(
    fiveMinute.renderedText,
    [`${price} (0.09%), 10.0`, "3 bars (15m), distance: 60 px", "-1.0°"],
    "price change, bars + duration + distance, and angle rows",
  );

  const oneMinute = recordingContext();
  adapter.render(oneMinute.context, fixture, projector(60), false);
  assert.ok(
    oneMinute.renderedText.some((row) => row.startsWith("15 bars (15m)")),
    `expected a 15-bar row, received ${JSON.stringify(oneMinute.renderedText)}`,
  );
});

test("Info Line panel is a grey card centred below the segment midpoint", () => {
  const adapter = getTool("infoLine");
  assert.ok(adapter);

  const recording = recordingContext();
  adapter.render(recording.context, fixture, projector(300), false);
  const firstPanelArc = recording.canvasCalls.find(({ method }) => method === "arcTo");
  assert.ok(firstPanelArc);
  const [, top, , bottom, radius] = firstPanelArc.args as number[];
  assert.equal(Math.round(bottom - top), 3 * 26 + 16);
  assert.equal(radius, 4);
  const midY = (toY(fixture.points[0].price)! + toY(fixture.points[1].price)!) / 2;
  assert.ok(top > midY, `panel must sit below the midpoint, top=${top} mid=${midY}`);
  assert.ok(
    recording.propertyWrites.some(
      ({ property, value }) => property === "fillStyle" && value === "rgba(72, 72, 72, 0.9)",
    ),
  );
});

test("Info Line panel stays inside compact chart panes and ellipsizes long rows", () => {
  const adapter = getTool("infoLine");
  assert.ok(adapter);

  const recording = recordingContext();
  adapter.render(recording.context, fixture, projector(60, 180, 80), false);
  const firstPanelArc = recording.canvasCalls.find(({ method }) => method === "arcTo");
  assert.ok(firstPanelArc);
  const [right] = firstPanelArc.args as number[];
  assert.ok(right <= 174, `panel crossed the pane edge: right=${right}`);
  assert.ok(
    recording.renderedText.some((row) => row.endsWith("...")),
    `expected a compact ellipsis, received ${JSON.stringify(recording.renderedText)}`,
  );
});

test("Info Line exposes matching segment hits, anchors, and finite culling bounds", () => {
  const adapter = getTool("infoLine");
  assert.ok(adapter);

  const x1 = toX(fixture.points[0].time);
  const y1 = toY(fixture.points[0].price);
  const x2 = toX(fixture.points[1].time);
  const y2 = toY(fixture.points[1].price);
  const bodyHits = adapter.hitTest(
    fixture,
    (x1 + x2) / 2,
    (y1 + y2) / 2,
    toX,
    toY,
  );
  assert.ok(bodyHits.some((hit) => hit.target === "body"));

  const anchorHits = adapter.hitTest(fixture, x1, y1, toX, toY);
  assert.ok(
    anchorHits.some((hit) => hit.target === "p1" && hit.anchorIndex === 0),
  );
  assert.deepEqual(
    adapter.getAnchors(fixture, toX, toY).map(({ index, target }) => ({
      index,
      target,
    })),
    [
      { index: 0, target: "p1" },
      { index: 1, target: "p2" },
    ],
  );

  const bounds = adapter.boundingBox(fixture, toX, toY);
  assert.ok(bounds);
  assert.ok(
    [bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite),
  );
  assert.ok(bounds.x <= x1 && bounds.y <= Math.min(y1, y2));
  assert.ok(bounds.x + bounds.w >= x2);
  assert.ok(bounds.y + bounds.h >= Math.max(y1, y2));
});
