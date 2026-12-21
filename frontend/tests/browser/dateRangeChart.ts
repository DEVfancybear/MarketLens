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

  observe(indicators = 0) {
    return this.page.evaluateHandle(({ labels, indicators }) => {
      const frames: number[] = [];
      const stalls: { pick: string | undefined; selected: string | null | undefined; gapMs: number }[] = [];
      const clicks: string[] = [];
      const selections: string[] = [];
      const selected = () => document.querySelector('.chart-range-button[aria-pressed=true]')?.textContent;
      let previous = selected();
      const presses: number[] = [];
      const delays: number[] = [];
      let missing = 0;
      let missingIndicators = 0;
      let last = 0;
      const marker = '[data-testid="current-price-marker"]';
      let sampled = 0;
      function sample(now: number) {
        const active = selected();
        if (last) {
          const gapMs = Math.round((now - last) * 1000) / 1000;
          frames.push(gapMs);
          if (gapMs > 50) stalls.push({ pick: clicks.at(-1), selected: active, gapMs });
        }
        last = now;
        if (active && active !== previous) selections.push(active);
        previous = active;
        if (indicators && document.querySelectorAll("[data-indicator-status-value]").length < indicators) {
          missingIndicators++;
        }
        if (!document.querySelector(marker)) missing++;
        else if (presses.length > sampled &&
            document.querySelector(".chart-hud")?.textContent?.split("·")[1]?.trim() === labels[clicks.at(-1) as RangeId] &&
            active === clicks.at(-1) &&
            !document.querySelector('.chart-range-button[aria-busy=true]') &&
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
          clicks, selections, missing, missingIndicators, delays, gaps: presses.slice(1).map((v,i) => Math.round(v - presses[i])),
          frameCount: frames.length,
          p95Ms: Number(frames.sort((a, b) => a - b)[Math.ceil(frames.length * 0.95) - 1]?.toFixed(1)),
          peakMs: Number(Math.max(...frames).toFixed(3)), over50ms: stalls.length, stalls,
        };
      };
    }, { labels: intervals, indicators });
  }
}
