import { expect, test, type Page } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

// Two separate-pane fixture indicators, added VSA first (the user's case:
// VSA above Better RSI in MarketLens, RSI above VSA on TradingView), and an
// overlay. RSI and the overlay draw a Pine label at their last value; the
// overlay also draws a table.
const PANE_INDICATORS = [
  { id: "ind_fixture_vsa", type: "fixture-vsa", name: "Fixture VSA", offset: 0, overlay: false },
  { id: "ind_fixture_rsi", type: "fixture-rsi", name: "Fixture RSI", offset: 50, overlay: false },
  { id: "ind_fixture_ema", type: "fixture-ema", name: "Fixture EMA", offset: 0, overlay: true },
] as const;

/** Panes top to bottom ("price" = the price pane) with heights in px. */
async function paneOrder(page: Page) {
  return page.evaluate(() => {
    const harness = window.__chartInteractionTest;
    if (!harness) return []; // right after a reload: poll again
    const panes = harness.snapshot().paneBoxes;
    const legends = new Map(
      Array.from(document.querySelectorAll<HTMLElement>("[data-indicator-pane-legend]"))
        .map((legend) => [Number(legend.dataset.paneIndex), legend] as const),
    );
    return panes.map((pane, paneIndex) => {
      const legend = legends.get(paneIndex);
      return {
        id: legend?.dataset.indicatorPaneLegend ?? "price",
        height: Math.round(pane.height),
        aligned: legend == null || Math.abs(legend.getBoundingClientRect().top - pane.y - 4) <= 1,
      };
    });
  });
}

const ids = async (page: Page) => (await paneOrder(page)).map((pane) => pane.id);

async function paneBox(page: Page, index: number) {
  return page.evaluate((paneIndex) => {
    const box = window.__chartInteractionTest?.snapshot().paneBoxes[paneIndex];
    if (!box) throw new Error(`Pane ${paneIndex} unavailable`);
    return box;
  }, index);
}

/** Hover a pane (by id) and return its pane-button bar. */
async function hoverPane(page: Page, id: string) {
  const index = (await ids(page)).indexOf(id);
  const box = await paneBox(page, index);
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 20));
  const buttons = page.locator(`[data-pane-buttons="${id}"]`);
  await expect(buttons).toHaveAttribute("data-visible", "true");
  return buttons;
}

async function buttonTitles(buttons: ReturnType<Page["locator"]>) {
  return buttons.locator("button").evaluateAll((items) => items.map((item) => item.getAttribute("title")));
}

const VSA = "ind_fixture_vsa";
const RSI = "ind_fixture_rsi";
const EMA = "ind_fixture_ema";

test.describe("indicator pane order", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((indicators) => {
      // Seed once: a reload must read what the app saved, not this fixture.
      if (window.localStorage.getItem("indicators")) return;
      window.localStorage.setItem(
        "indicators",
        JSON.stringify(indicators.map(({ id, type, name, overlay }) => ({
          id,
          type,
          name,
          visible: true,
          separatePane: !overlay,
        }))),
      );
    }, PANE_INDICATORS.map(({ id, type, name, overlay }) => ({ id, type, name, overlay })));
    await page.route("**/api/v1/indicator-runtime/**", async (route) => {
      const request = route.request();
      if (request.url().endsWith("/catalog")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            indicators: PANE_INDICATORS.map(({ type, name, overlay }) => ({
              type,
              name,
              shortTitle: name,
              overlay,
              inputs: [],
              styles: [],
              requiresHistoryContext: false,
              sourceAvailable: false,
            })),
            errors: [],
          }),
        });
        return;
      }
      await fulfillIndicatorRuntimeCompute(route, (payload) => {
        const fixture = PANE_INDICATORS.find((item) => item.type === payload.indicatorType);
        const candles = payload.candles ?? [];
        const data = candles.map((candle, index) => ({
          time: candle.time,
          value: fixture?.overlay ? candle.close : (fixture?.offset ?? 0) + (index % 20),
        }));
        const last = data.at(-1);
        const labelled = fixture && fixture.type !== "fixture-vsa" && last ? fixture : null;
        return {
          result: {
            id: payload.indicatorId ?? fixture?.id ?? "fixture",
            series: [{ key: "value", color: "#7e57c2", data }],
            ...(labelled && last
              ? {
                  labels: [{
                    key: `${labelled.id}:last`,
                    price: last.value,
                    time: last.time,
                    text: `${labelled.name} label`,
                    color: "#ffffff",
                    backgroundColor: "#2962ff",
                  }],
                }
              : {}),
            ...(fixture?.overlay
              ? {
                  dashboard: {
                    key: `${fixture.id}:table`,
                    title: `${fixture.name} table`,
                    position: "Bottom Left",
                    rows: [{ label: "Bars", value: String(data.length) }],
                  },
                }
              : {}),
          },
          errors: [],
        };
      });
    });
    await page.goto("/?chartFixture=900&chartFixtureTail=500");
    await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  });

  test("Move pane up / down reorders panes, the price pane too, and survives reload", async ({ page }) => {
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);

    // Resize like a user: drag the VSA/RSI separator 60px down.
    const vsaPane = await paneBox(page, 1);
    const separatorY = vsaPane.y + vsaPane.height;
    await page.mouse.move(vsaPane.x + vsaPane.width / 2, separatorY);
    await page.mouse.down();
    await page.mouse.move(vsaPane.x + vsaPane.width / 2, separatorY + 60, { steps: 8 });
    await page.mouse.up();
    let before: Awaited<ReturnType<typeof paneOrder>> = [];
    await expect.poll(async () => {
      before = await paneOrder(page);
      // Legends follow a dragged separator (they stayed put before 2026-12-10).
      return before.every((pane) => pane.aligned) ? before[1].height - before[2].height : 0;
    }).toBeGreaterThan(80);

    // TradingView (measured 2026-12-10): the last indicator pane has up, delete,
    // collapse and maximize; 24x24 buttons 4px below the pane top.
    const rsiButtons = await hoverPane(page, RSI);
    expect(await buttonTitles(rsiButtons))
      .toEqual(["Move pane up", "Delete pane", "Collapse pane", "Maximize pane"]);
    const moveUp = rsiButtons.getByRole("button", { name: "Move pane up" });
    const rsiPane = await paneBox(page, 2);
    const buttonBox = await moveUp.boundingBox();
    expect(Math.round(buttonBox!.height)).toBe(24);
    expect(Math.abs(buttonBox!.y - rsiPane.y - 4)).toBeLessThanOrEqual(1);
    expect(buttonBox!.x + buttonBox!.width).toBeLessThan(rsiPane.x + rsiPane.width);
    await moveUp.click();

    await expect.poll(() => ids(page)).toEqual(["price", RSI, VSA]);
    await expect.poll(async () => {
      const after = await paneOrder(page);
      return after.every((pane) => pane.aligned) &&
        Math.abs(after[1].height - before[2].height) <= 2 &&
        Math.abs(after[2].height - before[1].height) <= 2;
    }).toBe(true);

    // The price pane has only "Move pane down" and "Maximize pane" on top.
    const priceButtons = await hoverPane(page, "price");
    expect(await buttonTitles(priceButtons)).toEqual(["Move pane down", "Maximize pane"]);
    await priceButtons.getByRole("button", { name: "Move pane down" }).click();
    await expect.poll(() => ids(page)).toEqual([RSI, "price", VSA]);
    // The series legend and price overlays follow the price pane.
    await expect.poll(async () => page.evaluate(() => {
      const panes = window.__chartInteractionTest!.snapshot().paneBoxes;
      const frame = document.querySelector<HTMLElement>("[data-price-pane-frame]")!.getBoundingClientRect();
      const hud = document.querySelector<HTMLElement>(".chart-hud")!.getBoundingClientRect();
      return Math.abs(frame.top - panes[1].y) <= 1 && hud.top > panes[1].y && hud.top < panes[1].y + 20;
    })).toBe(true);

    await page.reload();
    await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
    await expect.poll(() => ids(page)).toEqual([RSI, "price", VSA]);

    // Ctrl+Z restores the price pane on top; Ctrl+Y redoes it.
    await (await hoverPane(page, "price")).getByRole("button", { name: "Move pane up" }).click();
    await expect.poll(() => ids(page)).toEqual(["price", RSI, VSA]);
    await page.keyboard.press("Control+z");
    await expect.poll(() => ids(page)).toEqual([RSI, "price", VSA]);
    await page.keyboard.press("Control+y");
    await expect.poll(() => ids(page)).toEqual(["price", RSI, VSA]);
  });

  test("Collapse, maximize and delete panes like TradingView, with undo", async ({ page }) => {
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);
    const heights = async () => (await paneOrder(page)).map((pane) => pane.height);
    const initial = await heights();

    // Collapse: the pane keeps only its 33px legend row; the others share the rest.
    await (await hoverPane(page, VSA)).getByRole("button", { name: "Collapse pane" }).click();
    await expect.poll(async () => (await heights())[1]).toBe(33);
    const collapsed = await heights();
    expect(Math.abs(collapsed[0] / collapsed[2] - initial[0] / initial[2])).toBeLessThan(0.05);
    expect(await buttonTitles(await hoverPane(page, VSA)))
      .toEqual(["Move pane up", "Move pane down", "Delete pane", "Restore pane", "Maximize pane"]);
    // Collapsed panes stay collapsed when the chart is resized.
    await page.setViewportSize({ width: 1280, height: 860 });
    await expect.poll(async () => (await heights())[1]).toBe(33);

    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await heights())[1]).toBeGreaterThan(60);
    await page.keyboard.press("Control+y");
    await expect.poll(async () => (await heights())[1]).toBe(33);
    await (await hoverPane(page, VSA)).getByRole("button", { name: "Restore pane" }).click();
    await expect.poll(async () => (await heights())[1]).toBeGreaterThan(60);

    // Maximize: only that pane shows; the series legend hides with the price pane.
    await (await hoverPane(page, RSI)).getByRole("button", { name: "Maximize pane" }).click();
    await expect.poll(async () => {
      const values = await heights();
      return values[0] <= 2 && values[1] <= 2 && values[2] > 500;
    }).toBe(true);
    // TradingView hides the other panes entirely: no 2 px strip of squashed
    // candles above the maximized pane (Lightweight Charts' minimum height).
    const chartTop = await page.getByTestId("price-chart-root").evaluate((root) => root.getBoundingClientRect().top);
    await expect.poll(async () => Math.abs((await paneBox(page, 2)).y - chartTop)).toBeLessThanOrEqual(1);
    expect((await heights()).slice(0, 2)).toEqual([0, 0]);
    await expect(page.locator(".chart-hud")).toBeHidden();
    await expect(page.locator(`[data-indicator-pane-legend="${VSA}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-indicator-pane-legend="${RSI}"]`)).toBeVisible();
    const maximizedButtons = await hoverPane(page, RSI);
    expect(await buttonTitles(maximizedButtons)).toEqual(["Move pane up", "Restore pane"]);
    await maximizedButtons.getByRole("button", { name: "Restore pane" }).click();
    await expect.poll(async () => (await heights())[2]).toBeLessThan(300);
    await expect(page.locator(".chart-hud")).toBeVisible();

    // A collapsed pane is drawn in full while maximized and is collapsed
    // again after Restore (user report 2026-12-14: an empty Better RSI pane).
    const rsiDrawn = () => page.evaluate(
      () => (window.__chartInteractionTest?.snapshot().paneSeriesPointCounts[2] ?? []).length > 0,
    );
    await (await hoverPane(page, RSI)).getByRole("button", { name: "Collapse pane" }).click();
    await expect.poll(async () => (await heights())[2]).toBe(33);
    await expect.poll(rsiDrawn).toBe(false);
    await (await hoverPane(page, RSI)).getByRole("button", { name: "Maximize pane" }).click();
    await expect.poll(async () => (await heights())[2]).toBeGreaterThan(500);
    await expect.poll(rsiDrawn).toBe(true);
    await (await hoverPane(page, RSI)).getByRole("button", { name: "Restore pane" }).click();
    await expect.poll(async () => (await heights())[2]).toBe(33);
    await expect.poll(rsiDrawn).toBe(false);
    await (await hoverPane(page, RSI)).getByRole("button", { name: "Restore pane" }).click();
    await expect.poll(async () => (await heights())[2]).toBeGreaterThan(60);

    // Delete pane removes the indicator; Ctrl+Z brings it back in place.
    await (await hoverPane(page, VSA)).getByRole("button", { name: "Delete pane" }).click();
    await expect.poll(() => ids(page)).toEqual(["price", RSI]);
    await page.keyboard.press("Control+z");
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);
  });

  test("legend More > Move to merges panes and splits them like TradingView, with undo", async ({ page }) => {
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);
    const moveTo = async (name: string, target: string) => {
      const row = page.locator("[data-indicator-legend] .group").filter({ hasText: name }).first();
      await row.hover();
      await row.getByRole("button", { name: "More" }).click();
      const menu = page.getByRole("menu", { name: "Indicator actions" });
      await menu.getByRole("menuitem", { name: "Move to" }).hover();
      const items = menu.locator('[role="menu"] [role="menuitem"]');
      const labels = await items.allTextContents();
      await items.filter({ hasText: target }).click();
      return labels.map((label) => label.trim());
    };
    const legendRows = (paneKey: string) =>
      page.locator(`[data-indicator-pane-legend="${paneKey}"] .group`).allTextContents();

    // RSI (last pane) offers only "Existing pane above"; it joins the VSA pane.
    expect(await moveTo("Fixture RSI", "Existing pane above")).toEqual(["Existing pane above"]);
    await expect.poll(() => ids(page)).toEqual(["price", VSA]);
    expect((await legendRows(VSA)).map((text) => text.match(/^Fixture (VSA|RSI)/)?.[0]))
      .toEqual(["Fixture VSA", "Fixture RSI"]);
    // TradingView keeps the remaining shares: 2:1.
    await expect.poll(async () => {
      const [price, merged] = (await paneOrder(page)).map((pane) => pane.height);
      return Math.abs(price / merged - 2) < 0.05;
    }).toBe(true);

    // Saved with the indicators: survives a reload.
    await page.reload();
    await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
    await expect.poll(() => ids(page)).toEqual(["price", VSA]);

    // From a shared pane: existing above (price pane), new above, new below.
    expect(await moveTo("Fixture RSI", "New pane below"))
      .toEqual(["Existing pane above", "New pane above", "New pane below"]);
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);

    // VSA into the price pane: listed in the price pane legend, one pane less.
    await moveTo("Fixture VSA", "Existing pane above");
    await expect.poll(() => ids(page)).toEqual(["price", RSI]);
    await expect(page.locator("[data-price-pane-frame] [data-indicator-legend]")).toContainText("Fixture VSA");

    // Ctrl+Z puts VSA back in its own pane, Ctrl+Y redoes.
    await page.keyboard.press("Control+z");
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);
    await page.keyboard.press("Control+y");
    await expect.poll(() => ids(page)).toEqual(["price", RSI]);
  });

  test("Pine labels and tables are drawn in their indicator's pane, on its scale", async ({ page }) => {
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);
    /** The panes that draw a text, in a label or in a cell of a table. */
    const placement = async (text: string) => {
      const drawn = await page.evaluate((needle) => window.__chartInteractionTest!.snapshot().paneTexts.map(
        ({ labels, tables }) => labels.some(({ label }) => label.text === needle) ||
          tables.some(({ cells }) => cells.some((cell) => cell.text === needle)),
      ), text);
      const panes = await ids(page);
      return panes.filter((_, index) => drawn[index]);
    };
    /** The rows of a pane, as parts of its height, that hold the background of the labels. */
    const labelRows = (paneIndex: number) => page.evaluate((index) => {
      const pane = window.__chartInteractionTest!.snapshot().paneBoxes[index];
      const rows: number[] = [];
      for (const canvas of document.querySelectorAll<HTMLCanvasElement>(".tv-lightweight-charts canvas")) {
        const rect = canvas.getBoundingClientRect();
        if (Math.abs(rect.y - pane.y) > 2 || Math.abs(rect.height - pane.height) > 2 || rect.width < 200) continue;
        const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        for (let at = 0; at < data.length; at += 4) {
          if (data[at] === 41 && data[at + 1] === 98 && data[at + 2] === 255) {
            rows.push(Math.floor(at / 4 / canvas.width) / canvas.height);
          }
        }
      }
      return rows.length < 100 ? null : { top: Math.min(...new Set(rows)), bottom: Math.max(...new Set(rows)) };
    }, paneIndex);

    // The overlay's label and table on the price pane, RSI's label in its pane
    // (pane indicators had no labels before 2026-12-10).
    await expect.poll(() => placement("Fixture EMA label")).toEqual(["price"]);
    await expect.poll(() => placement("Fixture EMA table")).toEqual(["price"]);
    await expect.poll(() => placement("Fixture RSI label")).toEqual([RSI]);
    // RSI's label sits on RSI's last value (its own scale), not on a price.
    await expect.poll(() => labelRows(2)).not.toBeNull();
    const rsiLabel = (await labelRows(2))!;
    // The line ends at the pane's highest value, a tenth below its top.
    expect(rsiLabel.bottom).toBeGreaterThan(0.05);
    expect(rsiLabel.bottom).toBeLessThan(0.3);

    const moveTo = async (name: string, target: string) => {
      const row = page.locator("[data-indicator-legend] .group").filter({ hasText: name }).first();
      await row.hover();
      await row.getByRole("button", { name: "More" }).click();
      const menu = page.getByRole("menu", { name: "Indicator actions" });
      await menu.getByRole("menuitem", { name: "Move to" }).hover();
      await menu.locator('[role="menu"] [role="menuitem"]').filter({ hasText: target }).click();
    };

    // The user's case: an overlay moved to its own pane keeps its label and table.
    await moveTo("Fixture EMA", "New pane below");
    await expect.poll(() => ids(page)).toEqual(["price", EMA, VSA, RSI]);
    await expect.poll(() => placement("Fixture EMA label")).toEqual([EMA]);
    await expect.poll(() => placement("Fixture EMA table")).toEqual([EMA]);

    // RSI merged into the VSA pane: its label moves with it.
    await moveTo("Fixture RSI", "Existing pane above");
    await expect.poll(() => placement("Fixture RSI label")).toEqual([VSA]);

    // A collapsed pane shows its legend row only.
    await (await hoverPane(page, EMA)).getByRole("button", { name: "Collapse pane" }).click();
    await expect.poll(() => placement("Fixture EMA label")).toEqual([]);
    await expect.poll(() => placement("Fixture EMA table")).toEqual([]);
  });

  test("a second indicator in a pane gets a left price axis for every pane, like TradingView", async ({ page }) => {
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);
    /** Left axis width, plot left edges of the panes, and where the overlays start. */
    const layout = () => page.evaluate(() => {
      const chart = document.querySelector<HTMLElement>("[data-price-pane-frame]")?.parentElement;
      const rows = Array.from(chart?.querySelectorAll<HTMLTableRowElement>("table tr") ?? [])
        .filter((row) => row.children.length === 3 && row.querySelector("canvas"));
      const plotLefts = rows.map((row) => Math.round((row.children[1] as HTMLElement).getBoundingClientRect().left));
      const leftAxis = Math.round((rows[0]?.children[0] as HTMLElement | undefined)?.getBoundingClientRect().width ?? 0);
      const left = (selector: string) => {
        const element = document.querySelector<HTMLElement>(selector);
        return element ? Math.round(element.getBoundingClientRect().left) : null;
      };
      return {
        leftAxis,
        plotLefts: [...new Set(plotLefts)],
        frame: left("[data-price-pane-frame]"),
        drawingCanvas: left("[data-drawing-canvas]"),
        paneLegend: left(`[data-indicator-pane-legend]`),
        seriesLegend: left(".chart-hud"),
      };
    });
    const before = await layout();
    expect(before.leftAxis).toBe(0);
    expect(before.plotLefts).toHaveLength(1);
    expect(before.frame).toBe(before.plotLefts[0]);

    const row = page.locator("[data-indicator-legend] .group").filter({ hasText: "Fixture RSI" }).first();
    await row.hover();
    await row.getByRole("button", { name: "More" }).click();
    const menu = page.getByRole("menu", { name: "Indicator actions" });
    await menu.getByRole("menuitem", { name: "Move to" }).hover();
    await menu.locator('[role="menu"] [role="menuitem"]').filter({ hasText: "Existing pane above" }).click();
    await expect.poll(() => ids(page)).toEqual(["price", VSA]);

    // One left axis column for every pane; drawings, alerts, labels and
    // legends start after it, as on TradingView.
    await expect.poll(async () => (await layout()).leftAxis).toBeGreaterThan(30);
    await expect.poll(async () => {
      const after = await layout();
      return after.plotLefts.length === 1 &&
        after.frame === after.plotLefts[0] &&
        after.drawingCanvas === after.plotLefts[0] &&
        after.paneLegend != null && after.paneLegend - after.plotLefts[0] === 4 &&
        after.seriesLegend != null && after.seriesLegend - after.plotLefts[0] === 8;
    }).toBe(true);
    // Dragging the left axis scales RSI's scale, like the right axis.
    const merged = await paneBox(page, 1);
    const axisX = (await layout()).plotLefts[0] - 20;
    await page.mouse.move(axisX, merged.y + merged.height / 2);
    await page.mouse.down();
    await page.mouse.move(axisX, merged.y + merged.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() =>
      window.__chartInteractionTest?.snapshot().leftPriceScaleAutoScale[1])).toBe(false);

    // Undo: back to one indicator per pane, no left axis.
    await page.keyboard.press("Control+z");
    await expect.poll(() => ids(page)).toEqual(["price", VSA, RSI]);
    await expect.poll(async () => (await layout()).leftAxis).toBe(0);
    await expect.poll(async () => (await layout()).frame).toBe(before.frame);
  });
});
