import { expect, test } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

// One separate-pane indicator with a plot, an hline and a fill, the three
// row kinds of tradingview.com's indicator Style tab.
const INDICATOR = { id: "ind_fixture_style", type: "fixture-style", name: "Fixture Style" };
const STYLES = [
  {
    key: "plot_0", title: "Value", target: "plot", group: "Plots",
    defaultVisible: true, defaultColor: "#7e57c2", defaultLineWidth: 1, defaultLineStyle: 0,
    supportsColor: true, supportsLineWidth: true, supportsLineStyle: true,
    defaultPlotType: "line", supportsPlotType: true,
  },
  {
    key: "hline_0", title: "Upper Band", target: "hline", group: "Horizontal lines",
    defaultVisible: true, defaultColor: "#787b86", defaultLineWidth: 1, defaultLineStyle: 2,
    supportsColor: true, supportsLineWidth: true, supportsLineStyle: true,
    defaultPrice: 70, supportsPrice: true,
  },
  {
    key: "fill_0", title: "Background", target: "fill", group: "Fills",
    defaultVisible: true, defaultColor: "#7e57c21a",
    supportsColor: true, supportsLineWidth: false, supportsLineStyle: false,
  },
];

/** indicator("Fixture Style", timeframe = "D", timeframe_gaps = false) with an input. */
const INPUTS = [
  { key: "length", title: "Length", kind: "int", defaultValue: 9 },
  { key: "indicator.timeframe", title: "Timeframe", kind: "timeframe", defaultValue: "D", group: "Calculation" },
  { key: "indicator.timeframe_gaps", title: "Wait for timeframe closes", kind: "bool", defaultValue: false, group: "Calculation" },
];

let computedInputs: unknown[] = [];

test.beforeEach(async ({ page }) => {
  computedInputs = [];
  await page.addInitScript((indicator) => {
    if (window.localStorage.getItem("indicators")) return;
    window.localStorage.setItem(
      "indicators",
      JSON.stringify([{ ...indicator, visible: true, separatePane: true }]),
    );
  }, INDICATOR);
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    const definition = {
      type: INDICATOR.type,
      name: INDICATOR.name,
      shortTitle: INDICATOR.name,
      overlay: false,
      inputs: INPUTS,
      styles: STYLES,
      requiresHistoryContext: false,
      sourceAvailable: false,
    };
    const url = route.request().url();
    if (url.endsWith("/catalog")) {
      await route.fulfill({ json: { indicators: [definition], errors: [] } });
      return;
    }
    if (url.endsWith("/definition")) {
      await route.fulfill({ json: { definition, errors: [] } });
      return;
    }
    await fulfillIndicatorRuntimeCompute(route, (payload) => (computedInputs.push(payload.config?.inputValues), {
      result: {
        id: payload.indicatorId ?? INDICATOR.id,
        series: [{
          key: "value",
          color: "#7e57c2",
          plot: true,
          // The runtime answers the Style tab plot type (area: painted down to 0).
          ...((payload.config?.styleValues as Record<string, unknown> | undefined)?.["plot_0.plotType"] === "area"
            ? { plotStyle: "area" }
            : {}),
          data: (payload.candles ?? []).map((candle, index) => ({ time: candle.time, value: 50 + (index % 20) })),
        }],
      },
      errors: [],
    }));
  });
  await page.goto("/?chartFixture=900&chartFixtureTail=500");
  await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
});

test("indicator Style tab rows and colour pickers match TradingView", async ({ page }) => {
  const legend = page.locator(`[data-indicator-pane-legend="${INDICATOR.id}"]`);
  await expect(legend).toBeVisible({ timeout: 30_000 });
  await legend.hover();
  await legend.getByRole("button", { name: "Indicator settings" }).click();
  const dialog = page.getByRole("dialog", { name: `${INDICATOR.name} settings` });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("tab", { name: "Style", exact: true }).click();

  // tradingview.com: no "Plots" / "Fills" headings; every row has one
  // "Color" button 222px from the dialog edge, rows 50px apart. Plots and
  // hlines get the 75x34 colour + line button, fills a 34x34 one.
  await expect(dialog.getByText("Plots", { exact: true })).toHaveCount(0);
  const colors = dialog.getByRole("button", { name: "Color", exact: true });
  await expect(colors).toHaveCount(3);
  const dialogBox = (await dialog.boundingBox())!;
  const boxes = await Promise.all([0, 1, 2].map(async (index) => (await colors.nth(index).boundingBox())!));
  expect(boxes.map((box) => Math.round(box.x - dialogBox.x))).toEqual([222, 222, 222]);
  expect(boxes.map((box) => [Math.round(box.width), Math.round(box.height)])).toEqual([[75, 34], [75, 34], [34, 34]]);
  expect(Math.round(boxes[1].y - boxes[0].y)).toBe(50);
  await expect(dialog.getByRole("combobox", { name: /line width|line style/ })).toHaveCount(0);

  // The plot picker carries Thickness and Line style and stays open on a pick.
  await colors.nth(0).click();
  await expect(page.getByRole("radio", { name: "1px" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "Line", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "3px" }).click();
  await page.getByRole("radio", { name: "Dotted line" }).click();
  await expect(page.getByRole("radio", { name: "3px" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  // The hline's Pine dashed style (2) shows as "Dashed line".
  await colors.nth(1).click();
  await expect(page.getByRole("radio", { name: "Dashed line" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // The fill picker is palette + opacity only.
  await colors.nth(2).click();
  await expect(page.getByText("Opacity", { exact: true })).toBeVisible();
  await expect(page.getByText("Thickness", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate((id) => {
    const stored = JSON.parse(window.localStorage.getItem("indicators") ?? "[]") as Array<{
      id: string;
      styleValues?: Record<string, unknown>;
    }>;
    return stored.find((item) => item.id === id)?.styleValues ?? null;
  }, INDICATOR.id)).toMatchObject({ "plot_0.lineWidth": 3, "plot_0.lineStyle": 1 });
});

test("indicator Style tab plot-type menu and hline level match TradingView", async ({ page }) => {
  const legend = page.locator(`[data-indicator-pane-legend="${INDICATOR.id}"]`);
  await expect(legend).toBeVisible({ timeout: 30_000 });
  const paneRange = () => page.evaluate(() => window.__chartInteractionTest?.snapshot().priceScaleRanges[1] ?? null);
  await expect.poll(async () => (await paneRange())?.from ?? null).toBeGreaterThan(40);

  await legend.hover();
  await legend.getByRole("button", { name: "Indicator settings" }).click();
  const dialog = page.getByRole("dialog", { name: `${INDICATOR.name} settings` });
  await dialog.getByRole("tab", { name: "Style", exact: true }).click();
  const dialogBox = (await dialog.boundingBox())!;

  // Plot row: 34x34 plot-type button 8px after the 75px colour button (x=305).
  const plotType = dialog.getByRole("combobox", { name: "Plot type" });
  const plotTypeBox = (await plotType.boundingBox())!;
  expect([Math.round(plotTypeBox.x - dialogBox.x), Math.round(plotTypeBox.width), Math.round(plotTypeBox.height)]).toEqual([305, 34, 34]);
  // Hline row: 100x34 level box at x=305.
  const level = dialog.getByRole("spinbutton", { name: "Upper Band level" });
  const levelBox = (await level.locator("xpath=..").boundingBox())!;
  expect([Math.round(levelBox.x - dialogBox.x), Math.round(levelBox.width), Math.round(levelBox.height)]).toEqual([305, 100, 34]);
  await expect(level).toHaveValue("70");
  // Chevrons only while hovered / focused; a click steps 1 and keeps the focus.
  const increase = dialog.getByRole("button", { name: "Increase" });
  await expect(increase).toBeHidden();
  await level.hover();
  await expect(increase).toBeVisible();
  await increase.click();
  await expect(level).toHaveValue("71");
  await expect(level).toBeFocused();
  await level.press("ArrowDown");
  await expect(level).toHaveValue("70");

  // Menu: 203px card, "Price line" switch (stays open), eleven plot types.
  await plotType.click();
  const menu = page.locator(".tv-plot-type-menu");
  await expect(menu).toBeVisible();
  const menuBox = (await menu.boundingBox())!;
  expect([Math.round(menuBox.width), Math.round(menuBox.height)]).toEqual([203, 409]);
  await expect(page.getByRole("option")).toHaveText([
    "Line", "Line with breaks", "Step line", "Step line with breaks", "Step line with diamonds",
    "Histogram", "Cross", "Area", "Area with breaks", "Columns", "Circles",
  ]);
  await expect(page.getByRole("option", { name: "Line", exact: true })).toHaveAttribute("aria-selected", "true");
  const priceLine = page.getByRole("switch", { name: "Price line" });
  const track = priceLine.locator(".tv-switch");
  const trackColor = () => track.evaluate((node) => getComputedStyle(node).backgroundColor);
  // tradingview.com switch: off #636363, on #f2f2f2.
  await expect.poll(trackColor).toBe("rgb(99, 99, 99)");
  await priceLine.click();
  await expect(priceLine).toHaveAttribute("aria-checked", "true");
  await page.mouse.move(0, 0);
  await expect.poll(trackColor).toBe("rgb(242, 242, 242)");
  await expect(menu).toBeVisible();
  await page.getByRole("option", { name: "Area", exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(dialog).toBeVisible();

  await level.fill("75");
  await level.blur();
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate((id) => {
    const stored = JSON.parse(window.localStorage.getItem("indicators") ?? "[]") as Array<{
      id: string;
      styleValues?: Record<string, unknown>;
    }>;
    return stored.find((item) => item.id === id)?.styleValues ?? null;
  }, INDICATOR.id)).toEqual({ "plot_0.plotType": "area", "plot_0.priceLine": true, "hline_0.price": 75 });
  // An area plot keeps 0 in the pane's autoscale, like tradingview.com.
  await expect.poll(async () => (await paneRange())?.from ?? null).toBeLessThanOrEqual(0);
});

test("indicator settings open on the tab used last, also after a reload", async ({ page }) => {
  const legend = page.locator(`[data-indicator-pane-legend="${INDICATOR.id}"]`);
  const dialog = page.getByRole("dialog", { name: `${INDICATOR.name} settings` });
  const openOn = async (name: string) => {
    await expect(legend).toBeVisible({ timeout: 30_000 });
    await legend.hover();
    await legend.getByRole("button", { name: "Indicator settings" }).click();
    await expect(dialog.getByRole("tab", { selected: true })).toHaveText(name);
  };
  await openOn("Inputs");
  await dialog.getByRole("tab", { name: "Visibility" }).click();
  await page.keyboard.press("Escape");
  await openOn("Visibility");
  await page.reload();
  await openOn("Visibility");
});

test("the timeframe of the declaration is a field of the Inputs tab", async ({ page }) => {
  const legend = page.locator(`[data-indicator-pane-legend="${INDICATOR.id}"]`);
  await expect(legend).toBeVisible({ timeout: 30_000 });
  const open = async () => {
    await legend.hover();
    await legend.getByRole("button", { name: "Indicator settings" }).click();
    const dialog = page.getByRole("dialog", { name: `${INDICATOR.name} settings` });
    await dialog.getByRole("tab", { name: "Inputs", exact: true }).click();
    return dialog;
  };
  let dialog = await open();
  // Pine manual, "Declaration statements": a "Calculation" group after the script's own inputs.
  const rows = (await dialog.innerText()).split("\n").map((line) => line.trim());
  const order = ["Length", "Timeframe", "Wait for timeframe closes"].map((title) => rows.indexOf(title));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await expect(dialog.getByText("Calculation", { exact: true })).toBeVisible();
  const timeframe = dialog.getByRole("combobox");
  const waits = dialog.getByRole("checkbox", { name: "Wait for timeframe closes" });
  // The button holds every label, for its width, and the chosen one last.
  await expect(timeframe).toHaveText(/1 month1 day$/);
  await expect(waits).not.toBeChecked();

  await timeframe.click();
  await expect(page.getByRole("option").first()).toHaveText("Chart");
  await page.getByRole("option", { name: "4 hours", exact: true }).click();
  await waits.check();
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => computedInputs.at(-1)).toEqual({
    length: 9, "indicator.timeframe": "240", "indicator.timeframe_gaps": true,
  });

  dialog = await open();
  await expect(dialog.getByRole("combobox")).toHaveText(/1 month4 hours$/);
  await expect(dialog.getByRole("checkbox", { name: "Wait for timeframe closes" })).toBeChecked();
});
