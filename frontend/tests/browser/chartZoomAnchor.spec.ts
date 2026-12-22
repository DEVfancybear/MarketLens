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

for (const { name, key, steps } of [
  { name: "wheel", key: null, steps: [100, 100, 100, 100, 100] },
  { name: "Ctrl + wheel", key: "Control", steps: [100, 100, 100, 100, 100] },
  // A trackpad sends many small steps.
  { name: "trackpad", key: null, steps: [12, 37, 64, 80, 51, 9, 24] },
]) {
  for (const direction of [1, -1]) {
    test(`${name}: zooming ${direction > 0 ? "out and in" : "in and out"} returns to the same view`, async ({ page }) => {
      const before = await viewport(page);
      await page.mouse.move(before.pane.x + before.pane.width * 0.3, before.pane.y + before.pane.height * 0.5);
      if (key) await page.keyboard.down(key);
      for (const step of steps) await page.mouse.wheel(0, step * direction);
      await expect.poll(async () => Math.abs((await viewport(page)).barSpacing / before.barSpacing - 1)).toBeGreaterThan(0.2);
      for (const step of steps) await page.mouse.wheel(0, -step * direction);
      if (key) await page.keyboard.up(key);
      await expect.poll(async () => (await viewport(page)).barSpacing).toBeCloseTo(before.barSpacing, 6);
      const after = await viewport(page);
      expect(after.range.from).toBeCloseTo(before.range.from, 3);
      expect(after.range.to).toBeCloseTo(before.range.to, 3);
    });
  }
}

/** Bars between the newest candle and the right edge of the plot. */
async function rightOffsetBars(page: Page) {
  return page.evaluate(() => {
    const snapshot = window.__chartInteractionTest!.snapshot();
    return snapshot.actualLogicalRange!.to - (snapshot.candleCount - 1);
  });
}

// Measured on tradingview.com 2026-12-04 (XAUUSD 5m and 1H): Alt+R lands in one
// frame on 6px bars, 10 bars of right offset, price autoscale on.
test("Reset chart view restores TradingView's default view exactly", async ({ page }) => {
  const initial = await viewport(page);
  expect(initial.barSpacing).toBeCloseTo(6, 3);
  expect(await rightOffsetBars(page)).toBeCloseTo(10, 3);

  const x = initial.pane.x + initial.pane.width * 0.5;
  const y = initial.pane.y + initial.pane.height * 0.35;
  await page.mouse.move(x, y);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
  await page.mouse.down();
  await page.mouse.move(x + 300, y + 120, { steps: 10 });
  await page.mouse.up();
  const axisX = initial.pane.x + initial.pane.width - initial.priceScaleWidth / 2;
  await page.mouse.move(axisX, y);
  await page.mouse.down();
  await page.mouse.move(axisX, y + 150, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() =>
    window.__chartInteractionTest!.snapshot().priceScaleAutoScale[0])).toBe(false);
  expect((await viewport(page)).barSpacing).toBeGreaterThan(6.5);

  await page.mouse.click(x, y + 40);
  await page.keyboard.press("Alt+r");
  await expect.poll(async () => (await viewport(page)).barSpacing).toBeCloseTo(6, 3);
  await expect.poll(() => rightOffsetBars(page)).toBeCloseTo(10, 3);
  // Stays there: no animation queued from the old offset drifts it afterwards.
  await page.waitForTimeout(700);
  expect(await rightOffsetBars(page)).toBeCloseTo(10, 3);
  expect(await page.evaluate(() =>
    window.__chartInteractionTest!.snapshot().priceScaleAutoScale[0])).toBe(true);
  expect((await viewport(page)).range).toEqual(initial.range);
});

test("Scroll to the most recent bar lands exactly on the right offset", async ({ page }) => {
  const initial = await viewport(page);
  for (let i = 0; i < 3; i++) {
    await page.mouse.move(initial.pane.x + 100, initial.pane.y + 200);
    await page.mouse.down();
    await page.mouse.move(initial.pane.x + 900, initial.pane.y + 200, { steps: 8 });
    await page.mouse.up();
  }
  expect(await rightOffsetBars(page)).toBeLessThan(-100);
  await page.mouse.move(initial.pane.x + initial.pane.width - 150, initial.pane.y + initial.pane.height - 60);
  const latest = page.getByRole("button", { name: "Scroll to the most recent bar" });
  await expect(latest).toHaveCSS("box-shadow", "none");
  await expect(page.locator("[data-chart-navigation] button").first()).toHaveCSS("box-shadow", "none");
  await latest.click();
  await expect.poll(() => rightOffsetBars(page), { timeout: 3_000 }).toBeCloseTo(10, 3);
});
