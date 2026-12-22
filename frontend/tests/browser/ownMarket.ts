import { expect, type Page } from "@playwright/test";
import type {} from "../../src/services/chartPerformanceProbe";
import { fulfillIndicatorRuntimeCompute } from "./indicatorRuntimeRoute";

/**
 * Every feed of the API answers with this list of MT5 symbols and nothing else: no live price, no bars, no
 * other catalog. `npm run dev` asks production for them otherwise, and then a live quote moves the price label
 * of the fixture's chart, the app reads ahead for real symbols, and "GBPUSD" also finds FXCM's.
 * Routes that a spec adds afterwards win over these.
 */
export async function ownMarket(page: Page, symbols: readonly string[] = []) {
  await page.route(/\/api\/v1\/[^/]+\/symbols/, (route) => {
    const own = route.request().url().includes("/mt5/") ? symbols : [];
    return route.fulfill({
      json: {
        connected: true,
        source: "playwright",
        count: own.length,
        streamSymbols: own,
        symbols: own.map((name) => ({
          name, description: name, visible: true, digits: 5, point: 0.00001, spread: 0,
          trade_mode: 4, currency_base: name.slice(0, 3), currency_profit: name.slice(3),
        })),
      },
    });
  });
  await page.route(/\/api\/v1\/[^/]+\/(history|ticks)\?/, (route) =>
    route.fulfill({ json: { connected: true, source: "playwright", candles: [], ticks: [], hasMore: false } }));
  await page.routeWebSocket(/\/api\/v1\/[^/]+\/stream/, () => undefined);
}

const PHASE2_INDICATORS = [
  { type: "fixture-overlay", name: "Fixture overlay", overlay: true },
  { type: "fixture-pane-a", name: "Fixture pane A", overlay: false },
  { type: "fixture-pane-b", name: "Fixture pane B", overlay: false },
];

/** The indicators of `chartBenchmarkProfile=phase2`: one line on the price chart and two panes under it. */
export async function ownPhase2Indicators(page: Page) {
  await page.route("**/api/v1/indicator-runtime/**", async (route) => {
    if (route.request().url().endsWith("/catalog")) {
      await route.fulfill({
        json: {
          indicators: PHASE2_INDICATORS.map((definition) => ({
            ...definition, shortTitle: definition.name, inputs: [], styles: [], requiresHistoryContext: false, sourceAvailable: false,
          })),
          errors: [],
        },
      });
      return;
    }
    await fulfillIndicatorRuntimeCompute(route, ({ indicatorId, indicatorType, candles = [] }) => ({
      result: {
        id: indicatorId,
        series: [{
          key: "line", type: "line", color: "#818cf8",
          data: candles.map(({ time, close }, index) => ({
            time, value: indicatorType === "fixture-overlay" ? close : 40 + (index % 21),
          })),
        }],
      },
      errors: [],
    }));
  });
}

/**
 * Waits until the phase2 indicators have their panes. They come a moment after the page is ready and halve the
 * price pane (792 px to 395 px): a place measured before that is somewhere else when it is clicked.
 */
export async function phase2PanesSettled(page: Page) {
  let previous = "";
  await expect.poll(async () => {
    const boxes = await page.evaluate(() => window.__chartInteractionTest?.snapshot().paneBoxes ?? []);
    const now = JSON.stringify(boxes);
    const same = now === previous;
    previous = now;
    return same ? boxes.length : 0;
  }, { intervals: [100], message: "the panes of the phase2 indicators" }).toBe(3);
}
