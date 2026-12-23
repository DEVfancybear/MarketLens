import { EMOJI_SECTIONS } from "@/types/emojiCatalog";

let started = false;

/**
 * Lets the browser prepare the picker's emoji while it has nothing else to do.
 * The first layout of an emoji takes 0.4 ms, so the first group alone held up
 * the first opening for 0.3 s. A canvas fills the same cache as long as it has
 * the size and the font of the picker's buttons (globals.css).
 */
export function warmEmojiPictures() {
  if (started || typeof window.requestIdleCallback !== "function") return;
  started = true;
  const g = document.createElement("canvas").getContext("2d");
  if (!g) return;
  g.font = `21px ${getComputedStyle(document.documentElement).getPropertyValue("--font-emoji")}`;
  const pictures = EMOJI_SECTIONS.emoji.flatMap(({ items }) => items);
  let next = 0;
  const work = (idle: IdleDeadline) => {
    // The browser ends an idle turn before the next frame, or after 50 ms.
    while (next < pictures.length && idle.timeRemaining() > 1) g.measureText(pictures[next++].value);
    if (next < pictures.length) window.requestIdleCallback(work);
  };
  window.requestIdleCallback(work);
}
