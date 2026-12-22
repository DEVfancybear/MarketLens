import assert from "node:assert/strict";
import { test } from "node:test";

import type { Drawing, DrawingTool } from "../../src/types/drawing";
import { DEFAULT_ELLIOTT_DEGREE, ELLIOTT_DEGREES } from "../../src/types/patternTools";
import { getDrawingToolManifestEntry } from "../../src/types/drawingToolManifest";
import { decodeDrawing, encodeDrawing } from "../../src/components/chart/drawing/persistence/drawingCodec";
import { getDrawingSettingsSchema } from "../../src/components/chart/drawing/settings/drawingSettingsSchema";
import { resolveDrawingCreationDefaults } from "../../src/components/chart/drawing/settings/drawingToolPreferences";
import { CreationSession } from "../../src/components/chart/drawing/interaction/CreationSession";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { repetitionRange } from "../../src/components/chart/drawing/tools/plugins/repeatingGeometry";
import "../../src/components/chart/drawing/tools/plugins/LabeledPatternTools";
import "../../src/components/chart/drawing/tools/plugins/TimeCyclesTool";
import "../../src/components/chart/drawing/tools/plugins/TimeProjectionTools";

/**
 * Every expected number was read from TradingView's canvas calls (charting
 * library, factory defaults, 2026-12-22) for these seven screen points. Time
 * and price are the pixels themselves here.
 */
const POINTS: readonly (readonly [number, number])[] = [
  [153, 419.47], [249, 199.75], [339, 329.58], [471, 149.81], [603, 379.52], [699, 249.68], [801, 449.43],
];
const identity = (value: number) => value;
const projector = { toX: identity, toY: identity, width: 1291, height: 791 };

function drawing(tool: DrawingTool, patch: Partial<Drawing> = {}): Drawing {
  const definition = getDrawingToolManifestEntry(tool);
  return {
    ...resolveDrawingCreationDefaults(tool, undefined, "#000000"),
    id: tool,
    tool,
    points: POINTS.slice(0, definition.maxPoints ?? definition.minPoints).map(([time, price]) => ({ time, price })),
    ...patch,
  } as Drawing;
}

interface Path { ops: string; color: string; width: number; dash: number[]; cap: string; alpha: number }
interface Recording {
  strokes: Path[];
  fills: Path[];
  boxes: number[][];
  texts: { text: string; x: number; y: number; font: string; color: string }[];
  handles: number[][];
}

const r1 = (value: number) => Math.round(value * 10) / 10;

/** A canvas that keeps strokes, fills, label boxes, texts and handles. */
function record(paint: (g: CanvasRenderingContext2D) => void): Recording {
  const out: Recording = { strokes: [], fills: [], boxes: [], texts: [], handles: [] };
  let state: Record<string, unknown> = {
    strokeStyle: "#000", fillStyle: "#000", lineWidth: 1, lineCap: "butt", globalAlpha: 1, font: "", dash: [],
  };
  const stack: Record<string, unknown>[] = [];
  let ops: string[] = [];
  let box: number[] | null = null;
  let circle: number[] | null = null;
  const path = (color: unknown): Path => ({
    ops: ops.join(" "), color: String(color), width: Number(state.lineWidth),
    dash: [...(state.dash as number[])], cap: String(state.lineCap), alpha: Number(state.globalAlpha),
  });
  const api: Record<string, unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => { state = stack.pop() ?? state; },
    beginPath: () => { ops = []; box = null; circle = null; },
    moveTo: (x: number, y: number) => ops.push(`M${r1(x)},${r1(y)}`),
    lineTo: (x: number, y: number) => ops.push(`L${r1(x)},${r1(y)}`),
    closePath: () => ops.push("Z"),
    arc: (x: number, y: number, radius: number) => { circle = [r1(x), r1(y), radius]; ops.push(`A${r1(x)},${r1(y)},${r1(radius)}`); },
    roundRect: (...values: number[]) => { box = values; },
    setLineDash: (dash: number[]) => { state.dash = dash; },
    measureText: (text: string) => ({ width: text.length * 8 }),
    fillText: (text: string, x: number, y: number) =>
      out.texts.push({ text, x: r1(x), y: r1(y), font: String(state.font), color: String(state.fillStyle) }),
    stroke: () => {
      if (circle && ops.length === 1 && String(state.strokeStyle).toLowerCase() === "#2962ff" && Number(state.lineWidth) === 2) {
        out.handles.push(circle);
      } else out.strokes.push(path(state.strokeStyle));
    },
    fill: () => {
      if (box) out.boxes.push(box);
      else if (!(circle && ops.length === 1)) out.fills.push(path(state.fillStyle));
    },
  };
  paint(new Proxy(api, {
    get: (target, key) => key in target ? target[key as string] : state[key as string],
    set: (_target, key, value) => { state[key as string] = value; return true; },
  }) as unknown as CanvasRenderingContext2D);
  return out;
}

function render(target: Drawing, selected = false): Recording {
  return record((g) => {
    g.strokeStyle = target.color;
    g.lineWidth = target.lineWidth;
    getTool(target.tool)!.render(g, target, projector, selected);
  });
}

const hitsBody = (target: Drawing, x: number, y: number) =>
  getTool(target.tool)!.hitTest(target, x, y, identity, identity).some((hit) => hit.target === "body");
const textAt = ({ texts }: Recording) => texts.map(({ text, x, y }) => `${text}@${x},${y}`);

test("factory defaults are TradingView's", () => {
  const style = (tool: DrawingTool) => {
    const { color, lineWidth, fillColor, opacity, channelBackground, textColor } = drawing(tool);
    return { color, lineWidth, fillColor, opacity, channelBackground, textColor };
  };
  const filled = (color: string) => ({ color, lineWidth: 2, fillColor: color, opacity: 0.15, channelBackground: true, textColor: "#ffffff" });
  const plain = (color: string, textColor?: string) =>
    ({ color, lineWidth: 2, fillColor: undefined, opacity: undefined, channelBackground: undefined, textColor });
  assert.deepEqual(style("xabcdPattern"), filled("#2962ff"));
  assert.deepEqual(style("headShouldersPattern"), filled("#089981"));
  assert.deepEqual(style("trianglePattern"), filled("#673ab7"));
  assert.deepEqual(style("abcdPattern"), plain("#089981", "#ffffff"));
  assert.deepEqual(style("threeDrivesPattern"), plain("#673ab7", "#ffffff"));
  assert.deepEqual(style("elliottImpulse"), plain("#3d85c6"));
  assert.deepEqual(style("elliottCorrection"), plain("#3d85c6"));
  assert.deepEqual(style("elliottTriangle"), plain("#ff9800"));
  assert.deepEqual(style("elliottDoubleCombo"), plain("#6aa84f"));
  assert.deepEqual(style("elliottTripleCombo"), plain("#6aa84f"));
  assert.deepEqual(style("cyclicLines"), plain("#80ccdb"));
  assert.deepEqual(style("timeCycles"), { ...plain("#159980"), fillColor: "#6aa84f", opacity: 0.5, channelBackground: true });
});

test("XABCD: two triangles, four 1px dotted connectors with price ratios, boxed names", () => {
  const scene = render(drawing("xabcdPattern"));
  assert.deepEqual(scene.fills.map(({ ops, alpha }) => [ops, alpha]), [
    ["M153,419.5 L249,199.8 L339,329.6 Z", 0.15],
    ["M339,329.6 L471,149.8 L603,379.5 Z", 0.15],
  ]);
  const [legs, ...connectors] = scene.strokes;
  assert.deepEqual([legs.ops.split(" ").length, legs.width, legs.dash, legs.cap], [5, 2, [], "round"]);
  assert.deepEqual(connectors.map(({ ops, width, dash, cap }) => [ops, width, dash, cap]), [
    ["M153,419.5 L339,329.6", 1, [1, 3], "butt"],
    ["M249,199.8 L471,149.8", 1, [1, 3], "butt"],
    ["M339,329.6 L603,379.5", 1, [1, 3], "butt"],
    ["M153,419.5 L603,379.5", 1, [1, 3], "butt"],
  ]);
  assert.deepEqual(scene.texts.map(({ text }) => text), ["0.591", "1.385", "1.278", "0.818", "X", "A", "B", "C", "D"]);
  assert.ok(scene.texts.every(({ color }) => color === "#ffffff"));
});

test("a name's box hangs 5px off its point, outside the turn, whatever the line width", () => {
  const scene = render(drawing("abcdPattern", { lineWidth: 1 }));
  // Boxes after the two ratios: A below its point, B above.
  assert.deepEqual(scene.boxes[2], [145, 424, 16, 20, 4]);
  assert.deepEqual(scene.boxes[3], [241, 175, 16, 20, 4]);
  assert.deepEqual(textAt(scene).slice(2, 4), ["A@153,435", "B@249,186"]);
  assert.deepEqual(scene.strokes[1].dash, [1, 3]);
  assert.deepEqual(render(drawing("abcdPattern", { lineWidth: 4 })).boxes[2], [145, 424, 16, 20, 4]);
  // Height = round(font size * 5 / 3).
  assert.equal(render(drawing("abcdPattern", { fontSize: 16 })).boxes[2][3], 27);
  assert.equal(render(drawing("abcdPattern", { fontSize: 28 })).boxes[2][3], 47);
});

test("Three drives: two-decimal ratios, no names", () => {
  const scene = render(drawing("threeDrivesPattern", { fontSize: 16 }));
  assert.deepEqual(textAt(scene), ["1.38@360,175", "0.57@585,200"]);
  assert.deepEqual(scene.strokes.slice(1).map(({ ops, dash }) => [ops, dash]), [
    ["M249,199.8 L471,149.8", [2, 6]],
    ["M471,149.8 L699,249.7", [2, 6]],
  ]);
});

test("Head and shoulders: the neckline is cut by the outer legs and closes three fills", () => {
  const scene = render(drawing("headShouldersPattern"));
  assert.deepEqual([scene.strokes[1].ops, scene.strokes[1].dash], ["M203.5,303.9 L782.7,413.5", [2, 6]]);
  assert.deepEqual(scene.fills.map(({ ops }) => ops), [
    "M339,329.6 L471,149.8 L603,379.5 Z",
    "M203.5,303.9 L249,199.8 L339,329.6 Z",
    "M603,379.5 L699,249.7 L782.7,413.5 Z",
  ]);
  assert.deepEqual(scene.texts.map(({ text }) => text), ["Left Shoulder", "Head", "Right Shoulder"]);

  // The last leg stops above the neckline: it runs on to the pane edge and
  // the right shoulder stays empty.
  const open = drawing("headShouldersPattern");
  open.points[6] = { time: 760, price: 280 };
  const openScene = render(open);
  assert.equal(openScene.fills.length, 2);
  const [, end] = openScene.strokes[1].ops.split(" ");
  assert.ok(Number(end.slice(1).split(",")[0]) > projector.width);
});

test("Triangle: both lines run to their apex and close at the far side", () => {
  const scene = render(drawing("trianglePattern", { lineWidth: 3 }));
  assert.deepEqual(scene.fills.map(({ ops }) => ops), ["M153,419.5 L153,221.3 L920,48.8 Z"]);
  assert.ok(scene.strokes.slice(1).every(({ dash }) => dash.join() === "3,9"));

  // Exactly parallel lines never meet: the legs and names stay.
  const parallel = drawing("trianglePattern", {
    points: [{ time: 100, price: 300 }, { time: 200, price: 100 }, { time: 300, price: 320 }, { time: 400, price: 120 }],
  });
  assert.equal(render(parallel).fills.length, 0);
  assert.equal(render(parallel).texts.length, 4);
});

test("a flat base leg has no ratio instead of NaN or Infinity", () => {
  const flat = drawing("abcdPattern");
  flat.points = [100, 100, 200, 400].map((price, index) => ({ time: 100 * (index + 1), price }));
  // A-C divides by the flat leg A-B; B-D still has its ratio.
  assert.deepEqual(render(flat).texts.map(({ text }) => text), ["2", "A", "B", "C", "D"]);
});

test("Elliott names alternate sides and sit radius + 10 from the point", () => {
  assert.deepEqual(textAt(render(drawing("elliottImpulse"))), [
    "(1)@249.5,180.4", "(2)@339.5,352.4", "(3)@471.5,130.4", "(4)@603.5,402.4", "(5)@699.5,230.4",
  ]);
  assert.deepEqual(textAt(render(drawing("elliottTripleCombo"), true)), [
    "(0)@153.5,441.4", "(W)@249.5,180.4", "(X)@339.5,352.4", "(Y)@471.5,130.4", "(X)@603.5,402.4", "(Z)@699.5,230.4",
  ]);
});

test("Elliott degree picks numerals, decoration and size", () => {
  const labels = (degree: number) => render(drawing("elliottImpulse", { elliottDegree: degree }), true);
  assert.equal(ELLIOTT_DEGREES[DEFAULT_ELLIOTT_DEGREE], "Intermediate");
  assert.deepEqual(textAt(labels(0)), ["0@153.5,448.7", "1@249.5,173.7", "2@339.5,359.7", "3@471.5,123.7", "4@603.5,409.7", "5@699.5,223.7"]);
  assert.deepEqual(textAt(labels(4)), ["(0)@153.5,444.5", "(I)@249.5,177.5", "(II)@339.5,355.5", "(III)@471.5,127.5", "(IV)@603.5,405.5", "(V)@699.5,227.5"]);
  assert.deepEqual(textAt(labels(9)), ["0@153.5,441.3", "i@249.5,180.3", "ii@339.5,352.3", "iii@471.5,130.3", "iv@603.5,402.3", "v@699.5,230.3"]);
  assert.match(labels(0).texts[0].font, /bold 24px/);
  // Circles only on every first degree of a tier.
  assert.equal(labels(0).strokes.filter(({ ops }) => ops.startsWith("A")).length, 6);
  assert.equal(labels(4).strokes.filter(({ ops }) => ops.startsWith("A")).length, 0);
  assert.deepEqual(render(drawing("elliottCorrection", { elliottDegree: 10 })).texts.map(({ text }) => text), ["(a)", "(b)", "(c)"]);
});

test("'Wave' off hides the line and keeps the names", () => {
  const hidden = drawing("elliottImpulse", { elliottShowWave: false });
  const scene = render(hidden);
  assert.equal(scene.strokes.length, 0);
  assert.equal(scene.texts.length, 5);
  assert.equal(hitsBody(hidden, 420, 219), false);
  assert.equal(hitsBody(hidden, 249, 180), true);
});

test("lines and labels are clickable, fills are not", () => {
  const xabcd = drawing("xabcdPattern");
  render(xabcd);
  assert.equal(hitsBody(xabcd, 246, 290), false, "fill");
  assert.equal(hitsBody(xabcd, 360, 175), true, "ratio");
  assert.equal(hitsBody(xabcd, 260, 410), true, "dotted connector");
  assert.equal(hitsBody(drawing("trianglePattern"), 600, 165), false, "triangle fill");
  assert.equal(hitsBody(drawing("trianglePattern"), 153, 300), true, "triangle side");
  assert.equal(hitsBody(drawing("headShouldersPattern"), 471, 270), false, "head fill");
  assert.equal(hitsBody(drawing("headShouldersPattern"), 300, 322), true, "neckline");
});

test("Cyclic lines repeat one way from point 1 and join the points with a grey guide", () => {
  const cyclic = drawing("cyclicLines");
  const [lines, guide] = render(cyclic).strokes;
  assert.equal(lines.ops.split(" ").filter((op) => op.startsWith("M")).length, 12);
  assert.ok(lines.ops.startsWith("M153,0 L153,791"));
  assert.deepEqual([guide.ops, guide.color, guide.width, guide.dash], ["M153,419.5 L249,199.8", "#808080", 1, [5, 6]]);
  assert.equal(hitsBody(cyclic, 441, 600), true);
  assert.equal(hitsBody(cyclic, 490, 300), false);
  assert.equal(hitsBody(cyclic, 57, 600), false, "nothing before point 1");
});

test("Time cycles fill the pane both ways on one baseline", () => {
  const cycles = drawing("timeCycles", { points: [{ time: 153, price: 419.47 }, { time: 249, price: 419.47 }] });
  const scene = render(cycles, true);
  const arcs = scene.strokes[0].ops.split(" ").filter((op) => op.startsWith("A"));
  // 96px cycles from x 153: the first and last ones reach past the pane edges.
  assert.equal(arcs[0], "A-87,419.5,48".replace("-87", "9"));
  assert.equal(arcs.at(-1), "A1257,419.5,48");
  assert.deepEqual([scene.fills[0].color, scene.fills[0].alpha], ["#6aa84f", 0.5]);
  assert.equal(hitsBody(cycles, 489, 371.5), true, "arc top");
  assert.equal(hitsBody(cycles, 489, 412), false, "fill");
  assert.deepEqual(render({ ...cycles, lineStyle: "dashed" }).strokes[0].dash, [10, 12]);

  const adapter = getTool("timeCycles")!;
  assert.deepEqual(adapter.moveAnchor(cycles.points, 1, { time: 300, price: 380 }), [
    { time: 153, price: 380 }, { time: 300, price: 380 },
  ]);
});

test("repetitionRange covers the pane once and refuses an empty step", () => {
  assert.deepEqual(repetitionRange(100, 50, 0, 200), { first: -2, last: 2 });
  assert.deepEqual(repetitionRange(100, -50, 0, 200), { first: -2, last: 2 });
  assert.equal(repetitionRange(100, 0, 0, 200), null);
});

test("creation previews every part as soon as its points exist", () => {
  const preview = (tool: DrawingTool, count: number, creation: "live" | "placed" = "live") => {
    const full = drawing(tool);
    return render({ ...full, points: full.points.slice(0, count), _creation: creation });
  };
  assert.deepEqual(preview("xabcdPattern", 2).texts.map(({ text }) => text), ["X", "A"]);
  assert.equal(preview("xabcdPattern", 2).fills.length, 0);
  assert.equal(preview("xabcdPattern", 3).fills.length, 1);
  assert.equal(preview("headShouldersPattern", 4).fills.length, 0);
  assert.equal(preview("headShouldersPattern", 5).fills.length, 2);
  assert.equal(preview("trianglePattern", 3).fills.length, 0);
  // Elliott names the point under the pointer once it is placed.
  assert.deepEqual(preview("elliottImpulse", 3).texts.map(({ text }) => text), ["(0)", "(1)"]);
  assert.deepEqual(preview("elliottImpulse", 3, "placed").texts.map(({ text }) => text), ["(0)", "(1)", "(2)"]);
  for (const tool of ["xabcdPattern", "elliottImpulse"] as const) {
    assert.equal(getTool(tool)!.previewPoints, 2);
    assert.equal(getTool(tool)!.previewHidesLiveHandle, true);
  }
});

test("the session tells a live point from a placed one and keeps Time cycles on one price", () => {
  const sample = (time: number, price: number) => ({ point: { time, price }, clientX: time, clientY: price, timeStamp: time });
  const pattern = new CreationSession("abcdPattern");
  assert.equal("live" in pattern.pointerDown(sample(1, 10)), false);
  const moved = pattern.pointerMove({ time: 2, price: 20 });
  assert.equal(moved.kind === "preview" && moved.live, true);

  const cycles = new CreationSession("timeCycles");
  cycles.pointerDown(sample(1, 10));
  assert.deepEqual(cycles.pointerMove({ time: 5, price: 99 }), {
    kind: "preview", live: true, points: [{ time: 1, price: 10 }, { time: 5, price: 10 }],
  });
  assert.deepEqual(cycles.pointerDown(sample(5, 99)), {
    kind: "commit", points: [{ time: 1, price: 10 }, { time: 5, price: 10 }],
  });
});

test("the culling box holds every label and constructed line", () => {
  for (const tool of ["xabcdPattern", "trianglePattern", "threeDrivesPattern", "headShouldersPattern", "elliottTriangle"] as const) {
    const target = drawing(tool);
    const scene = render(target, true);
    const box = getTool(tool)!.boundingBox(target, identity, identity)!;
    for (const [x, y, w, h] of scene.boxes) {
      assert.ok(x >= box.x && y >= box.y && x + w <= box.x + box.w && y + h <= box.y + box.h, `${tool} label`);
    }
    for (const { ops } of scene.strokes) {
      for (const [, x, y] of ops.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)) {
        assert.ok(Number(x) >= box.x && Number(x) <= box.x + box.w && Number(y) >= box.y && Number(y) <= box.y + box.h, `${tool} line`);
      }
    }
  }
});

test("the dialog and floating toolbar show TradingView's controls", () => {
  const rows = (tool: DrawingTool) => getDrawingSettingsSchema(tool).patternSettings?.rows;
  const toolbar = (tool: DrawingTool) => {
    const schema = getDrawingSettingsSchema(tool);
    return [...(schema.toolbarColors ?? [{ icon: "line" }]).map(({ icon }) => icon), schema.toolbarWidth && "width", schema.toolbarStyle && "style"].filter(Boolean);
  };
  assert.deepEqual(rows("xabcdPattern"), ["label", "border", "background"]);
  assert.deepEqual(rows("abcdPattern"), ["label", "border"]);
  assert.deepEqual(rows("elliottImpulse"), ["color", "wave", "degree"]);
  assert.deepEqual(toolbar("xabcdPattern"), ["line", "fill", "text", "width"]);
  assert.deepEqual(toolbar("threeDrivesPattern"), ["line", "text", "width"]);
  assert.deepEqual(toolbar("elliottTriangle"), ["line", "width"]);
  assert.deepEqual(toolbar("cyclicLines"), ["line", "width"]);
  assert.deepEqual(toolbar("timeCycles"), ["line", "fill", "width", "style"]);
  for (const tool of ["xabcdPattern", "elliottImpulse", "cyclicLines", "timeCycles"] as const) {
    assert.deepEqual(getDrawingSettingsSchema(tool).tabs, ["style", "coordinates", "visibility"]);
  }
  assert.equal(getDrawingSettingsSchema("abcdPattern").hasField("fillColor"), false);
});

test("stored patterns keep their picture and a broken degree falls back", () => {
  const stored = { ...drawing("xabcdPattern"), fillColor: undefined, channelBackground: undefined, opacity: undefined };
  const decoded = decodeDrawing(JSON.parse(JSON.stringify(stored)));
  // Saved before the tool had a background: it stays off, with a colour to turn on.
  assert.equal(decoded.migrated, true);
  assert.equal(decoded.drawing?.channelBackground, false);
  assert.equal(decoded.drawing?.fillColor, "#2962ff");
  assert.equal(render(decoded.drawing!).fills.length, 0);

  const wave = drawing("elliottImpulse", { elliottDegree: 3, elliottShowWave: false });
  assert.equal(encodeDrawing(wave).elliottDegree, 3);
  assert.equal(encodeDrawing(wave).elliottShowWave, false);
  assert.equal(decodeDrawing({ ...wave, elliottDegree: 42 }).drawing?.elliottDegree, undefined);
});
