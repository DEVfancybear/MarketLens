import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

// TradingView's "Download image" frames the chart widget: 9px sides, 26px
// "Created with ..." header, 1px frame, 59px logo footer (measured 2026-12-04).
const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500";

test("Download image exports the chart in a TradingView-style frame", async ({ page }) => {
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  await page.waitForFunction(() => window.__chartInteractionTest?.snapshot().actualLogicalRange != null);
  await expect(page.locator(".chart-hud")).toBeVisible();

  const chart = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>("[data-chart-slot] .tv-lightweight-charts");
    const rect = element!.getBoundingClientRect();
    return { width: Math.round(rect.width), height: Math.round(rect.height) };
  });

  await page.mouse.move(5, 5);
  const download = page.waitForEvent("download");
  await page.keyboard.press("Control+Alt+KeyS");
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^[A-Za-z0-9._-]+_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png$/);
  const png = (await readFile(await file.path())).toString("base64");

  // Decode the PNG in the page and measure it there.
  const image = await page.evaluate(async ({ png, chartWidth }) => {
    const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const g = canvas.getContext("2d")!;
    g.drawImage(bitmap, 0, 0);
    const { data, width, height } = g.getImageData(0, 0, bitmap.width, bitmap.height);
    const at = (x: number, y: number) => (y * width + x) * 4;
    const same = (a: number, b: number) =>
      data[a] === data[b] && data[a + 1] === data[b + 1] && data[a + 2] === data[b + 2];
    const ink = (x0: number, y0: number, x1: number, y1: number) => {
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) if (!same(at(x, y), at(2, 2))) count += 1;
      }
      return count;
    };
    // The symbol legend (light grey text in the dark theme) is repainted at
    // its on-screen spot; candles and grid are never near-white.
    let legend = 0;
    for (let y = 31; y < 53; y += 1) {
      for (let x = 14; x < Math.min(200, 10 + chartWidth); x += 1) {
        const index = at(x, y);
        if (data[index] > 170 && data[index + 1] > 170 && data[index + 2] > 170) legend += 1;
      }
    }
    return {
      width,
      height,
      header: ink(9, 6, 300, 22),
      frame: !same(at(9, 200), at(2, 200)),
      footer: ink(11, height - 39, 160, height - 19),
      legend,
    };
  }, { png, chartWidth: chart.width });

  expect(image.width).toBe(chart.width + 20);
  expect(image.height).toBe(chart.height + 26 + 2 + 59);
  expect(image.header).toBeGreaterThan(100);
  expect(image.frame).toBe(true);
  expect(image.footer).toBeGreaterThan(100);
  expect(image.legend).toBeGreaterThan(40);
});
