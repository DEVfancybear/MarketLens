import { expect, test } from "@playwright/test";
import { ownMarket } from "./ownMarket";

// The page must attach its shortcuts in one place only: a second listener would place a second order.
test("B places one paper order", async ({ page }) => {
  await ownMarket(page, ["EURUSD"]);
  await page.goto("/?chartFixture=300&chartFixtureTail=200");
  await page.getByRole("button", { name: "Trade", exact: true }).click();
  await page.getByRole("tab", { name: "limit", exact: true }).click();
  await page.getByRole("textbox", { name: "Entry price", exact: true }).fill("1.1");
  await page.getByRole("textbox", { name: "Stop loss", exact: true }).fill("1.09");
  await page.getByRole("tab", { name: /^Positions/ }).click();

  await page.keyboard.press("b");
  await expect(page.getByRole("tab", { name: /^Positions/ })).toHaveText(/1$/);
  await page.keyboard.press("b");
  await expect(page.getByRole("tab", { name: /^Positions/ })).toHaveText(/2$/);
});
