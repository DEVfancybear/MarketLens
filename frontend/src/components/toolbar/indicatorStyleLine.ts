import type { IndicatorLineStyle } from "@/types/indicators";
import type { LineStyle } from "@/types/drawing";

/**
 * tradingview.com indicator Style tab: a plot / hline row has one colour
 * button whose picker carries Thickness (1-4) and Line style (Line, Dashed
 * line, Dotted line). Indicators store Pine / lightweight-charts styles
 * (0 solid, 1 dotted, 2 dashed, 3 large dashed, 4 sparse dotted), so the
 * picker shows the nearest of its three choices.
 */
export function indicatorLineStyleToPicker(style: number): LineStyle {
  if (style === 1 || style === 4) return "dotted";
  if (style === 2 || style === 3) return "dashed";
  return "solid";
}

export function pickerLineStyleToIndicator(style: LineStyle): IndicatorLineStyle {
  if (style === "dotted") return 1;
  if (style === "dashed") return 2;
  return 0;
}
