import type { IPrimitivePaneRenderer, ITimeScaleApi, Logical, Time } from "lightweight-charts";

type RenderTarget = Parameters<IPrimitivePaneRenderer["draw"]>[0];

/** Full-height strips of a pane in time order: the bars from one time to another, in one colour. */
export interface TimeStrips<Item> {
  items: readonly Item[];
  from: (item: Item) => number;
  to: (item: Item) => number;
  color: (item: Item) => string;
}

export interface LogicalStrip {
  from: number;
  to: number;
  color: string;
}

/**
 * The strips in view by bar index. Strips of one colour that touch are one, so a
 * translucent colour has no seams. A chart holds thousands of strips: the first
 * one in view is searched for, and those behind the last one are never read.
 */
export function stripsInView<Item>(
  { items, from, to, color }: TimeStrips<Item>,
  indexOf: (time: number) => number | null,
  visible: { from: number; to: number },
): LogicalStrip[] {
  let first = 0;
  for (let end = items.length; first < end;) {
    const middle = (first + end) >> 1;
    const index = indexOf(to(items[middle]));
    if (index != null && index < visible.from - 1) first = middle + 1;
    else end = middle;
  }
  const strips: LogicalStrip[] = [];
  let open: LogicalStrip | undefined;
  for (let i = first; i < items.length; i += 1) {
    const start = indexOf(from(items[i]));
    const end = indexOf(to(items[i]));
    if (start == null || end == null) continue;
    if (start > visible.to + 1) break;
    const fill = color(items[i]);
    if (open && open.color === fill && start === open.to + 1) open.to = end;
    else strips.push(open = { from: start, to: end, color: fill });
  }
  return strips;
}

/** Paints the strips in view, each from the left edge of its first bar to the right edge of its last. */
export function paintTimeStrips<Item>(
  target: RenderTarget,
  timeScale: ITimeScaleApi<Time>,
  strips: TimeStrips<Item>,
): void {
  const visible = strips.items.length > 0 ? timeScale.getVisibleLogicalRange() : null;
  if (!visible) return;
  const shown = stripsInView(strips, (time) => timeScale.timeToIndex(time as Time, false), visible);
  if (shown.length === 0) return;
  target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio }) => {
    const half = timeScale.options().barSpacing / 2;
    const edge = (index: number, offset: number) => {
      const x = timeScale.logicalToCoordinate(index as Logical);
      return x == null ? null : Math.round((x + offset) * horizontalPixelRatio);
    };
    context.save();
    for (const strip of shown) {
      const left = edge(strip.from, -half);
      const right = edge(strip.to, half);
      if (left == null || right == null) continue;
      context.fillStyle = strip.color;
      context.fillRect(left, 0, right - left, bitmapSize.height);
    }
    context.restore();
  });
}
