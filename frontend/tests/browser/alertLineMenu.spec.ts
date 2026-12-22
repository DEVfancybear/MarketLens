import { expect, test, type Page } from "@playwright/test";

/**
 * Alert line right-click menu, 1:1 with tradingview.com (measured 2026-12-11 on
 * a signed-in USDCHF alert, dark values read from TradingView's theme tokens):
 * glass card r10, 6px inset, 32px rows with r6 #222 hover, label text 36px from
 * the row edge, 13px separator block, no title row. Items: Pause · Edit… ·
 * (MarketLens: Clone) · Delete | Alert lines (checkbox) · Change alerts color….
 */
const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500";

async function openChart(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  // The fixture draws candles but names no symbol; an alert needs one, with or without a local API.
  await page.route("**/api/v1/mt5/symbols", (route) => route.fulfill({ json: {
    connected: true, source: "playwright", count: 1, streamSymbols: ["EURUSD"],
    symbols: [{
      name: "EURUSD", description: "Euro / US Dollar", digits: 5, visible: true,
      point: 0.00001, spread: 0, trade_mode: 4, currency_base: "EUR", currency_profit: "USD",
    }],
  } }));
  await page.route("**/api/push/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.evaluate(() => {
    localStorage.removeItem("alerts");
    localStorage.removeItem("alertLineDisplay");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect
    .poll(() => page.evaluate(() => window.__chartInteractionTest?.snapshot().candleCount ?? 0), {
      timeout: 45_000,
    })
    .toBeGreaterThan(100);
}

async function createAlertFromChartMenu(page: Page) {
  const pane = page.locator("[data-price-pane-frame]").first();
  const box = await pane.boundingBox();
  if (!box) throw new Error("price pane not laid out");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.3, { button: "right" });
  await page.getByRole("menuitem", { name: /^Add alert on .+ at \d/ }).click();
  await expect(page.locator("[data-alert-strip]")).toHaveCount(1);
}

async function openAlertMenu(page: Page, at: "middle" | "right" = "middle") {
  const strip = page.locator("[data-alert-strip]").first();
  const box = await strip.boundingBox();
  if (!box) throw new Error("alert strip not laid out");
  const x = at === "middle" ? box.x + box.width / 2 : box.x + 10;
  await page.mouse.click(x, box.y + box.height / 2, { button: "right" });
  const menu = page.locator("[data-alert-menu]");
  await expect(menu).toBeVisible();
  return menu;
}

test("alert line menu matches TradingView's items and glass chrome", async ({ page }, testInfo) => {
  await openChart(page);
  await createAlertFromChartMenu(page);
  const menu = await openAlertMenu(page);

  await expect(menu).toHaveAttribute("role", "menu");
  await expect(menu.locator("button")).toHaveText([
    "Pause",
    "Edit…",
    "Clone",
    "Delete",
    "Alert lines",
    "Change alerts color…",
  ]);
  await expect(menu.getByRole("menuitemcheckbox", { name: "Alert lines" })).toHaveAttribute("aria-checked", "true");

  // Layout offsets, not bounding boxes: the menu's pop-in animation scales it.
  const chrome = await menu.evaluate((el) => {
    const glass = getComputedStyle(el, "::before");
    const rows = [...el.children].map((child) => {
      const row = child as HTMLElement;
      const label = row.querySelector<HTMLElement>(".tv-menu-label");
      const text = label ? label.offsetLeft + Number.parseFloat(getComputedStyle(label).paddingLeft) : null;
      // offsetLeft of both is measured from the menu (rows are not positioned).
      return { top: row.offsetTop, left: row.offsetLeft, height: row.offsetHeight, textLeft: text == null ? null : text - row.offsetLeft };
    });
    return {
      radius: getComputedStyle(el).borderRadius,
      glassBg: glass.backgroundColor,
      glassBlur: glass.backdropFilter,
      text: getComputedStyle(el.querySelector("button")!).color,
      rows,
    };
  });
  expect(chrome.radius).toBe("10px");
  expect(chrome.glassBg).toBe("rgba(19, 19, 19, 0.75)");
  expect(chrome.glassBlur).toContain("blur(11px)");
  expect(chrome.text).toBe("rgb(184, 184, 184)");
  // Rows at 6, 38, 70, 102; separator line at 140; rows at 147 and 179.
  expect(chrome.rows.map((row) => row.top)).toEqual([6, 38, 70, 102, 140, 147, 179]);
  expect(chrome.rows.every((row) => row.left === 6)).toBe(true);
  for (const row of chrome.rows) {
    if (row.textLeft != null) expect(row.textLeft).toBe(36);
  }

  const pause = menu.getByRole("menuitem", { name: "Pause" });
  await pause.hover();
  await expect.poll(() => pause.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(34, 34, 34)");
  await menu.screenshot({ path: testInfo.outputPath("alert-line-menu.png") });

  // Pause turns into Restart.
  await pause.click();
  await expect(menu).toHaveCount(0);
  const paused = await openAlertMenu(page);
  await expect(paused.getByRole("menuitem", { name: "Restart" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(paused).toHaveCount(0);
});

test("Alert lines hides the line and keeps the mark grabbable at the pane edge", async ({ page }) => {
  await openChart(page);
  await createAlertFromChartMenu(page);
  const strip = page.locator("[data-alert-strip]").first();
  const fullWidth = (await strip.boundingBox())!.width;

  const menu = await openAlertMenu(page);
  await menu.getByRole("menuitemcheckbox", { name: "Alert lines" }).click();
  await expect(menu).toHaveCount(0);
  await expect.poll(async () => (await strip.boundingBox())!.width).toBeLessThan(fullWidth / 2);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("alertLineDisplay"))).toBe(
    JSON.stringify({ lines: false, color: null }),
  );

  const reopened = await openAlertMenu(page, "right");
  await expect(reopened.getByRole("menuitemcheckbox", { name: "Alert lines" })).toHaveAttribute("aria-checked", "false");
  await reopened.getByRole("menuitemcheckbox", { name: "Alert lines" }).click();
  await expect.poll(async () => (await strip.boundingBox())!.width).toBe(fullWidth);
});
