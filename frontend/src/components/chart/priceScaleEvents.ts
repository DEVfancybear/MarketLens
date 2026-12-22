import type { IChartApi, IPaneApi, Time } from "lightweight-charts";

import { panePrimitiveSync, type UpdatablePanePrimitive } from "./panePrimitives";

/** Everything that places a price in the pane: the range, mode and direction of both scales, and the height. */
function paneScaleSignature(pane: IPaneApi<Time>): string {
  let signature = `${pane.getHeight()}`;
  for (const id of ["right", "left"]) {
    const scale = pane.priceScale(id);
    const range = scale.getVisibleRange();
    const { mode, invertScale } = scale.options();
    signature += `;${range?.from},${range?.to},${mode},${invertScale}`;
  }
  return signature;
}

/** Changes whenever a price moves to another place in any pane. */
export function priceScalesSignature(chart: IChartApi): string {
  return chart.panes().map(paneScaleSignature).join("|");
}

interface ScaleChannel {
  listeners: Set<() => void>;
  changed: () => void;
}

const channels = new WeakMap<IChartApi, ScaleChannel>();

function channelOf(chart: IChartApi): ScaleChannel {
  let channel = channels.get(chart);
  if (!channel) {
    const listeners = new Set<() => void>();
    let queued = false;
    channel = {
      listeners,
      // After the chart has painted all its panes, before the browser shows the frame.
      changed: () => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
          queued = false;
          for (const listener of [...listeners]) listener();
        });
      },
    };
    channels.set(chart, channel);
  }
  return channel;
}

/**
 * Lightweight Charts has no event for a price scale that moves by itself: a
 * tick makes a new high, an overlay is hidden, a scale becomes logarithmic.
 * It updates the views of a pane's primitives in every paint, after it has
 * settled the scales, so a primitive without a picture sees each change.
 */
class PriceScaleWatcher implements UpdatablePanePrimitive<() => void> {
  private seen = "";
  private changed: () => void = () => {};

  constructor(private readonly pane: IPaneApi<Time>) {}

  update(changed: () => void): void {
    this.changed = changed;
  }

  updateAllViews(): void {
    const scale = paneScaleSignature(this.pane);
    if (scale === this.seen) return;
    this.seen = scale;
    this.changed();
  }
}

const syncWatchers = panePrimitiveSync<() => void>((pane) => new PriceScaleWatcher(pane), () => true);

/** Gives every pane its watcher; call it again when panes were added. */
export function watchPriceScales(chart: IChartApi): void {
  syncWatchers(chart, channelOf(chart).changed);
}

/** Calls `listener` in the frame that paints a moved price scale, before it is shown. */
export function subscribePriceScaleChange(chart: IChartApi, listener: () => void): () => void {
  const { listeners } = channelOf(chart);
  listeners.add(listener);
  return () => listeners.delete(listener);
}
