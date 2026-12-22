import type { PriceMarkerSlot } from "./drawing/renderer/priceAxisBadges";

/** Height of the marker's price row and of the bar countdown under it. */
export const PRICE_MARKER_ROW_HEIGHT = 17;

/** Room the last-price label takes on the price scale; the badges of drawings keep off it. */
export function priceMarkerSlot(
  marker: { y: number; countdown: boolean } | null | undefined,
): PriceMarkerSlot | null {
  if (!marker) return null;
  const top = marker.y - PRICE_MARKER_ROW_HEIGHT / 2;
  return {
    y: marker.y,
    top,
    bottom: top + PRICE_MARKER_ROW_HEIGHT * (marker.countdown ? 2 : 1),
  };
}
