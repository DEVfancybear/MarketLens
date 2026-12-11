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
  },
  {
    key: "hline_0", title: "Upper Band", target: "hline", group: "Horizontal lines",
    defaultVisible: true, defaultColor: "#787b86", defaultLineWidth: 1, defaultLineStyle: 2,
    supportsColor: true, supportsLineWidth: true, supportsLineStyle: true,
  },
  {
    key: "fill_0", title: "Background", target: "fill", group: "Fills",
    defaultVisible: true, defaultColor: "#7e57c21a",
    supportsColor: true, supportsLineWidth: false, supportsLineStyle: false,
  },
];

test.beforeEach(async ({ page }) => {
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
      inputs: [],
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
    await fulfillIndicatorRuntimeCompute(route, (payload) => ({
      result: {
        id: payload.indicatorId ?? INDICATOR.id,
        series: [{
          key: "value",
          color: "#7e57c2",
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
