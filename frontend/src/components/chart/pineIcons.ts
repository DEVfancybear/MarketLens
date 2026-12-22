/**
 * The shapes that labels and plotshape() share, as tradingview.com draws them
 * (measured 2026-12-22 on canvas calls and on its own painters). Positions are px
 * of the pane and are rounded to device px when they are drawn.
 */

export interface PixelRatios {
  horizontalPixelRatio: number;
  verticalPixelRatio: number;
}

export interface IconSpace extends PixelRatios {
  context: CanvasRenderingContext2D;
  /** Centre of the shape. */
  x: number;
  y: number;
  width: number;
  height: number;
  barSpacing: number;
}

export interface PineIcon {
  path: (space: IconSpace) => void;
  /** Width of a shape that is only stroked; a filled shape has a thin outline. */
  stroke?: (space: IconSpace) => number;
}

/** Half a device px for a line of an odd width, so that its edges are sharp. */
export const crisp = (lineWidth: number) => (lineWidth % 2 ? 0.5 : 0);
export const outlineWidth = (ratio: number) => Math.max(1, Math.floor(ratio));
/** Draws in px of the pane. */
export function scaled(
  { context, horizontalPixelRatio, verticalPixelRatio }: IconSpace,
  path: (context: CanvasRenderingContext2D) => void,
) {
  context.save();
  context.scale(horizontalPixelRatio, verticalPixelRatio);
  path(context);
  context.restore();
}

const crossWidth = ({ horizontalPixelRatio }: IconSpace) => Math.max(1, Math.floor(2 * horizontalPixelRatio));

/** `down` is 1 for a triangle on its tip. */
function triangle(space: IconSpace, down: 0 | 1) {
  const { context, x, y, width, height, horizontalPixelRatio, verticalPixelRatio } = space;
  const outline = outlineWidth(horizontalPixelRatio);
  const side = Math.round(width * horizontalPixelRatio);
  const half = (side % 2 === outline % 2 ? side : side + 1) / 2;
  const centre = Math.round(x * horizontalPixelRatio) + crisp(outline);
  const top = y - (2 - down) * Math.round(height / 3);
  const tip = Math.round((top + down * height) * verticalPixelRatio);
  const base = Math.round((top + (1 - down) * height) * verticalPixelRatio) + crisp(outline);
  if (down) {
    context.moveTo(centre - half, base);
    context.lineTo(centre + half, base);
    context.lineTo(centre, tip);
    context.lineTo(centre - half, base);
  } else {
    context.moveTo(centre, tip);
    context.lineTo(centre + half, base);
    context.lineTo(centre - half, base);
    context.lineTo(centre, tip);
  }
}

/** Arrows are as wide as the bars let them. */
const arrowWidth = ({ barSpacing }: IconSpace) => Math.round(barSpacing / 4);
const isThinArrow = (space: IconSpace) => arrowWidth(space) < 4;
const arrowStroke = (space: IconSpace) =>
  isThinArrow(space) ? Math.max(arrowWidth(space) / 2, 1) : outlineWidth(space.horizontalPixelRatio);

/**
 * An arrow `length` px long whose tip is at `at` (device px). `sign` is -1 for
 * one that points up, `width` that of a wing in px.
 */
export function traceArrow(
  { context, horizontalPixelRatio, verticalPixelRatio }: PixelRatios & { context: CanvasRenderingContext2D },
  at: { x: number; y: number },
  { sign, width, length, thin }: { sign: -1 | 1; width: number; length: number; thin: boolean },
) {
  const wing = Math.ceil(width * horizontalPixelRatio);
  const side = wing - (wing % 2);
  const half = side / 2;
  const back = -sign;
  const body = Math.round(length * verticalPixelRatio) * back;
  const head = Math.round(width * verticalPixelRatio) * back;
  const line = (points: readonly (readonly [number, number])[]) => points.forEach(([dx, dy], index) =>
    index === 0 ? context.moveTo(at.x + dx, at.y + dy) : context.lineTo(at.x + dx, at.y + dy));
  if (thin) {
    line([[0, 0], [-half, half * back]]);
    line([[0, 0], [half, half * back]]);
    line([[0, 0], [0, body]]);
    line([[-half, body], [half, body]]);
  } else if (Math.abs(body) < Math.abs(head)) {
    line([[0, 0], [side, body], [-side, body], [0, 0]]);
  } else {
    line([[0, 0], [side, head], [half, head], [half, body], [-half, body], [-half, head], [-side, head], [0, 0]]);
  }
}

function arrow(space: IconSpace, sign: -1 | 1) {
  const { x, y, height, horizontalPixelRatio, verticalPixelRatio } = space;
  const offset = crisp(arrowStroke(space));
  traceArrow(space, {
    x: Math.round(x * horizontalPixelRatio) + offset,
    y: Math.round((y + (sign * height) / 2) * verticalPixelRatio) + offset,
  }, { sign, width: arrowWidth(space), length: height, thin: isThinArrow(space) });
}

export const PINE_ICONS: Readonly<Record<string, PineIcon>> = {
  circle: {
    path: (space) => scaled(space, (context) => {
      const radius = Math.max(space.width, space.height) / 2;
      context.moveTo(space.x + radius, space.y);
      context.arc(space.x, space.y, radius, 0, 2 * Math.PI);
    }),
  },
  square: {
    path: ({ context, x, y, height, horizontalPixelRatio, verticalPixelRatio }) => {
      const offset = crisp(outlineWidth(horizontalPixelRatio));
      const half = Math.round((height / 2) * verticalPixelRatio);
      context.rect(
        Math.round(x * horizontalPixelRatio) + offset - half,
        Math.round(y * verticalPixelRatio) + offset - half,
        2 * half,
        2 * half,
      );
    },
  },
  diamond: {
    path: (space) => scaled(space, (context) => {
      const half = Math.round(space.height / 2);
      context.moveTo(space.x, space.y - half);
      context.lineTo(space.x + half, space.y);
      context.lineTo(space.x, space.y + half);
      context.lineTo(space.x - half, space.y);
      context.lineTo(space.x, space.y - half);
    }),
  },
  flag: {
    path: (space) => scaled(space, (context) => {
      const { width, height } = space;
      const left = space.x - width / 2;
      const right = left + width;
      const top = space.y - height / 2;
      const middle = top + height / 2;
      const pole = 3;
      const wave = (width - pole) / 3;
      context.moveTo(left, top);
      context.lineTo(left + pole, top);
      context.bezierCurveTo(left + wave, top - wave, left + 2 * wave, top + wave, right, top);
      context.lineTo(right, middle);
      context.bezierCurveTo(right - wave, middle + wave, right - 2 * wave, middle - wave, left + pole, middle);
      context.lineTo(left + pole, top + height);
      context.lineTo(left, top + height);
      context.lineTo(left, top);
    }),
  },
  cross: {
    stroke: crossWidth,
    path: (space) => {
      const { context, x, y, width, height, horizontalPixelRatio, verticalPixelRatio } = space;
      const lineWidth = crossWidth(space);
      const ends = (centre: number, size: number, ratio: number) => {
        const start = Math.round((centre - size / 2) * ratio);
        const end = Math.round((centre + size / 2) * ratio);
        const last = (end - start) % 2 === lineWidth % 2 ? end : end + 1;
        return { start, end: last, middle: Math.floor((start + last) / 2) + crisp(lineWidth) };
      };
      const across = ends(x, width, horizontalPixelRatio);
      const down = ends(y, height, verticalPixelRatio);
      context.moveTo(across.middle, down.start);
      context.lineTo(across.middle, down.end);
      context.moveTo(across.start, down.middle);
      context.lineTo(across.end, down.middle);
    },
  },
  xcross: {
    stroke: crossWidth,
    path: (space) => scaled(space, (context) => {
      const { x, y, width, height } = space;
      context.moveTo(x - width / 2, y - height / 2);
      context.lineTo(x + width / 2, y + height / 2);
      context.moveTo(x - width / 2, y + height / 2);
      context.lineTo(x + width / 2, y - height / 2);
    }),
  },
  triangleup: { path: (space) => triangle(space, 0) },
  triangledown: { path: (space) => triangle(space, 1) },
  arrowup: { path: (space) => arrow(space, -1), stroke: arrowStroke },
  arrowdown: { path: (space) => arrow(space, 1), stroke: arrowStroke },
};

/** Fills and outlines the current path; a cross is a line only. */
export function paintPath(context: CanvasRenderingContext2D, color: string, space: IconSpace, icon?: PineIcon): void {
  context.lineCap = "butt";
  context.lineJoin = "miter";
  context.lineWidth = icon?.stroke?.(space) ?? outlineWidth(space.horizontalPixelRatio);
  context.strokeStyle = color;
  if (icon?.stroke !== crossWidth) {
    context.fillStyle = color;
    context.fill();
  }
  context.stroke();
}
