import { expect, test, type Locator, type Page } from "@playwright/test";
import type { DrawingInteractionTestHarness } from "../../src/components/chart/drawing/testing/testHarnessTypes";
import { ownPhase2Indicators, phase2PanesSettled } from "./ownMarket";

declare global {
  interface Window {
    __drawingInteractionTest?: DrawingInteractionTestHarness;
  }
}

/** Size of the settings dialog and place of the floating toolbar's menus (TradingView, 2026-12-22). */
const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500&chartBenchmarkProfile=phase2";

async function draw(page: Page, group: string, tool: string, count: number) {
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[0]);
  const at = (index: number) => ({
    x: pane.x + pane.width * (0.2 + index * 0.12),
    y: pane.y + pane.height * (index % 2 ? 0.45 : 0.65),
  });
  await page.locator("[data-drawing-toolbar]").getByRole("button", { name: group, exact: true }).click();
  await page.locator(`[data-drawing-tool-id="${tool}"]`).click();
  for (let index = 0; index < count; index++) await page.mouse.click(at(index).x, at(index).y);
  const editor = page.locator("[data-inline-text-editor]");
  if (tool === "text") {
    await editor.fill("abc");
    await editor.press("Escape");
  }
  await expect.poll(() => page.evaluate(() => window.__drawingInteractionTest!.snapshot().drawings.length)).toBe(1);
}

/** Controls that stick out of the dialog or are cut by it. */
const outside = (dialog: Locator) => dialog.evaluate((root) => {
  const frame = root.getBoundingClientRect();
  return [...root.querySelectorAll("button, input, textarea, label, [role=tab]")]
    .filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && (box.right > frame.right + 0.5 || box.left < frame.left - 0.5);
    })
    .map((node) => node.getAttribute("aria-label") ?? node.textContent);
});

test.beforeEach(async ({ page }) => {
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await ownPhase2Indicators(page);
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest && window.__chartInteractionTest));
  await phase2PanesSettled(page);
  await page.evaluate(() => window.__drawingInteractionTest?.clear());
});

for (const [group, tool, points, style] of [
  ["Trend tools", "trendline", 2, 380],
  ["Gann and Fibonacci tools", "fibRetracement", 2, 452],
] as const) {
  test(`${tool} settings keep TradingView's width on every tab`, async ({ page }) => {
    await draw(page, group, tool, points);
    await page.getByRole("button", { name: "Settings", exact: true }).last().click();
    const dialog = page.getByRole("dialog");
    for (const tab of await dialog.getByRole("tab").all()) {
      await tab.click();
      const name = await tab.innerText();
      const expected = name === "Visibility" ? 453 : name === "Style" ? style : 380;
      expect(Math.round((await dialog.boundingBox())!.width), name).toBe(expected);
      expect(await outside(dialog), name).toEqual([]);
    }
  });
}

test("floating toolbar menus open at their own button", async ({ page }) => {
  await draw(page, "Annotation tools", "text", 1);
  const menu = page.locator("[data-drawing-toolbar-popover]");
  for (const name of ["Templates", "Font size", "More"]) {
    const button = page.locator("[data-drawing-toolbar]").getByRole("button", { name, exact: true }).last();
    await button.click();
    const from = (await button.boundingBox())!;
    const box = (await menu.boundingBox())!;
    const centred = name === "More";
    expect(Math.abs(box.x - (from.x + (centred ? from.width / 2 : 0))), name).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y - (from.y + (centred ? from.height / 2 : from.height + 2))), name).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    if (await menu.count()) await button.click();
  }
});
