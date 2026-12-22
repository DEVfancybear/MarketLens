import type { PriceMarkerSlot } from "./drawing/renderer/priceAxisBadges";

/** Height of the marker's price row and of the bar countdown under it. */
export const PRICE_MARKER_ROW_HEIGHT = 17;

/** Room the last-price label takes on the price scale; the badges of drawings keep off it. */
export function priceMarkerSlot(
  marker: { y: number; countdown: boolean; extended?: { y: number } } | null | undefined,
): PriceMarkerSlot | null {
  if (!marker) return null;
  const top = marker.y - PRICE_MARKER_ROW_HEIGHT / 2;
  const bottom = top + PRICE_MARKER_ROW_HEIGHT * (marker.countdown ? 2 : 1);
  // The off-hours label of a stock counts only where it touches this one.
  const extendedTop = marker.extended && marker.extended.y - PRICE_MARKER_ROW_HEIGHT / 2;
  if (extendedTop === undefined || Math.abs(extendedTop - top) > PRICE_MARKER_ROW_HEIGHT) {
    return { y: marker.y, top, bottom };
  }
  return {
    y: marker.y,
    top: Math.min(top, extendedTop),
    bottom: Math.max(bottom, extendedTop + PRICE_MARKER_ROW_HEIGHT),
  };
}
