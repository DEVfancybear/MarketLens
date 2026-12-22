import assert from "node:assert/strict";
import { test } from "node:test";

import {
  indicatorColorForTheme,
  indicatorResultForTheme,
} from "../../src/components/chart/indicators/indicatorThemeColors";
import type { IndicatorResult } from "../../src/types/indicators";

test("light theme draws near-white indicator colours in the chart text colour, keeping opacity", () => {
  assert.equal(indicatorColorForTheme("#ffffff", "light"), "#0f0f0f");
  assert.equal(indicatorColorForTheme("#FFF", "light"), "#0f0f0f");
  assert.equal(indicatorColorForTheme("rgba(255, 255, 255, 0.900)", "light"), "rgba(15, 15, 15, 0.9)");
  assert.equal(indicatorColorForTheme("#ffffff80", "light"), "rgba(15, 15, 15, 0.502)");
  assert.equal(indicatorColorForTheme("rgba(255, 255, 255, 1.000)", "light"), "#0f0f0f");
  // Colours that read on white, and the dark theme, are left as the script set them.
  assert.equal(indicatorColorForTheme("#ff9800", "light"), "#ff9800");
  assert.equal(indicatorColorForTheme("rgba(255, 0, 255, 0.1)", "light"), "rgba(255, 0, 255, 0.1)");
  assert.equal(indicatorColorForTheme("#ffffff", "dark"), "#ffffff");
  assert.equal(indicatorColorForTheme("transparent", "light"), "transparent");
});

test("light theme result keeps untouched outputs and their data arrays", () => {
  const rsiData = [{ time: 1, value: 50 }, { time: 2, value: 55 }];
  const cyclerData = [{ time: 1, value: 50, color: "#ffffff" }, { time: 2, value: 50, color: "#00ff00" }];
  const fillData = [{ time: 1, value: 30, base: 70, color: "rgba(255, 0, 255, 0.100)" }];
  const result: IndicatorResult = {
    id: "rsi",
    series: [
      { key: "RSI", color: "#ffffff", data: rsiData },
      { key: "Cycler", color: "#ffffff", data: cyclerData },
      { key: "Fill", color: "rgba(255, 0, 255, 0.100)", data: fillData, type: "baselineFill", band: true },
    ],
    labels: [
      { key: "a", price: 1, text: "on pane", color: "#ffffff" },
      { key: "b", price: 1, text: "on badge", color: "#ffffff", backgroundColor: "#f23645" },
    ],
    tables: [
      {
        key: "on the pane", position: "top_right", columns: 2, rows: 1, borderColor: "#ffffff", borderWidth: 1,
        cells: [
          { column: 0, row: 0, text: "50", color: "#ffffff" },
          { column: 1, row: 0, text: "50", color: "#ffffff", backgroundColor: "#f23645" },
        ],
      },
      {
        key: "on its background", position: "top_left", columns: 1, rows: 1, backgroundColor: "#1e222d",
        cells: [{ column: 0, row: 0, text: "50", color: "#ffffff" }],
      },
    ],
  };

  const light = indicatorResultForTheme(result, "light");
  assert.equal(light.series[0].color, "#0f0f0f");
  assert.equal(light.series[0].data, rsiData, "no point colour changed: same data array");
  assert.equal(light.series[1].data[0].color, "#0f0f0f");
  assert.equal(light.series[1].data[1], cyclerData[1]);
  assert.equal(light.series[2], result.series[2], "a fuchsia band fill reads on white");
  assert.equal(light.labels?.[0].color, "#0f0f0f");
  assert.equal(light.labels?.[1], result.labels?.[1], "text on its own background keeps its colour");
  assert.deepEqual(light.tables?.[0].cells.map((cell) => cell.color), ["#0f0f0f", "#ffffff"]);
  assert.equal(light.tables?.[0].borderColor, "#0f0f0f");
  assert.equal(light.tables?.[1], result.tables?.[1]);

  assert.equal(indicatorResultForTheme(result, "light"), light, "cached per runtime snapshot");
  assert.equal(indicatorResultForTheme(result, "dark"), result);
  const plain: IndicatorResult = { id: "macd", series: [{ key: "MACD", color: "#2962ff", data: [] }] };
  assert.equal(indicatorResultForTheme(plain, "light"), plain);
});

test("a white bgcolor() stays white on the light theme", () => {
  const result: IndicatorResult = {
    id: "zone",
    series: [{ key: "bg", type: "background", color: "#ffffff", data: [{ time: 1, value: 0, color: "#ffffff" }] }],
  };
  assert.equal(indicatorResultForTheme(result, "light"), result);
});
