import { expect, test, type Page } from "@playwright/test";

async function readMarkerGeometry(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="price-chart-root"]');
    const marker = document.querySelector<HTMLElement>('[data-testid="current-price-marker"]');
    const sidebar = document.querySelector<HTMLElement>('aside[aria-label="Market sidebar"]');
    const mainRow = root?.querySelector("table")?.rows[0];
    const visibleCells = mainRow
      ? Array.from(mainRow.cells).filter((cell) => cell.getBoundingClientRect().width > 0)
      : [];
    const plotCell = visibleCells.at(-2);
    const priceScaleCell = visibleCells.at(-1);
    if (!root || !marker || !sidebar || !plotCell || !priceScaleCell) return null;

    const rootRect = root.getBoundingClientRect();
    const markerRect = marker.getBoundingClientRect();
    const plotRect = plotCell.getBoundingClientRect();
    const priceScaleRect = priceScaleCell.getBoundingClientRect();
    const sidebarRect = sidebar.getBoundingClientRect();
    return {
      rootOverflow: getComputedStyle(root).overflow,
      rootRight: rootRect.right,
      markerLeft: markerRect.left,
      markerRight: markerRect.right,
      markerWidth: markerRect.width,
      plotRight: plotRect.right,
      priceScaleLeft: priceScaleRect.left,
      priceScaleRight: priceScaleRect.right,
      priceScaleWidth: priceScaleRect.width,
      sidebarLeft: sidebarRect.left,
    };
  });
}

async function expectMarkerInsidePriceScale(page: Page) {
  await expect
    .poll(async () => {
      const geometry = await readMarkerGeometry(page);
      return geometry
        ? Math.abs(geometry.rootRight - geometry.priceScaleRight)
        : Number.POSITIVE_INFINITY;
    })
    .toBeLessThanOrEqual(2);

  const geometry = await readMarkerGeometry(page);

  expect(geometry).not.toBeNull();
  expect(geometry?.rootOverflow).toBe("hidden");
  expect(geometry?.sidebarLeft).toBeGreaterThanOrEqual(geometry?.rootRight ?? 0);
  expect(geometry?.markerLeft).toBeGreaterThanOrEqual((geometry?.plotRight ?? 0) - 0.75);
  expect(geometry?.markerLeft).toBeGreaterThanOrEqual((geometry?.priceScaleLeft ?? 0) - 0.75);
  expect(Math.abs((geometry?.markerWidth ?? 0) - (geometry?.priceScaleWidth ?? 0))).toBeLessThanOrEqual(0.75);
  expect(geometry?.markerRight).toBeGreaterThanOrEqual((geometry?.priceScaleRight ?? 0) - 0.75);
  expect(geometry?.markerRight).toBeLessThanOrEqual((geometry?.rootRight ?? 0) + 0.5);
}

test.describe("desktop overlay boundaries", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.route("**/api/v1/mt5/symbols", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          connected: true,
          bridgeUrl: "fixture",
          source: "playwright",
          count: 1,
          streamSymbols: ["EURUSD"],
          symbols: [{
            name: "EURUSD",
            description: "Euro / US Dollar",
            visible: true,
            digits: 5,
            point: 0.00001,
            spread: 0,
            trade_mode: 4,
            currency_base: "EUR",
            currency_profit: "USD",
          }],
        }),
      });
    });
    // This suite verifies overlay geometry, not the availability of an MT5
    // backend. Use the same deterministic chart fixture as the interaction
    // suites so cold/offline runs still expose price-dependent controls.
    await page.goto("/?chartFixture=900&chartFixtureTail=500&chartBenchmarkProfile=phase2");
    await expect(page.locator('[data-platform="desktop"]')).toBeVisible({ timeout: 45_000 });
  });

  test("indicator search highlights the complete control on focus", async ({ page }) => {
    await page.getByRole("button", { name: "Indicators", exact: true }).click();

    const search = page.getByRole("textbox", { name: "Search indicators" });
    const control = page.getByTestId("indicator-search-control");
    await expect(search).toBeFocused();
    await expect(control).toHaveCSS("border-color", "rgb(41, 98, 255)");

    const focusStyles = await control.evaluate((element) => {
      const input = element.querySelector("input");
      const inputStyle = input ? getComputedStyle(input) : null;
      return {
        inputOutlineColor: inputStyle?.outlineColor,
        inputOutlineStyle: inputStyle?.outlineStyle,
      };
    });

    expect(
      focusStyles.inputOutlineStyle === "none" ||
        focusStyles.inputOutlineColor === "rgba(0, 0, 0, 0)",
    ).toBe(true);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Indicators", exact: true })).toBeFocused();
  });

  test("indicator Store keeps its rows on screen while the backend answers a query", async ({ page }) => {
    const storeRow = (id: string, name: string) => ({
      id,
      scriptId: `pine-${id}`,
      name,
      sourceCode: `indicator("${name}")\nplot(close)`,
      authorId: "fixture-user",
      author: "Fixture Author",
      boosts: 1,
      createdAt: "2026-12-11T00:00:00Z",
      updatedAt: "2026-12-11T00:00:00Z",
    });
    const vsa = storeRow("store-vsa", "Fixture VSA Volume");
    const rsi = storeRow("store-rsi", "Fixture Better RSI");
    let allRequests = 0;
    // The backend filters the Store; answers after the first are slow so the test sees the wait.
    await page.route("**/api/v1/indicator-store**", async (route) => {
      const query = new URL(route.request().url()).searchParams.get("query") ?? "";
      if (query) await new Promise((resolve) => setTimeout(resolve, 1500));
      else if (allRequests++ > 0) await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(query ? [rsi] : [vsa, rsi]),
      });
    });

    const trigger = page.getByRole("button", { name: "Indicators", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Indicators, metrics, and strategies" });
    await expect(dialog.getByText(vsa.name)).toBeVisible();
    await expect(dialog.getByText("No indicators found.")).toHaveCount(0);

    // While the backend answers "rsi", the previous rows stay (dimmed) and no Loading line is inserted.
    await dialog.getByRole("textbox", { name: "Search indicators" }).fill("rsi");
    await expect(dialog.getByText(vsa.name)).toBeVisible();
    await expect(dialog.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(dialog.getByText("Loading public indicators...")).toHaveCount(0);
    await expect(dialog.getByText(vsa.name)).toHaveCount(0, { timeout: 5000 });
    await expect(dialog.getByText(rsi.name)).toBeVisible();
    await expect(dialog.locator('[aria-busy="true"]')).toHaveCount(0);

    // An answered query paints from the cache at once: clearing the field, then reopening.
    await dialog.getByRole("textbox", { name: "Search indicators" }).fill("");
    await expect(dialog.getByText(vsa.name)).toBeVisible({ timeout: 500 });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await trigger.click();
    await expect(dialog.getByText(vsa.name)).toBeVisible({ timeout: 500 });
    await expect(dialog.getByText("Loading public indicators...")).toHaveCount(0);
    await page.keyboard.press("Escape");
  });

  test("chart settings renders above the chart and restores focus on Escape", async ({ page }) => {
    const trigger = page.getByRole("button", { name: "Chart settings" });
    await trigger.click();

    const menu = page.getByRole("menu", { name: "Chart settings" });
    await expect(menu).toBeVisible();

    const geometry = await menu.evaluate((element) => {
      const panel = element.closest<HTMLElement>("[data-dropdown-portal]");
      if (!panel) return null;
      const rect = panel.getBoundingClientRect();
      const sampleX = rect.left + rect.width / 2;
      const sampleY = rect.top + Math.min(rect.height / 2, 24);
      const topmost = document.elementFromPoint(sampleX, sampleY);
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        topmostBelongsToMenu: Boolean(topmost && panel.contains(topmost)),
      };
    });

    expect(geometry).not.toBeNull();
    expect(geometry?.left).toBeGreaterThanOrEqual(0);
    expect(geometry?.top).toBeGreaterThanOrEqual(0);
    expect(geometry?.right).toBeLessThanOrEqual(geometry?.viewportWidth ?? 0);
    expect(geometry?.bottom).toBeLessThanOrEqual(geometry?.viewportHeight ?? 0);
    expect(geometry?.topmostBelongsToMenu).toBe(true);

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("shared toolbar dropdowns use the collision-safe portal", async ({ page }) => {
    const cases = [
      {
        label: "timeframe",
        width: 236,
        trigger: () => page.getByRole("button", { name: "Select interval" }),
      },
      {
        label: "layout",
        width: 240,
        trigger: () => page.getByRole("button", { name: "Layout", exact: true }),
      },
      {
        label: "snapshot",
        width: 260,
        trigger: () => page.getByRole("button", { name: "Take a snapshot" }),
      },
    ];

    for (const item of cases) {
      const trigger = item.trigger();
      await trigger.click();

      const panel = page.locator("[data-dropdown-portal]");
      await expect(panel, `${item.label} portal`).toHaveCount(1);
      await expect(panel, `${item.label} visibility`).toBeVisible();

      const geometry = await panel.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const topmost = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + Math.min(rect.height / 2, 32),
        );
        return {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
          topmostBelongsToPanel: Boolean(topmost && element.contains(topmost)),
        };
      });

      expect(geometry.width, `${item.label} width`).toBeCloseTo(item.width, 0);
      expect(geometry.left, `${item.label} left boundary`).toBeGreaterThanOrEqual(8);
      expect(geometry.top, `${item.label} top boundary`).toBeGreaterThanOrEqual(8);
      expect(geometry.right, `${item.label} right boundary`).toBeLessThanOrEqual(
        geometry.viewportWidth - 8,
      );
      expect(geometry.bottom, `${item.label} bottom boundary`).toBeLessThanOrEqual(
        geometry.viewportHeight - 8,
      );
      expect(geometry.documentOverflow, `${item.label} document overflow`).toBe(0);
      expect(geometry.topmostBelongsToPanel, `${item.label} topmost`).toBe(true);

      await page.keyboard.press("Escape");
      await expect(panel, `${item.label} closes`).toHaveCount(0);
      await expect(trigger, `${item.label} returns focus`).toBeFocused();
    }
  });

  test("symbol search opens as a viewport-contained dialog and returns focus", async ({ page }) => {
    const trigger = page.getByRole("button", { name: /^EURUSD\b/ }).first();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Symbol Search" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Search symbol" })).toBeFocused();
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box && viewport).toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(8);
    expect(box!.y).toBeGreaterThanOrEqual(8);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width - 8);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height - 8);

    // The catalog has ~2000 symbols: mounting them all made opening and typing take
    // 0.2-0.5 s. Only the rows in view (plus overscan) are mounted; aria-setsize keeps the total.
    const list = dialog.getByRole("listbox", { name: "Symbols" });
    const options = list.getByRole("option");
    expect(await options.count()).toBeLessThanOrEqual(30);
    const total = Number((await options.first().getAttribute("aria-setsize")) ?? 0);
    if (total > 30) {
      await list.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect(list.locator(`[role="option"][aria-posinset="${total}"]`)).toBeInViewport();
      expect(await options.count()).toBeLessThanOrEqual(30);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("current price marker stays inside the live price-scale geometry", async ({ page }) => {
    const lastFixtureOpen = 1_704_067_200 + 899 * 60;
    await page.clock.setFixedTime(new Date((lastFixtureOpen + 30) * 1000));
    const chartRoot = page.getByTestId("price-chart-root");
    const priceMarker = page.getByTestId("current-price-marker");
    await expect(chartRoot).toBeVisible();
    await expect(priceMarker).toBeVisible();
    await expect(page.getByTestId("current-price-value")).not.toBeEmpty();
    // Until an authoritative MT5 open/closed status arrives, a current candle
    // keeps the clock fallback instead of dropping the countdown row.
    await expect(page.getByTestId("current-price-countdown")).not.toBeEmpty();
    await expect(priceMarker).toHaveAttribute("data-symbol", "EURUSD");

    const markerPartColors = await Promise.all(
      [
        page.getByTestId("current-price-value"),
        page.getByTestId("current-price-countdown"),
      ].map((part) => part.evaluate((element) => getComputedStyle(element).backgroundColor)),
    );
    expect(new Set(markerPartColors).size).toBe(1);

    await expectMarkerInsidePriceScale(page);

    await page.setViewportSize({ width: 1100, height: 768 });
    await expect(page.locator('[data-platform="desktop"]')).toBeVisible();
    await expect(priceMarker).toBeVisible();
    await expectMarkerInsidePriceScale(page);
  });

  // TradingView's Go to dialog (measured 2026-12-04): Date and Custom range
  // tabs, a 302px centred dialog without a scrim, Escape and outside click close.
  test("Go to matches the TradingView Date / Custom range dialog", async ({ page }) => {
    const trigger = page.getByRole("button", { name: "Go to", exact: true });
    await trigger.click();

    const dialog = page.getByRole("dialog", { name: "Go to" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("tab", { name: "Date", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("textbox")).toHaveCount(1);
    await expect(dialog.getByRole("combobox", { name: "Time" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Previous month" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Next month" })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Date", exact: true })).toBeFocused();

    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box?.width).toBe(302);
    if (box && viewport) {
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
    }

    await dialog.getByRole("tab", { name: "Custom range" }).click();
    await expect(dialog.getByRole("textbox")).toHaveCount(2);
    await expect(dialog.getByRole("combobox")).toHaveCount(2);
    await expect(dialog.getByRole("textbox", { name: "Start date" })).not.toHaveValue("");
    await expect(dialog.getByRole("textbox", { name: "End date" })).not.toHaveValue("");

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // Reopening remembers the last tab; an outside click closes it.
    await trigger.click();
    await expect(dialog.getByRole("tab", { name: "Custom range" })).toHaveAttribute("aria-selected", "true");
    await page.mouse.click(5, (viewport?.height ?? 768) - 5);
    await expect(dialog).toHaveCount(0);
  });
});
