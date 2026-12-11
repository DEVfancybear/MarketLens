import type { IChartApi } from "lightweight-charts";

/**
 * Holds the crosshair while a commit writes many series.
 *
 * Lightweight Charts recomputes the crosshair after every `setData` and
 * `applyOptions`: a full pane hit test (it builds the renderer of every series
 * and primitive) plus a `crosshairMoved` event, twice per write. With the
 * eight catalog indicators an interval switch writes ~70 series while the mouse
 * rests on the chart (keyboard interval dialog), so most of the switch frame
 * went into hit tests nobody saw. The crosshair is cleared before the first
 * write (no event, so legends keep their values) and put back once, after the
 * commit, through the chart's own mousemove path: one hit test and one
 * `crosshairMoved` with the new data, as a real 0 px mouse move would do.
 */

interface PointerSnapshot {
  target: EventTarget;
  clientX: number;
  clientY: number;
  screenX: number;
  screenY: number;
}

const pointerByChart = new WeakMap<IChartApi, PointerSnapshot>();
const heldCharts = new WeakSet<IChartApi>();

/** Records where the mouse rests over the chart; returns the cleanup. */
export function trackChartPointer(chart: IChartApi, element: HTMLElement): () => void {
  // A click leaves the mouse resting where it was released (then a keyboard
  // interval switch), so pointerup records it like a move.
  const onMove = (event: PointerEvent) => {
    if (!event.isTrusted || event.pointerType !== "mouse" || event.buttons !== 0 || !event.target) {
      pointerByChart.delete(chart);
      return;
    }
    pointerByChart.set(chart, {
      target: event.target,
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
    });
  };
  const forget = () => pointerByChart.delete(chart);
  element.addEventListener("pointermove", onMove, { capture: true, passive: true });
  element.addEventListener("pointerleave", forget);
  element.addEventListener("pointerdown", forget, { capture: true });
  element.addEventListener("pointerup", onMove, { capture: true, passive: true });
  return () => {
    element.removeEventListener("pointermove", onMove, { capture: true });
    element.removeEventListener("pointerleave", forget);
    element.removeEventListener("pointerdown", forget, { capture: true });
    element.removeEventListener("pointerup", onMove, { capture: true });
    pointerByChart.delete(chart);
  };
}

/**
 * Call before a batch of series writes in a commit. No-op while the mouse is
 * not resting on the chart or the crosshair is already held this task.
 */
export function holdCrosshairDuringWrites(chart: IChartApi): void {
  const pointer = pointerByChart.get(chart);
  if (!pointer || heldCharts.has(chart)) return;
  heldCharts.add(chart);
  chart.clearCrosshairPosition();
  // Microtask: after every layout effect of this commit, before the paint.
  queueMicrotask(() => {
    heldCharts.delete(chart);
    // Moved, left or pressed since: the real event already placed it.
    if (pointerByChart.get(chart) !== pointer) return;
    const target = pointer.target as Partial<Node>;
    if (target.isConnected === false) return;
    pointer.target.dispatchEvent(new MouseEvent("mousemove", {
      bubbles: true,
      cancelable: true,
      clientX: pointer.clientX,
      clientY: pointer.clientY,
      screenX: pointer.screenX,
      screenY: pointer.screenY,
      view: window,
    }));
  });
}
