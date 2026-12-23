import { expect, test, type Page } from "@playwright/test";
import type { DrawingInteractionTestHarness } from "../../src/components/chart/drawing/testing/testHarnessTypes";
import { ownMarket } from "./ownMarket";

declare global {
  interface Window {
    __drawingInteractionTest?: DrawingInteractionTestHarness;
  }
}

/** Text and the Icons group with a real mouse, as TradingView does it (2026-12-23). */
const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500";
/** Two clicks within this time are a double click. */
const DOUBLE_CLICK_MS = 600;

const drawings = (page: Page) =>
  page.evaluate(() => window.__drawingInteractionTest!.snapshot().drawings);
const lastDrawing = async (page: Page) => (await drawings(page)).at(-1);

async function panePoint(page: Page, x: number, y: number) {
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[0]);
  return { x: Math.round(pane.x + pane.width * x), y: Math.round(pane.y + pane.height * y) };
}

async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  await page.mouse.move(...from, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
}

const openPicker = async (page: Page) => {
  await page.getByRole("button", { name: "Icons", exact: true }).last().click();
  const picker = page.locator("[data-emoji-picker]");
  await expect(picker).toBeVisible();
  return picker;
};

const placeText = async (page: Page, x: number, y: number) => {
  await page.getByRole("button", { name: "Annotation tools", exact: true }).click();
  await page.locator('[data-drawing-tool-id="text"]').last().click();
  const at = await panePoint(page, x, y);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("textarea")).toBeFocused();
  return at;
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/push/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await ownMarket(page);
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest && window.__chartInteractionTest));
  await page.evaluate(() => window.__drawingInteractionTest?.clear());
});

test("the picker jumps to a group, follows the scroll and starts with what was used last", async ({ page }) => {
  const picker = await openPicker(page);
  const shown = picker.locator(".tv-picker-categories button[aria-pressed=true]");
  await expect(shown).toHaveAccessibleName("Smiles & people");
  await picker.getByRole("button", { name: "Travel & places" }).click();
  await expect(shown).toHaveAccessibleName("Travel & places");
  await picker.locator(".tv-picker-list").evaluate((list) => list.scrollTo({ top: list.scrollHeight }));
  await expect(shown).toHaveAccessibleName("Flags");

  await picker.getByRole("tab", { name: "Icons" }).click();
  await expect(shown).toHaveAccessibleName("Gestures & smileys");
  await picker.getByRole("button", { name: "Bitcoin" }).click();
  await expect(picker).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Opens on the tab used last.
  await openPicker(page);
  await expect(picker.getByRole("tab", { name: "Icons" })).toHaveAttribute("aria-selected", "true");
  await expect(shown).toHaveAccessibleName("Recently used");
  await expect(picker.locator("section").first().getByRole("button")).toHaveCount(1);
});

test("emoji are drawn ahead, so that a scroll only moves pictures", async ({ page }) => {
  const picker = await openPicker(page);
  await expect(picker.locator("[data-picker-sheet=waiting]")).toHaveCount(0);
  const buttons = picker.locator("[data-picker-sheet=drawn] > button");
  await expect(buttons).toHaveCount(1720);
  // No character is left for the browser to draw, the name is.
  expect(await buttons.evaluateAll((all) => all.filter((button) => button.textContent !== "" || !button.getAttribute("aria-label")).length)).toBe(0);
  expect(await buttons.last().evaluate((button) => getComputedStyle(button).backgroundImage)).toContain("blob:");
});

test("without a worker the picker shows the characters", async ({ page }) => {
  await page.route("**/emoji-sheets-v1.js", (route) => route.fulfill({ status: 404, body: "" }));
  const picker = await openPicker(page);
  await expect(picker.locator("[data-emoji-item]").first()).toHaveText("😀");
});

test("Emoji, Sticker and Icon are placed with one click, scaled, turned and undone", async ({ page }) => {
  for (const [index, [tab, tool]] of ([["Emojis", "emoji"], ["Stickers", "sticker"], ["Icons", "icon"]] as const).entries()) {
    const picker = await openPicker(page);
    await picker.getByRole("tab", { name: tab }).click();
    const item = picker.locator("[data-emoji-item]").nth(4);
    const value = await item.getAttribute("data-emoji-item");
    await item.click();
    const at = await panePoint(page, 0.2 + index * 0.25, 0.4);
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await drawings(page)).length).toBe(index + 1);
    const placed = await lastDrawing(page);
    expect(placed).toMatchObject({ tool, text: value, iconSize: 72 });

    await drag(page, [at.x + 41, at.y + 41], [at.x + 82, at.y + 82]);
    await expect.poll(async () => (await lastDrawing(page))?.iconSize).toBeGreaterThan(135);
    const scaled = await lastDrawing(page);
    expect(scaled?.points).toEqual(placed?.points);

    const beside = scaled!.iconSize! / 2 + 18;
    await drag(page, [at.x + beside, at.y + beside], [at.x - beside, at.y + beside]);
    await expect.poll(async () => (await lastDrawing(page))?.rotation).toBeGreaterThan(1.4);
    expect((await lastDrawing(page))?.iconSize).toBe(scaled?.iconSize);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await lastDrawing(page))?.rotation ?? 0).toBe(scaled?.rotation ?? 0);
  }
});

test("a Text left empty goes, one with words stays and is one step of the history", async ({ page }) => {
  const away = await panePoint(page, 0.7, 0.8);
  await placeText(page, 0.3, 0.4);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(DOUBLE_CLICK_MS);
  await page.mouse.click(away.x, away.y);
  await expect.poll(async () => (await drawings(page)).length).toBe(0);

  await page.waitForTimeout(DOUBLE_CLICK_MS);
  await placeText(page, 0.3, 0.4);
  await page.keyboard.type("Breakout");
  // The click that ends the typing of a new Text leaves it selected.
  await page.mouse.click(away.x, away.y);
  await expect.poll(async () => (await lastDrawing(page))?.text).toBe("Breakout");
  const selected = () => page.evaluate(() => window.__drawingInteractionTest!.snapshot().selectedDrawingId);
  expect(await selected()).not.toBeNull();
  await page.waitForTimeout(DOUBLE_CLICK_MS);
  await page.mouse.click(away.x + 10, away.y);
  await expect.poll(selected).toBeNull();

  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawings(page)).length).toBe(0);
  await page.keyboard.press("Control+y");
  await expect.poll(async () => (await lastDrawing(page))?.text).toBe("Breakout");
});

test("Text wrap is switched by its label and its side handle sets the width", async ({ page }) => {
  const at = await placeText(page, 0.2, 0.3);
  await page.keyboard.type("A line that has to wrap because it is much longer than two hundred pixels");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings", exact: true }).last().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Text wrap", { exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: "Text wrap" })).toBeChecked();
  await dialog.getByRole("button", { name: "Ok" }).click();

  const handle = () => page.evaluate(() => {
    const { drawings: [text] } = window.__drawingInteractionTest!.snapshot();
    return text.textWrapWidth ?? 200;
  });
  const cursor = () => page.evaluate(() =>
    document.querySelector<HTMLElement>("[data-drawing-cursor]")?.dataset.drawingCursor);
  let grip: [number, number] | null = null;
  for (let y = at.y + 16; y < at.y + 90 && !grip; y += 4) {
    await page.mouse.move(at.x + 208, y);
    if (await cursor() === "ew-resize") grip = [at.x + 208, y];
  }
  expect(grip).not.toBeNull();
  await drag(page, grip!, [grip![0] + 100, grip![1]]);
  await expect.poll(handle).toBeGreaterThan(290);
  expect(await handle()).toBeLessThan(312);
});
