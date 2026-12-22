import type { Page } from "@playwright/test";

/**
 * Reading ahead waits for resting hands (`services/whenIdle.ts`). Moves them
 * from the first moment of the page until `rest()`. The page's own timer does
 * it: a stall of the machine then never passes for rest.
 */
export async function keepHandsMoving(page: Page) {
  await page.addInitScript(() => {
    const beat = window.setInterval(() => window.dispatchEvent(new PointerEvent("pointermove")), 50);
    window.addEventListener("test:rest-hands", () => window.clearInterval(beat), { once: true });
  });
  return { rest: () => page.evaluate(() => { window.dispatchEvent(new Event("test:rest-hands")); }) };
}
