import { expect, test, type Page } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

// Two separate-pane fixture indicators, added VSA first (the user's case:
// VSA above Better RSI in MarketLens, RSI above VSA on TradingView).
const PANE_INDICATORS = [
  { id: "ind_fixture_vsa", type: "fixture-vsa", name: "Fixture VSA", offset: 0 },
  { id: "ind_fixture_rsi", type: "fixture-rsi", name: "Fixture RSI", offset: 50 },
] as const;

async function paneOrder(page: Page) {
  return page.evaluate(() => {
    const harness = window.__chartInteractionTest;
    if (!harness) throw new Error("Chart test harness unavailable");
    const panes = harness.snapshot().paneBoxes;
    return Array.from(document.querySelectorAll<HTMLElement>("[data-indicator-pane-legend]"))
      .map((legend) => {
        const paneIndex = Number(legend.dataset.paneIndex);
        const pane = panes[paneIndex];
        return {
          id: legend.dataset.indicatorPaneLegend ?? "",
          paneIndex,
          height: Math.round(pane?.height ?? 0),
          aligned: pane != null && Math.abs(legend.getBoundingClientRect().top - pane.y - 4) <= 1,
        };
      })
      .sort((left, right) => left.paneIndex - right.paneIndex);
  });
}

async function paneBox(page: Page, index: number) {
  return page.evaluate((paneIndex) => {
    const box = window.__chartInteractionTest?.snapshot().paneBoxes[paneIndex];
    if (!box) throw new Error(`Pane ${paneIndex} unavailable`);
    return box;
  }, index);
}

test.describe("indicator pane order", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((indicators) => {
      // Seed once: a reload must read what the app saved, not this fixture.
      if (window.localStorage.getItem("indicators")) return;
      window.localStorage.setItem(
        "indicators",
        JSON.stringify(indicators.map(({ id, type, name }) => ({
          id,
          type,
          name,
          visible: true,
          separatePane: true,
        }))),
      );
    }, PANE_INDICATORS.map(({ id, type, name }) => ({ id, type, name })));
    await page.route("**/api/v1/indicator-runtime/**", async (route) => {
      const request = route.request();
      if (request.url().endsWith("/catalog")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            indicators: PANE_INDICATORS.map(({ type, name }) => ({
              type,
              name,
              shortTitle: name,
              overlay: false,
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
        return {
          result: {
            id: payload.indicatorId ?? fixture?.id ?? "fixture",
            series: [{
              key: "value",
              color: "#7e57c2",
              data: candles.map((candle, index) => ({
                time: candle.time,
                value: (fixture?.offset ?? 0) + (index % 20),
              })),
            }],
          },
          errors: [],
        };
      });
    });
    await page.goto("/?chartFixture=900&chartFixtureTail=500");
    await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  });

  test("Move pane up / down reorders panes, keeps their heights and survives reload", async ({ page }) => {
    await expect.poll(async () => (await paneOrder(page)).map((pane) => pane.id))
      .toEqual(["ind_fixture_vsa", "ind_fixture_rsi"]);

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
      return before.every((pane) => pane.aligned) ? before[0].height - before[1].height : 0;
    }).toBeGreaterThan(80);

    // Pane buttons show while the pointer is over the pane, as on TradingView:
    // the first indicator pane has only "Move pane down" (the price pane stays on top).
    const rsiPane = await paneBox(page, 2);
    await page.mouse.move(rsiPane.x + rsiPane.width / 2, rsiPane.y + rsiPane.height / 2);
    const rsiButtons = page.locator('[data-indicator-pane-buttons="ind_fixture_rsi"]');
    await expect(rsiButtons).toHaveAttribute("data-visible", "true");
    await expect(rsiButtons.getByRole("button", { name: "Move pane down" })).toHaveCount(0);
    const moveUp = rsiButtons.getByRole("button", { name: "Move pane up" });
    const buttonBox = await moveUp.boundingBox();
    expect(buttonBox).not.toBeNull();
    // 24x24, 4px below the pane top, left of the price scale.
    expect(Math.round(buttonBox!.height)).toBe(24);
    expect(Math.abs(buttonBox!.y - rsiPane.y - 4)).toBeLessThanOrEqual(1);
    expect(buttonBox!.x + buttonBox!.width).toBeLessThan(rsiPane.x + rsiPane.width);
    await moveUp.click();

    await expect.poll(async () => (await paneOrder(page)).map((pane) => pane.id))
      .toEqual(["ind_fixture_rsi", "ind_fixture_vsa"]);
    await expect.poll(async () => {
      const after = await paneOrder(page);
      return after.every((pane) => pane.aligned) &&
        Math.abs(after[0].height - before[1].height) <= 2 &&
        Math.abs(after[1].height - before[0].height) <= 2;
    }).toBe(true);
    const saved = await page.evaluate(() =>
      (JSON.parse(window.localStorage.getItem("indicators") ?? "[]") as Array<{ id: string }>)
        .map((item) => item.id));
    expect(saved).toEqual(["ind_fixture_rsi", "ind_fixture_vsa"]);

    await page.reload();
    await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
    await expect.poll(async () => (await paneOrder(page)).map((pane) => pane.id))
      .toEqual(["ind_fixture_rsi", "ind_fixture_vsa"]);

    // And back down again from the top indicator pane.
    const topPane = await paneBox(page, 1);
    await page.mouse.move(topPane.x + topPane.width / 2, topPane.y + topPane.height / 2);
    const topButtons = page.locator('[data-indicator-pane-buttons="ind_fixture_rsi"]');
    await expect(topButtons.getByRole("button", { name: "Move pane up" })).toHaveCount(0);
    await topButtons.getByRole("button", { name: "Move pane down" }).click();
    await expect.poll(async () => (await paneOrder(page)).map((pane) => pane.id))
      .toEqual(["ind_fixture_vsa", "ind_fixture_rsi"]);
  });
});
