/** A recording canvas: tests compare a tool's canvas calls with TradingView's. */
import type { Drawing } from "../../src/types/drawing";
import { getTool } from "../../src/components/chart/drawing/tools/ToolRegistry";
import { applyStyle } from "../../src/components/chart/drawing/tools/plugins/shared";
import { paintWithTexts, withPlacedTexts, type PlacedText } from "../../src/components/chart/drawing/tools/plugins/attachedText";

/** Time and price are the pixels themselves. */
export const identity = (value: number) => value;
export const projector = { toX: identity, toY: identity, width: 1291, height: 791 };

export interface Path {
  ops: string; color: string; width: number; dash: number[]; cap: string; alpha: number;
  /** Corners of the area left out of a stroke (an even-odd clip). */
  cut?: string;
}
export interface Recording {
  strokes: Path[];
  fills: Path[];
  boxes: number[][];
  texts: { text: string; x: number; y: number; font: string; color: string }[];
  handles: number[][];
  /** 1px rings: the handles of a hovered drawing, and the small one. */
  thinHandles: string[];
}

export const r1 = (value: number) => Math.round(value * 10) / 10;

/** A canvas that keeps strokes, fills, label boxes, texts and handles. */
export function record(
  paint: (g: CanvasRenderingContext2D) => void,
  textWidth: (text: string, fontSize: number) => number = (text) => text.length * 8,
): Recording {
  const out: Recording = { strokes: [], fills: [], boxes: [], texts: [], handles: [], thinHandles: [] };
  let state: Record<string, unknown> = {
    strokeStyle: "#000", fillStyle: "#000", lineWidth: 1, lineCap: "butt", globalAlpha: 1, font: "", dash: [],
    hidden: false,
  };
  const stack: Record<string, unknown>[] = [];
  let ops: string[] = [];
  let box: number[] | null = null;
  let circle: number[] | null = null;
  let emptyRect = false;
  const path = (color: unknown): Path => ({
    ops: ops.join(" "), color: String(color), width: Number(state.lineWidth),
    dash: [...(state.dash as number[])], cap: String(state.lineCap), alpha: Number(state.globalAlpha),
    ...(state.cut ? { cut: String(state.cut) } : {}),
  });
  const api: Record<string, unknown> = {
    save: () => stack.push({ ...state }),
    restore: () => { state = stack.pop() ?? state; },
    beginPath: () => { ops = []; box = null; circle = null; emptyRect = false; },
    moveTo: (x: number, y: number) => ops.push(`M${r1(x)},${r1(y)}`),
    lineTo: (x: number, y: number) => ops.push(`L${r1(x)},${r1(y)}`),
    quadraticCurveTo: (...values: number[]) => ops.push(`Q${values.map(r1).join(",")}`),
    bezierCurveTo: (...values: number[]) => ops.push(`C${values.map(r1).join(",")}`),
    closePath: () => ops.push("Z"),
    arc: (x: number, y: number, radius: number) => { circle = [r1(x), r1(y), radius]; ops.push(`A${r1(x)},${r1(y)},${r1(radius)}`); },
    arcTo: (...values: number[]) => ops.push(`T${values.map(r1).join(",")}`),
    ellipse: (...values: number[]) => ops.push(`E${values.slice(0, 5).map(r1).join(",")}`),
    translate: () => {},
    rotate: () => {},
    roundRect: (...values: number[]) => { box = values; },
    rect: (_x: number, _y: number, width: number, height: number) => { emptyRect = width * height === 0; },
    clip: (rule?: string) => {
      if (emptyRect) state.hidden = true;
      else if (rule === "evenodd") state.cut = ops.join(" ");
    },
    fillRect: () => {},
    strokeRect: (...values: number[]) => {
      ops = [`R${values.map(r1).join(",")}`];
      if (!state.hidden) out.strokes.push(path(state.strokeStyle));
    },
    setLineDash: (dash: number[]) => { state.dash = dash; },
    getLineDash: () => state.dash,
    measureText: (text: string) => ({ width: textWidth(text, Number(/(\d+)px/.exec(String(state.font))?.[1])) }),
    fillText: (text: string, x: number, y: number) =>
      state.hidden || out.texts.push({ text, x: r1(x), y: r1(y), font: String(state.font), color: String(state.fillStyle) }),
    stroke: () => {
      if (state.hidden) return;
      if (state.strokeStyle === "#1e53e5" && Number(state.lineWidth) === 1 && (box || (circle && ops.length === 1))) {
        if (box) out.boxes.pop();
        out.thinHandles.push(box ? `square ${r1(box[0] + box[2] / 2)},${r1(box[1] + box[3] / 2)}` : `${circle![2] < 5 ? "small" : "round"} ${circle![0]},${circle![1]}`);
        return;
      }
      if (circle && ops.length === 1 && state.strokeStyle === "#1e53e5" && Number(state.lineWidth) === 2) {
        out.handles.push(circle);
      } else out.strokes.push(path(state.strokeStyle));
    },
    fill: () => {
      if (state.hidden) return;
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

export function renderTool(
  target: Drawing,
  selected = false,
  textWidth?: (text: string, fontSize: number) => number,
): Recording {
  return record((g) => {
    g.strokeStyle = target.color;
    g.lineWidth = target.lineWidth;
    applyStyle(g, target.lineStyle);
    paintWithTexts(target, () => getTool(target.tool)!.render(g, target, projector, selected));
  }, textWidth);
}

/** Where the paint puts the texts of every drawing. */
export function placedTexts(...drawings: Drawing[]): Map<string, readonly PlacedText[]> {
  const texts = new Map<string, readonly PlacedText[]>();
  withPlacedTexts((d, placed) => texts.set(d.id, placed), () => drawings.forEach((d) => renderTool(d)));
  return texts;
}

export const textAt = ({ texts }: Recording) => texts.map(({ text, x, y }) => `${text}@${x},${y}`);
