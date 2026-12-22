import { expect, test, type Page } from "@playwright/test";
import { ownMarket } from "./ownMarket";

// No indicators: the clicks of `draw` need the whole height for the price chart.
const URL = "/?chartFixture=900&chartFixtureTail=500";

async function draw(page: Page, group: string, id: string, clicks: number) {
  await page.locator("[data-drawing-toolbar]").first().getByRole("button", { name: group, exact: true }).click();
  await page.locator(`[data-drawing-tool-id="${id}"]`).last().click();
  for (let i = 0; i < clicks; i++) await page.mouse.click(300 + i * 140, i % 2 ? 300 : 460);
}

const dialogOf = (page: Page) => page.getByRole("dialog");
const openSettings = (page: Page) =>
  page.locator('button[aria-label="Settings"], [data-drawing-settings]').last().click();
const boxOf = async (page: Page) => (await dialogOf(page).boundingBox())!;

/** The middle of the window, to the pixel the dialog's odd size allows. */
async function expectCentred(page: Page) {
  const size = page.viewportSize()!;
  await expect
    .poll(async () => {
      const box = await boxOf(page);
      return Math.max(
        Math.abs(box.x + box.width / 2 - size.width / 2),
        Math.abs(box.y + box.height / 2 - size.height / 2),
      );
    })
    .toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await ownMarket(page);
  await page.goto(URL);
  await page.waitForFunction(() => "__drawingInteractionTest" in window);
});

test("drawing settings open in the middle and keep their corner over the tabs", async ({ page }) => {
  await draw(page, "Trend tools", "trendline", 2);
  await openSettings(page);
  await expectCentred(page);
  const opened = await boxOf(page);

  for (const name of ["Coordinates", "Visibility"]) {
    await dialogOf(page).getByRole("tab", { name }).click();
    expect(await boxOf(page), name).toMatchObject({ x: opened.x, y: opened.y });
  }

  // Dragged down on a short tab, the tall one still has its buttons in the window.
  await dialogOf(page).getByRole("tab", { name: "Coordinates" }).click();
  await page.mouse.move(opened.x + 200, opened.y + 25);
  await page.mouse.down();
  await page.mouse.move(opened.x + 100, opened.y + 325, { steps: 5 });
  await page.mouse.up();
  await dialogOf(page).getByRole("tab", { name: "Style" }).click();
  const grown = await boxOf(page);
  expect(grown.x).toBe(opened.x - 100);
  expect(grown.y + grown.height).toBe(900);

  await page.keyboard.press("Escape");
  await openSettings(page);
  await expectCentred(page);
});

for (const [group, id, clicks] of [
  ["Annotation tools", "text", 1],
  ["Forecasting and measurement tools", "long", 1],
  ["Gann and Fibonacci tools", "fibRetracement", 2],
] as const) {
  test(`${id} settings open in the middle after another tab was used`, async ({ page }) => {
    await draw(page, group, id, clicks);
    if (id === "text") await page.keyboard.type("abc");
    if (id === "text") await page.keyboard.press("Escape");
    for (let i = 0; i < 2; i++) {
      await openSettings(page);
      await expectCentred(page);
      await dialogOf(page).getByRole("tab", { name: "Visibility" }).click();
      await page.keyboard.press("Escape");
      await expect(dialogOf(page)).toHaveCount(0);
    }
  });
}

test("the tab used last opens again, for every drawing that has it and after a reload", async ({ page }) => {
  const tabs = dialogOf(page).getByRole("tab");
  const openOn = async (name: string) => {
    await openSettings(page);
    await expect(dialogOf(page).getByRole("tab", { selected: true })).toHaveText(name, { ignoreCase: true });
  };
  await draw(page, "Trend tools", "trendline", 2);
  await openOn("Style");
  await tabs.filter({ hasText: /text/i }).click();
  await dialogOf(page).getByRole("button", { name: "Cancel" }).click();
  await openOn("Text");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");

  // A tool without a Text tab shows its first one, and does not make it the remembered tab.
  await draw(page, "Patterns", "sineLine", 2);
  await openOn("Style");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  await draw(page, "Geometric shapes", "rectangle", 2);
  await openOn("Text");
  await tabs.filter({ hasText: /visibility/i }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");

  // The Long/Short dialog shares it.
  await page.reload();
  await page.waitForFunction(() => "__drawingInteractionTest" in window);
  await draw(page, "Forecasting and measurement tools", "long", 1);
  await openOn("Visibility");
});
