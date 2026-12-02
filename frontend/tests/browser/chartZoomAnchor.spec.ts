import { expect, test, type Page } from "@playwright/test";

const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500";

async function viewport(page: Page) {
  return page.evaluate(() => {
    const snapshot = window.__chartInteractionTest!.snapshot();
    return {
      range: snapshot.actualLogicalRange!,
      pane: snapshot.paneBoxes[0],
      priceScaleWidth: snapshot.rightPriceScaleWidths[0],
      barSpacing: snapshot.barSpacing,
    };
  });
}

/** Logical bar index under a viewport x coordinate. */
function logicalAt(state: Awaited<ReturnType<typeof viewport>>, x: number) {
  const plotWidth = state.pane.width - state.priceScaleWidth;
  const { from, to } = state.range;
  return from + ((x - state.pane.x) / plotWidth) * (to - from);
}

test.beforeEach(async ({ page }) => {
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  await page.waitForFunction(() => window.__chartInteractionTest?.snapshot().actualLogicalRange != null);
  // Wait for the initial fit to settle so "before" is the range the wheel acts on.
  let previous = "";
  await expect.poll(async () => {
    const current = JSON.stringify((await viewport(page)).range);
    const stable = current === previous;
    previous = current;
    return stable;
  }, { intervals: [250] }).toBe(true);
});

test("plain wheel zoom keeps the right edge fixed like TradingView", async ({ page }) => {
  const before = await viewport(page);
  const x = before.pane.x + before.pane.width * 0.3;
  const y = before.pane.y + before.pane.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await viewport(page)).barSpacing).toBeGreaterThan(before.barSpacing);
  const after = await viewport(page);
  expect(after.range.to).toBeCloseTo(before.range.to, 1);
});

test("Ctrl + wheel zooms around the cursor like TradingView", async ({ page }) => {
  const before = await viewport(page);
  const x = before.pane.x + before.pane.width * 0.3;
  const y = before.pane.y + before.pane.height * 0.5;
  const anchor = logicalAt(before, x);
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await viewport(page)).barSpacing).toBeGreaterThan(before.barSpacing);
  const after = await viewport(page);
  expect(Math.abs(logicalAt(after, x) - anchor)).toBeLessThan(1);
  expect(after.range.to).toBeLessThan(before.range.to - 1);
});
