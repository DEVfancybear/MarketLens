import type { IChartApi, IPaneApi, IPanePrimitive, Time } from "lightweight-charts";

export interface UpdatablePanePrimitive<Data> extends IPanePrimitive<Time> {
  /** Repaints only when the data changes. */
  update(data: Data): void;
}

/**
 * Something painted across every pane of a chart: one primitive per pane, all
 * showing the same data. The returned function gives panes added since the
 * last call theirs; removed panes take theirs with them. A pane gets its
 * primitive with the first data that `shows` anything.
 */
export function panePrimitiveSync<Data>(
  create: (pane: IPaneApi<Time>) => UpdatablePanePrimitive<Data>,
  shows: (data: Data) => boolean,
): (chart: IChartApi, data: Data) => void {
  const primitivesByChart = new WeakMap<IChartApi, WeakMap<object, UpdatablePanePrimitive<Data>>>();
  return (chart, data) => {
    let byPane = primitivesByChart.get(chart);
    if (!byPane) {
      byPane = new WeakMap();
      primitivesByChart.set(chart, byPane);
    }
    for (const pane of chart.panes()) {
      let primitive = byPane.get(pane);
      if (!primitive) {
        if (!shows(data)) continue;
        primitive = create(pane);
        pane.attachPrimitive(primitive);
        byPane.set(pane, primitive);
      }
      primitive.update(data);
    }
  };
}
