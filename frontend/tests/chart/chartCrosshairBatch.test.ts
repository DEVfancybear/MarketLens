import assert from "node:assert/strict";
import test from "node:test";
import type { IChartApi } from "lightweight-charts";
import { holdCrosshairDuringWrites, trackChartPointer } from "../../src/components/chart/chartCrosshairBatch";

class FakeMouseEvent extends Event {
  clientX: number;
  clientY: number;
  constructor(type: string, init: MouseEventInit) {
    super(type, init);
    this.clientX = init.clientX ?? 0;
    this.clientY = init.clientY ?? 0;
  }
}

function setup() {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.MouseEvent ??= FakeMouseEvent;
  globals.window ??= globalThis;
  const element = new EventTarget();
  const pane = Object.assign(new EventTarget(), { isConnected: true });
  const moves: Array<{ x: number; y: number }> = [];
  pane.addEventListener("mousemove", (event) => {
    const mouse = event as MouseEvent;
    moves.push({ x: mouse.clientX, y: mouse.clientY });
  });
  let cleared = 0;
  const chart = { clearCrosshairPosition: () => { cleared += 1; } } as unknown as IChartApi;
  const untrack = trackChartPointer(chart, element as unknown as HTMLElement);
  const rest = (x: number, y: number, init: Partial<PointerEvent> = {}, type = "pointermove") => {
    const event = Object.assign(new Event(type), {
      pointerType: "mouse", buttons: 0, clientX: x, clientY: y, screenX: x, screenY: y, ...init,
    });
    Object.defineProperty(event, "isTrusted", { value: true });
    Object.defineProperty(event, "target", { value: pane });
    element.dispatchEvent(event);
  };
  return { chart, element, moves, cleared: () => cleared, rest, untrack };
}

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

test("many writes in one task clear the crosshair once and put it back once", async () => {
  const { chart, moves, cleared, rest, untrack } = setup();
  rest(120, 80);
  holdCrosshairDuringWrites(chart);
  holdCrosshairDuringWrites(chart);
  holdCrosshairDuringWrites(chart);
  assert.equal(cleared(), 1);
  assert.deepEqual(moves, []);
  await flush();
  assert.deepEqual(moves, [{ x: 120, y: 80 }]);
  untrack();
});

test("without a resting mouse nothing is held", async () => {
  const { chart, moves, cleared, element, rest, untrack } = setup();
  holdCrosshairDuringWrites(chart);
  rest(10, 10, { pointerType: "touch" });
  holdCrosshairDuringWrites(chart);
  rest(10, 10, { buttons: 1 });
  holdCrosshairDuringWrites(chart);
  rest(10, 10);
  element.dispatchEvent(new Event("pointerleave"));
  holdCrosshairDuringWrites(chart);
  await flush();
  assert.equal(cleared(), 0);
  assert.deepEqual(moves, []);
  untrack();
});

test("a real move during the commit wins over the restore", async () => {
  const { chart, moves, rest, untrack } = setup();
  rest(50, 50);
  holdCrosshairDuringWrites(chart);
  rest(60, 50);
  await flush();
  assert.deepEqual(moves, []);
  untrack();
});

test("a click leaves the mouse resting where it was released", async () => {
  const { chart, moves, element, rest, untrack } = setup();
  rest(30, 40);
  element.dispatchEvent(new Event("pointerdown"));
  holdCrosshairDuringWrites(chart);
  await flush();
  assert.deepEqual(moves, [], "pressed: a drag owns the crosshair");
  rest(31, 40, {}, "pointerup");
  holdCrosshairDuringWrites(chart);
  await flush();
  assert.deepEqual(moves, [{ x: 31, y: 40 }]);
  untrack();
});
