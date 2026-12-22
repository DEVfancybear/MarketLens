import { expect, test } from "@playwright/test";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

const FAILING = { type: "fixture-failing", name: "Fixture Failing", overlay: false };
const WORKING = { type: "fixture-working", name: "Fixture Working", overlay: false };
const MESSAGE = "line 12: a script with a timeframe in its declaration cannot use label objects";

test("a script that fails says why behind its title, like TradingView's", async ({ page }) => {
  let failing = true;
  await page.addInitScript((definitions) => {
    window.localStorage.setItem("ui", JSON.stringify({ theme: "dark" }));
    window.localStorage.setItem("indicators", JSON.stringify(definitions.map(({ type, name }) => ({
      id: `ind_${type}`, type, name, visible: true, separatePane: true,
    }))));
  }, [FAILING, WORKING]);
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    if (!route.request().url().endsWith("/catalog")) {
      await fulfillIndicatorRuntimeCompute(route, ({ indicatorId, indicatorType, candles = [] }) =>
        failing && indicatorType === FAILING.type
          ? { result: { id: indicatorId, series: [] }, errors: [{ message: MESSAGE }] }
          : {
              result: {
                id: indicatorId,
                series: [{ key: "value", color: "#7e57c2", data: candles.map(({ time, close }) => ({ time, value: close })) }],
              },
              errors: [],
            });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        indicators: [FAILING, WORKING].map((definition) => ({
          ...definition, shortTitle: definition.name, inputs: [], styles: [], requiresHistoryContext: false, sourceAvailable: false,
        })),
        errors: [],
      }),
    });
  });
  await page.goto("/?chartFixture=900&chartFixtureTail=500", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__chartInteractionTest));

  const sign = page.getByRole("button", { name: "Runtime error" });
  await expect(sign).toHaveCount(1, { timeout: 20_000 });
  await expect(sign).toHaveAttribute("data-indicator-error", `ind_${FAILING.type}`);
  // Behind the title, in its row, 18 px.
  const title = (await page.getByText(FAILING.name, { exact: true }).first().boundingBox())!;
  const box = (await sign.boundingBox())!;
  expect(box.width).toBe(18);
  expect(box.height).toBe(18);
  expect(box.x - (title.x + title.width)).toBeLessThan(8);
  expect(box.x).toBeGreaterThanOrEqual(title.x + title.width);
  expect(Math.abs(box.y + 9 - (title.y + title.height / 2))).toBeLessThan(2);

  const card = page.getByRole("dialog", { name: "Runtime error" });
  await sign.click();
  await expect(card).toContainText(MESSAGE);
  // The second pane of a short chart opens it upwards where there is no room below.
  const place = (await card.boundingBox())!;
  expect(place.width).toBeLessThanOrEqual(344);
  expect(place.y + place.height).toBeLessThanOrEqual(900);
  await sign.click();
  await expect(card).toHaveCount(0);
  await sign.click();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await sign.click();
  await page.mouse.click(700, 250);
  await expect(card).toHaveCount(0);

  // The next run succeeds (retried after 15 s): the sign goes.
  failing = false;
  await expect(sign).toHaveCount(0, { timeout: 25_000 });
});
