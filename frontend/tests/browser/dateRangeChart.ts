import { expect, type Page } from "@playwright/test";

export const target = process.env.CHART_SWITCH_BENCHMARK;
const intervals = {
  All: "1M", "1D": "1", "5D": "5", "1M": "30", "3M": "1h",
  "6M": "2h", YTD: "1D", "1Y": "1D", "5Y": "1W",
};
export type RangeId = keyof typeof intervals;
export const presets = Object.keys(intervals) as RangeId[];

export class DateRangeChart {
  constructor(readonly page: Page) {}

  tab(id: RangeId) {
    return this.page.locator('[data-name="date-range-tab-' + id + '"]');
  }

  async open() {
    await this.page.goto(target === "live" ? "https://tradingterminal.io.vn/" : "/");
    await expect(this.page.getByTestId("current-price-marker")).toBeVisible({ timeout: 30_000 });
    await expect(this.tab("All")).toBeEnabled();
    await this.page.bringToFront();
    expect(await this.page.evaluate(() => document.visibilityState)).toBe("visible");
  }

  async ready(id: RangeId) {
    await expect(this.tab(id)).toHaveAttribute("aria-pressed", "true");
    await expect(this.page.locator(".chart-hud").getByText(intervals[id], { exact: true })).toBeVisible();
    await expect(this.page.getByTestId("current-price-marker")).toBeVisible({ timeout: 15_000 });
    await expect(this.tab(id)).toBeEnabled();
  }

  observe() {
    return this.page.evaluateHandle(labels => {
      const frames: number[] = [];
      const clicks: string[] = [];
      const presses: number[] = [];
      const delays: number[] = [];
      let missing = 0;
      let last = 0;
      const marker = '[data-testid="current-price-marker"]';
      let sampled = 0;
      function sample(now: number) {
        if (last) frames.push(now - last);
        last = now;
        if (!document.querySelector(marker)) missing++;
        else if (presses.length > sampled &&
            document.querySelector(".chart-hud")?.textContent?.split("·")[1]?.trim() === labels[clicks.at(-1) as RangeId] &&
            document.querySelector('.chart-range-button[aria-pressed=true]')?.textContent === clicks.at(-1) &&
            !document.querySelector('.chart-range-button:disabled')) {
          sampled = presses.length;
          delays.push(Math.round(performance.now() - presses.at(-1)!));
        }
        frame = requestAnimationFrame(sample);
      }
      let frame = requestAnimationFrame(sample);
      function record(event: MouseEvent) {
        const tab = (event.target as Element).closest(".chart-range-button");
        if (!tab) return;
        clicks.push(tab.textContent ?? "");
        presses.push(performance.now());
      }
      document.addEventListener("click", record, true);
      return () => {
        cancelAnimationFrame(frame);
        document.removeEventListener("click", record, true);
        return {
          clicks, missing, delays, gaps: presses.slice(1).map((v,i) => Math.round(v - presses[i])),
          peakMs: Math.round(Math.max(...frames)), over50ms: frames.filter(ms => ms > 50.1).length,
        };
      };
    }, intervals);
  }
}
