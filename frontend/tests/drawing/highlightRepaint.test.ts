import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing } from "../../src/types/drawing";
import { createRenderLoop, type RenderLoop } from "../../src/components/chart/drawing/renderer/CanvasRenderer";
import { hitTest } from "../../src/components/chart/drawing/hittest/HitTestEngine";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";

class FakeContext {
  images: string[] = [];
  lineWidth = 1;
  setTransform(): void {}
  clearRect(): void {}
  setLineDash(): void {}
  save(): void {}
  restore(): void {}
  beginPath(): void {}
  rect(): void {}
  clip(): void {}
  arc(): void {}
  fill(): void {}
  stroke(): void {}
  drawImage(image: CanvasImageSource): void {
    this.images.push((image as unknown as FakeCanvas).name);
  }
}

class FakeCanvas {
  width = 0;
  height = 0;
  readonly context = new FakeContext();
  constructor(readonly name: string, readonly ownerDocument: Document) {}
  getContext() { return this.context as unknown as CanvasRenderingContext2D; }
  getBoundingClientRect() {
    return { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, toJSON: () => ({}) } as DOMRect;
  }
}

const rectangle = (id: string, index: number): Drawing => ({
  id, tool: "rectangle", color: "#2962ff", lineWidth: 1.5, visible: true, zIndex: index,
  points: [{ time: 10 + index * 15, price: 10 }, { time: 20 + index * 15, price: 30 }],
});

/** A render loop over fake canvases; `frame()` runs the scheduled paint. */
function scene(count: number, run: (scene: {
  state: { drawings: Drawing[]; hoveredId: string | null; selectedDrawingId: string | null; offset: number };
  loop: RenderLoop;
  canvas: FakeCanvas;
  layers: FakeCanvas[];
  /** Paints and returns the drawings painted one by one in that frame. */
  frame: (force?: boolean) => string[];
}) => void) {
  const adapter = getTool("rectangle");
  assert.ok(adapter);
  const originalRender = adapter.render;
  const names = ["window", "requestAnimationFrame", "cancelAnimationFrame"] as const;
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  let pending: FrameRequestCallback | null = null;
  const values = [
    { devicePixelRatio: 1 },
    (callback: FrameRequestCallback) => { pending = callback; return 1; },
    () => { pending = null; },
  ];
  names.forEach((name, index) => Object.defineProperty(globalThis, name, {
    configurable: true, writable: true, value: values[index],
  }));
  let painted: string[] = [];
  adapter.render = (_context, drawing) => { painted.push(drawing.id); };
  const layers: FakeCanvas[] = [];
  let ownerDocument: Document;
  ownerDocument = {
    createElement: () => {
      const layer = new FakeCanvas(`layer-${layers.length}`, ownerDocument);
      layers.push(layer);
      return layer as unknown as HTMLCanvasElement;
    },
  } as unknown as Document;
  const canvas = new FakeCanvas("main", ownerDocument);
  const state = {
    drawings: Array.from({ length: count }, (_, index) => rectangle(`d${index}`, index)),
    hoveredId: null as string | null,
    selectedDrawingId: null as string | null,
    offset: 0,
  };
  let loop: RenderLoop | null = null;
  try {
    loop = createRenderLoop({
      canvasRef: { current: canvas as unknown as HTMLCanvasElement },
      toX: (time) => time + state.offset,
      toY: (price) => price,
      viewportSignature: () => String(state.offset),
      getData: () => ({
        drawings: state.drawings,
        drawingsHidden: false,
        selectedDrawingId: state.selectedDrawingId,
        selectedDrawingIds: new Set(state.selectedDrawingId ? [state.selectedDrawingId] : []),
        drawColor: "#2962ff",
        activeTool: "crosshair",
        machine: null,
        chartReady: true,
        livePoints: null,
        draggingId: null,
        hoveredId: state.hoveredId,
        barIntervalSeconds: 60,
      }),
    });
    const frame = (force?: boolean) => {
      painted = [];
      canvas.context.images = [];
      loop!.markDirty(force);
      const callback = pending;
      assert.ok(callback, "a frame should be scheduled");
      pending = null;
      callback(performance.now());
      return painted;
    };
    run({ state, loop, canvas, layers, frame });
  } finally {
    loop?.destroy();
    adapter.render = originalRender;
    names.forEach((name, index) => {
      const descriptor = previous[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
}

test("moving the highlight copies the still drawings instead of painting them again", () => {
  scene(8, ({ state, canvas, layers, frame }) => {
    assert.equal(frame().length, 8);
    state.hoveredId = "d1";
    assert.ok(frame().length >= 8, "the first highlight paints the layer");
    assert.equal(layers.length, 1);
    assert.deepEqual(canvas.context.images, ["layer-0"]);
    for (const id of ["d2", "d5", null, "d1"]) {
      state.hoveredId = id;
      const repainted = frame();
      assert.ok(repainted.every((name) => name === id), `only the highlighted drawing may be painted, got ${repainted}`);
      assert.deepEqual(canvas.context.images, ["layer-0"]);
    }
    assert.equal(layers.length, 1);
  });
});

test("any other change paints the scene again", () => {
  scene(8, ({ state, canvas, frame }) => {
    const highlight = (id: string) => {
      state.hoveredId = id;
      return frame();
    };
    frame();
    highlight("d1");
    assert.deepEqual(highlight("d2").filter((id) => id !== "d2"), []);

    state.offset = 5;
    assert.ok(highlight("d3").includes("d0"), "a pan moves every drawing");
    assert.deepEqual(canvas.context.images, []);

    highlight("d1");
    state.drawings = state.drawings.map((drawing) => drawing.id === "d0" ? { ...drawing, color: "#f23645" } : drawing);
    assert.ok(highlight("d2").includes("d0"), "an edit must show");
    assert.deepEqual(canvas.context.images, []);

    highlight("d1");
    state.selectedDrawingId = "d0";
    assert.ok(highlight("d2").includes("d0"), "a selection must show");

    highlight("d1");
    state.hoveredId = "d2";
    assert.ok(frame(true).includes("d0"), "a forced paint reads the market again");
    assert.deepEqual(canvas.context.images, []);
  });
});

test("a few drawings are painted directly, without a layer", () => {
  scene(3, ({ state, layers, frame }) => {
    frame();
    for (const id of ["d0", "d1", "d2"]) {
      state.hoveredId = id;
      assert.ok(frame().length >= 3);
    }
    assert.equal(layers.length, 0);
  });
});

test("hover hit tests share the boxes of one painted scene", () => {
  scene(2, ({ state, loop, frame }) => {
    const adapter = getTool("rectangle");
    assert.ok(adapter);
    const originalBox = adapter.boundingBox;
    let boxes = 0;
    adapter.boundingBox = (...args) => { boxes += 1; return originalBox(...args); };
    const probe = (x: number) => hitTest(
      state.drawings, { time: x - state.offset, price: 10 }, (time) => time + state.offset, (price) => price, { bounds: loop.hitBounds() },
    )?.drawing.id;
    try {
      // Far enough apart for the pointer radius to reach only one of them.
      state.drawings = [rectangle("d0", 0), rectangle("d1", 4)];
      frame();
      boxes = 0;
      assert.equal(probe(15), "d0");
      assert.equal(probe(75), "d1");
      probe(16);
      assert.equal(boxes, 2, "one box per drawing until the scene changes");

      state.hoveredId = "d1";
      frame();
      boxes = 0;
      probe(75);
      assert.equal(boxes, 0, "a highlight moves nothing");

      state.offset = 100;
      assert.equal(probe(115), "d0", "the boxes follow a pan even before its paint");
      assert.notEqual(probe(15), "d0");

      frame();
      state.drawings = [{ ...state.drawings[0], points: [{ time: 130, price: 10 }, { time: 140, price: 30 }] }, state.drawings[1]];
      assert.equal(probe(235), "d0", "an edited drawing gets its own box");
    } finally {
      adapter.boundingBox = originalBox;
    }
  });
});
