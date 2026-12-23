import { expect, test, type Page } from "@playwright/test";
import type { DrawingInteractionTestHarness } from "../../src/components/chart/drawing/testing/testHarnessTypes";
import { ownMarket, ownPhase2Indicators, phase2PanesSettled } from "./ownMarket";

declare global {
  interface Window {
    __drawingInteractionTest?: DrawingInteractionTestHarness;
  }
}

test.use({
  deviceScaleFactor: 3,
  hasTouch: true,
  isMobile: true,
  viewport: { width: 390, height: 844 },
});

async function drawingSnapshot(page: Page) {
  return page.evaluate(() => {
    if (!window.__drawingInteractionTest) {
      throw new Error("Drawing test harness unavailable");
    }
    return window.__drawingInteractionTest.snapshot();
  });
}

async function dispatchTouchPointer(
  page: Page,
  type: "pointerdown" | "pointermove" | "pointerup",
  point: { x: number; y: number },
) {
  await page.evaluate(({ eventType, x, y }) => {
    const target = document.elementFromPoint(x, y) ?? document;
    target.dispatchEvent(new PointerEvent(eventType, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId: 91,
      pointerType: "touch",
      isPrimary: true,
      button: 0,
      buttons: eventType === "pointerup" ? 0 : 1,
    }));
  }, { eventType: type, ...point });
}

test("mobile touch creates and resizes a Rectangle without leaking to chart gestures", async ({ page }) => {
  await page.route("**/api/push/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await ownMarket(page, ["EURUSD"]);
  await ownPhase2Indicators(page);
  await page.goto("/?chartFixture=900&chartFixtureTail=500&chartBenchmarkProfile=phase2", {
    waitUntil: "domcontentloaded",
    timeout: 45_000,
  });
  await page.waitForFunction(() =>
    Boolean(window.__drawingInteractionTest && window.__chartInteractionTest),
  );
  await phase2PanesSettled(page);
  await page.evaluate(() => window.__drawingInteractionTest!.clear());

  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.24, y: pane.y + pane.height * 0.92 };
  // Legend rows own their hit area while a drawing tool is armed (44px touch
  // rows on mobile). The indicators on the price pane stack their rows there, so
  // the end tap goes just below the legend instead of a fixed pane fraction.
  const legendBottom = await page.evaluate(() =>
    document.querySelector("[data-indicator-legend]")?.getBoundingClientRect().bottom ?? 0);
  const end = {
    x: pane.x + pane.width * 0.68,
    y: Math.max(pane.y + pane.height * 0.48, legendBottom + 20),
  };

  await page.getByRole("button", { name: "Draw", exact: true }).click();
  await page.getByRole("button", { name: "Rectangle", exact: true }).click();
  const endHitsLegend = await page.evaluate(({ x, y }) =>
    Boolean(document.elementFromPoint(x, y)?.closest("[data-indicator-legend]")), end);
  expect(endHitsLegend).toBe(false);
  await page.touchscreen.tap(start.x, start.y);
  await page.touchscreen.tap(end.x, end.y);

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  const created = await drawingSnapshot(page);
  expect(created.drawings[0].tool).toBe("rectangle");
  const original = created.drawings[0].points;
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  expect(projected).not.toBeNull();

  const toolbar = page.locator("[data-drawing-toolbar][data-chart-popup]");
  await expect(toolbar).toBeVisible();
  const dragHandle = toolbar.locator("[data-chart-popup-drag-handle]");
  await expect(dragHandle).toBeVisible();

  const colorTrigger = toolbar.getByRole("button", { name: "Line tool colors" });
  await colorTrigger.click();
  // The shared color picker is portalled to the viewport (fixed position), so
  // it is located page-wide rather than inside the translated toolbar.
  const drawingPopover = page.locator("[data-color-popover][data-drawing-toolbar-popover]");
  await expect(drawingPopover).toBeVisible();
  const popoverGeometry = await drawingPopover.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return {
      inViewport:
        rect.left >= 0 &&
        rect.top >= 0 &&
        rect.right <= window.innerWidth &&
        rect.bottom <= window.innerHeight,
      topmost: Boolean(hit && element.contains(hit)),
    };
  });
  expect(popoverGeometry).toEqual({ inViewport: true, topmost: true });
  await drawingPopover.locator("[data-color-option]").first().click();
  await expect(drawingPopover).toHaveCount(0);

  const toolbarBefore = await toolbar.boundingBox();
  const dragBox = await dragHandle.boundingBox();
  expect(toolbarBefore).not.toBeNull();
  expect(dragBox).not.toBeNull();
  await dragHandle.dispatchEvent("pointerdown", {
    pointerId: 92,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
    clientX: dragBox!.x + dragBox!.width / 2,
    clientY: dragBox!.y + dragBox!.height / 2,
  });
  await dragHandle.dispatchEvent("pointermove", {
    pointerId: 92,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
    clientX: dragBox!.x + dragBox!.width / 2,
    clientY: dragBox!.y + dragBox!.height / 2 + 72,
  });
  await dragHandle.dispatchEvent("pointerup", {
    pointerId: 92,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
  });
  await expect.poll(async () => (await toolbar.boundingBox())!.y)
    .toBeGreaterThan(toolbarBefore!.y + 40);

  await dispatchTouchPointer(page, "pointerdown", projected![1]);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState)
    .toBe("ResizingHandle");
  const resizedHandle = { x: projected![1].x - 42, y: projected![1].y + 28 };
  await dispatchTouchPointer(page, "pointermove", resizedHandle);
  await dispatchTouchPointer(page, "pointerup", resizedHandle);

  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points)
    .not.toEqual(original);

  const canvasRange = await page.evaluate(() =>
    window.__chartInteractionTest!.snapshot().viewport.logicalRange,
  );
  expect(canvasRange).toEqual(chart.viewport.logicalRange);
});

test("a sub-menu of a drawing opens with a tap, under its row and inside the screen", async ({ page }) => {
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await ownMarket(page, ["EURUSD"]);
  await page.goto("/?chartFixture=900&chartFixtureTail=500", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest && window.__chartInteractionTest));
  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[0]);
  await page.getByRole("button", { name: "Draw", exact: true }).tap();
  await page.getByRole("button", { name: "Rectangle", exact: true }).tap();
  await page.touchscreen.tap(pane.x + pane.width * 0.24, pane.y + pane.height * 0.8);
  await page.touchscreen.tap(pane.x + pane.width * 0.68, pane.y + pane.height * 0.5);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  await page.locator("[data-drawing-toolbar]").getByRole("button", { name: "More", exact: true }).tap();
  const row = page.getByRole("menuitem", { name: "Visibility on intervals" });
  await row.tap();
  const choice = page.getByRole("menuitem", { name: "Current interval only", exact: true });
  // It used to close as soon as the finger was up.
  await page.waitForTimeout(400);
  const box = (await choice.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThan((await row.boundingBox())!.y);
  await choice.tap();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.intervalVisibility)
    .toEqual({ timeframes: ["15m"] });
});
