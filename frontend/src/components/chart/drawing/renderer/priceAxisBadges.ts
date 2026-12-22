/**
 * Price badges of drawings on the price scale.
 *
 * TradingView keeps the badges of a scale apart ("No overlapping labels", on by
 * default; measured on the charting library 2026-12-22): the last-price label
 * stays on its price, badges above it stack upwards and badges below it stack
 * downwards, under the bar countdown, edge to edge. A selected drawing's badge
 * keeps its place in the stack and is painted last.
 *
 * Tools therefore queue their badges on the projector (`queuePriceBadge`) and
 * the render loop paints them once every badge of the frame is known.
 */

export interface PriceAxisBadge {
  drawingId: string;
  text: string;
  /** Pixel of the price, in the coordinates of the drawing's pane. */
  y: number;
  height: number;
  /** Canvas top and pane height in those coordinates: they tell the panes apart. */
  canvasTop: number;
  paneHeight: number;
  /** Badge of a selected anchor: replaces the drawing's own badge of that price. */
  selected: boolean;
  /** The inline editor shows the text while the drawing's text is edited. */
  textHidden?: boolean;
  paint: (g: CanvasRenderingContext2D, top: number, textHidden: boolean) => void;
}

/** The last-price label, which the badges of the price pane make room for. */
export interface PriceMarkerSlot {
  /** Pixel of the last price. */
  y: number;
  top: number;
  bottom: number;
}

export interface PlacedPriceBadge {
  badge: PriceAxisBadge;
  /** Badge top in the coordinates of its pane. */
  top: number;
}

/** Add a badge to the frame. A price outside the pane has no place on the scale. */
export function queuePriceBadge(queue: PriceAxisBadge[], badge: PriceAxisBadge): void {
  if (!(badge.y >= 0 && badge.y <= badge.paneHeight)) return;
  if (badge.selected) {
    const own = queue.findIndex((other) =>
      other.drawingId === badge.drawingId && other.text === badge.text);
    if (own >= 0) queue.splice(own, 1);
  }
  queue.push(badge);
}

interface Slot {
  top: number;
  height: number;
}

/** Stack slots, nearest to `limit` first, away from it towards 0. */
function stackTowardsZero(slots: readonly Slot[], limit: number): void {
  const stack = () => {
    let edge = limit;
    for (const slot of slots) {
      slot.top = Math.min(slot.top, edge - slot.height);
      edge = slot.top;
    }
  };
  stack();
  // Past the end of the scale: use the room left between the slots and `limit`.
  // With no room left the outermost slots stay outside, as on TradingView.
  let edge = 0;
  for (let index = slots.length - 1; index >= 0; index--) {
    const slot = slots[index];
    slot.top = Math.max(slot.top, edge);
    edge = slot.top + slot.height;
  }
  stack();
}

/** Tops of badges on one scale, in the order given. */
export function stackPriceBadges(
  badges: readonly { y: number; height: number }[],
  scaleHeight: number,
  marker: PriceMarkerSlot | null,
): number[] {
  const slots = badges.map(({ y, height }) => ({
    y,
    height,
    top: Math.round(Math.max(0, Math.min(scaleHeight - height, y - height / 2))),
  }));
  const center = marker?.y ?? scaleHeight / 2;
  const above = slots.filter((slot) => slot.y <= center).sort((a, b) => b.y - a.y);
  const below = slots.filter((slot) => slot.y > center).sort((a, b) => a.y - b.y);
  stackTowardsZero(above, marker ? Math.floor(marker.top) : scaleHeight);

  // Below is the same with the scale turned upside down.
  const start = marker
    ? Math.ceil(marker.bottom)
    : above.length > 0 ? above[0].top + above[0].height : 0;
  const flip = (slot: Slot) => { slot.top = scaleHeight - slot.top - slot.height; };
  below.forEach(flip);
  stackTowardsZero(below, scaleHeight - start);
  below.forEach(flip);
  return slots.map((slot) => slot.top);
}

/** Place the badges of a frame, pane by pane; the marker sits in the price pane. */
export function placePriceBadges(
  badges: readonly PriceAxisBadge[],
  pricePaneCanvasTop: number,
  marker: PriceMarkerSlot | null,
): PlacedPriceBadge[] {
  const panes = new Map<number, PriceAxisBadge[]>();
  for (const badge of badges) {
    const pane = panes.get(badge.canvasTop);
    if (pane) pane.push(badge);
    else panes.set(badge.canvasTop, [badge]);
  }
  const placed: PlacedPriceBadge[] = [];
  for (const [canvasTop, pane] of panes) {
    const tops = stackPriceBadges(
      pane,
      pane[0].paneHeight,
      canvasTop === pricePaneCanvasTop ? marker : null,
    );
    pane.forEach((badge, index) => placed.push({ badge, top: tops[index] }));
  }
  return placed;
}

/** Changes when a badge has to be painted somewhere else. */
export function priceBadgePlacementKey(placed: readonly PlacedPriceBadge[]): string {
  return placed.map(({ badge, top }) => `${badge.drawingId}:${top}`).join(",");
}

/** Paint on a canvas whose origin is the top of the price pane. */
export function paintPriceBadges(
  g: CanvasRenderingContext2D,
  placed: readonly PlacedPriceBadge[],
  pricePaneCanvasTop: number,
  canvasWidth: number,
): void {
  const paintOne = ({ badge, top }: PlacedPriceBadge) => {
    g.save();
    g.translate(0, pricePaneCanvasTop - badge.canvasTop);
    g.beginPath();
    g.rect(0, 0, canvasWidth, badge.paneHeight);
    g.clip();
    badge.paint(g, top, badge.textHidden === true);
    g.restore();
  };
  for (const item of placed) if (!item.badge.selected) paintOne(item);
  for (const item of placed) if (item.badge.selected) paintOne(item);
}
