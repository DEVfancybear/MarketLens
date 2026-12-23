import { expect, test } from "@playwright/test";
import { ownMarket } from "./ownMarket";

/** The window of the report of 2026-12-23: Replay left 150 px to the chart and the favourites stood on the panel. */
test.use({ viewport: { width: 1300, height: 756 } });

test("an open Replay panel leaves the chart its room and the favourites toolbar stands above it", async ({ page }) => {
  await ownMarket(page);
  await page.goto("/?chartFixture=900&chartFixtureTail=500", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).last().click();
  await page.locator('[aria-label^="Add "][aria-label$=" to favorites"]').first().click();
  await page.keyboard.press("Escape");
  const toolbar = page.locator("[data-favorites-toolbar]");
  const box = async () => (await toolbar.boundingBox())!;
  const grip = (await toolbar.locator(".favorites-toolbar-drag").boundingBox())!;
  await page.mouse.move(grip.x + 10, grip.y + 19);
  await page.mouse.down();
  await page.mouse.move(400, 560, { steps: 6 });
  await page.mouse.up();
  const chosen = await box();
  expect(chosen.y).toBeGreaterThan(500);

  const replay = page.getByRole("navigation", { name: "Widget bar" }).getByRole("button", { name: "Replay" });
  await replay.click();
  const divider = page.locator(".resizer-row");
  const dividerTop = async () => (await divider.boundingBox())!.y;
  // As high as it goes.
  await page.mouse.move(700, (await dividerTop()) + 2);
  await page.mouse.down();
  await page.mouse.move(700, 60, { steps: 6 });
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", "390");
  expect(await dividerTop()).toBeCloseTo(42 + 320, 0);
  await expect(page.getByText("Bar Replay", { exact: true })).toBeInViewport();
  await expect.poll(async () => { const { y, height } = await box(); return y + height; }).toBeLessThanOrEqual(await dividerTop());

  // Both sizes were chosen by hand and come back with the room.
  await page.setViewportSize({ width: 1300, height: 700 });
  await expect(divider).toHaveAttribute("aria-valuenow", "334");
  await page.setViewportSize({ width: 1300, height: 756 });
  await expect(divider).toHaveAttribute("aria-valuenow", "390");
  await replay.click();
  await expect(divider).toHaveCount(0);
  await expect.poll(box).toEqual(chosen);
});
