export type HitPriorityTarget = "body" | string;

export interface HitPriorityInput {
  target: HitPriorityTarget;
  distance: number;
}

/** `held`: the pointer is inside a selected shape, which comes before all else. */
export function hitPriorityScore(hit: HitPriorityInput, zIndex: number, held = false): number {
  const isAnchor = hit.target !== "body" ? 1 : 0;
  return (held ? 2e12 : 0) + isAnchor * 1e12 + zIndex * 1e6 + (1000 - Math.min(hit.distance, 999));
}
