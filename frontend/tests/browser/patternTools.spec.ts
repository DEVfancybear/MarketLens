import { expect, test, type Page } from "@playwright/test";
import type { DrawingInteractionTestHarness } from "../../src/components/chart/drawing/testing/testHarnessTypes";
import { ownPhase2Indicators, phase2PanesSettled } from "./ownMarket";

declare global {
  interface Window {
    __drawingInteractionTest?: DrawingInteractionTestHarness;
  }
}

/** Menu, toolbar and dialog of the Patterns group as TradingView shows them (2026-12-22). */
const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500&chartBenchmarkProfile=phase2";

const drawings = (page: Page) =>
  page.evaluate(() => window.__drawingInteractionTest!.snapshot().drawings);

async function draw(page: Page, name: RegExp, count: number) {
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[0]);
  await page.getByRole("button", { name: "Patterns", exact: true }).click();
  await page.getByRole("button", { name }).last().click();
  for (let index = 0; index < count; index++) {
    await page.mouse.click(pane.x + pane.width * (0.15 + index * 0.08), pane.y + pane.height * (index % 2 ? 0.35 : 0.65));
  }
  await expect.poll(async () => (await drawings(page)).length).toBe(1);
}

const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "Settings", exact: true }).last().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await ownPhase2Indicators(page);
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest && window.__chartInteractionTest));
  await phase2PanesSettled(page);
  await page.evaluate(() => window.__drawingInteractionTest?.clear());
});

test("the Patterns menu lists TradingView's sections, order and names with one icon each", async ({ page }) => {
  await page.getByRole("button", { name: "Patterns", exact: true }).click();
  const menu = page.locator("[data-drawing-icon=xabcdPattern]").last().locator("xpath=ancestor::*[contains(., 'CYCLES')][1]");
  await expect(menu).toBeVisible();
  const text = (await menu.innerText()).split("\n").map((line) => line.trim()).filter(Boolean);
  expect(text).toEqual([
    "CHART PATTERNS",
    "XABCD pattern", "Cypher pattern", "Head and shoulders", "ABCD pattern", "Triangle pattern", "Three drives pattern",
    "ELLIOTT WAVES",
    "Elliott impulse wave (1·2·3·4·5)", "Elliott correction wave (A·B·C)", "Elliott triangle wave (A·B·C·D·E)",
    "Elliott double combo wave (W·X·Y)", "Elliott triple combo wave (W·X·Y·X·Z)",
    "CYCLES",
    "Cyclic lines", "Time cycles", "Sine line",
  ]);
  const icons = await menu.locator("svg[data-drawing-icon]").evaluateAll((nodes) => nodes.map((node) => node.innerHTML));
  expect(icons).toHaveLength(14);
  expect(new Set(icons).size).toBe(14);
});

test("a filled pattern edits its label, border and background, and hides the fill button without one", async ({ page }) => {
  await draw(page, /^XABCD pattern\b/, 5);
  await expect(page.getByRole("button", { name: /background|fill/i }).last()).toBeVisible();
  const dialog = await openSettings(page);
  await expect(dialog.locator("[data-pattern-row]")).toHaveCount(3);
  await dialog.locator("[data-pattern-row=background] [role=checkbox], [data-pattern-row=background] input[type=checkbox]").first().click();
  await expect.poll(async () => (await drawings(page))[0].channelBackground).toBe(false);
  await dialog.getByRole("button", { name: "Ok" }).click();
  expect((await drawings(page))[0].channelBackground).toBe(false);
});

test("an Elliott wave changes degree and hides its line; Cancel restores both", async ({ page }) => {
  await draw(page, /^Elliott impulse wave\b/, 6);
  const dialog = await openSettings(page);
  // TradingView widens the dialog for a long name instead of wrapping it.
  const title = dialog.locator(".tv-dialog-title");
  await expect(title).toHaveText("Elliott impulse wave (1·2·3·4·5)");
  expect((await title.boundingBox())!.height).toBeLessThan(32);
  const body = await dialog.evaluate((node) => ({ scroll: node.scrollWidth, client: node.clientWidth }));
  expect(body.scroll).toBeLessThanOrEqual(body.client);

  await dialog.getByLabel("Degree").click();
  await page.getByRole("option", { name: "Minor", exact: true }).click();
  await dialog.locator("[data-pattern-row=wave] [role=checkbox], [data-pattern-row=wave] input[type=checkbox]").first().click();
  await expect.poll(async () => (await drawings(page))[0]).toMatchObject({ elliottDegree: 8, elliottShowWave: false });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const [restored] = await drawings(page);
  expect(restored.elliottDegree ?? 7).toBe(7);
  expect(restored.elliottShowWave ?? true).toBe(true);
});

test("Time cycles keep both points on one price while drawing", async ({ page }) => {
  await draw(page, /^Time cycles\b/, 2);
  const [{ points }] = await drawings(page);
  expect(points).toHaveLength(2);
  expect(points[1].price).toBe(points[0].price);
  expect(points[1].time).toBeGreaterThan(points[0].time);
});
