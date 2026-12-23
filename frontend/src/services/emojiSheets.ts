import { EMOJI_SECTIONS, type EmojiCatalogItem } from "@/types/emojiCatalog";

/** Emoji in one picture: seven rows of the picker. */
export const EMOJI_SHEET_SIZE = 63;
export const EMOJI_SHEET_COLUMNS = 9;
/** Side of a picker button and size of its emoji in CSS pixels (globals.css, `.tv-picker-list`). */
const CELL = 38;
const FONT_SIZE = 21;

export interface EmojiSheet {
  readonly url: string;
  /** Side of a cell in CSS pixels; a whole number of screen pixels, so up to one of them more than a button. */
  readonly cell: number;
}

/** `undefined`: not drawn yet. `null`: this browser cannot, the picker shows the characters. */
export type EmojiSheetState = EmojiSheet | null | undefined;

export function emojiSheetParts(items: readonly EmojiCatalogItem[]): EmojiCatalogItem[][] {
  return Array.from({ length: Math.ceil(items.length / EMOJI_SHEET_SIZE) }, (_, part) =>
    items.slice(part * EMOJI_SHEET_SIZE, (part + 1) * EMOJI_SHEET_SIZE));
}

export const emojiSheetId = (section: string, part: number) => `${section}:${part}`;

let worker: Worker | null | undefined;
let drawnFor = "";
let sheets = new Map<string, EmojiSheet>();
const listeners = new Set<() => void>();

const announce = () => listeners.forEach((listener) => listener());

function forgetSheets() {
  for (const { url } of sheets.values()) URL.revokeObjectURL(url);
  sheets = new Map();
}

function giveUp() {
  worker?.terminate();
  worker = null;
  forgetSheets();
  announce();
}

export function subscribeEmojiSheets(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const emojiSheet = (id: string): EmojiSheetState => (worker === null ? null : sheets.get(id));

/**
 * Has a worker draw the picker's emoji into pictures, once for each screen scale
 * and theme. As characters they cost the page 0.4 ms each in the first layout,
 * and the browser drew them again for every stretch that scrolled into view:
 * tasks of up to 60 ms, seen as a list that sticks.
 */
export function prepareEmojiSheets() {
  if (worker === null) return;
  const scale = window.devicePixelRatio || 1;
  const root = getComputedStyle(document.documentElement);
  const ink = root.getPropertyValue("--picker-ink").trim();
  const wanted = `${scale} ${ink}`;
  if (wanted === drawnFor) return;
  drawnFor = wanted;
  worker?.terminate();
  forgetSheets();
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function") return giveUp();
  try {
    worker = new Worker("/emoji-sheets-v1.js");
  } catch {
    return giveUp();
  }
  const cell = Math.ceil(CELL * scale);
  worker.onmessage = ({ data }: MessageEvent<{ id: string; picture: Blob | null }>) => {
    if (!data.picture) return giveUp();
    sheets.set(data.id, { url: URL.createObjectURL(data.picture), cell: cell / scale });
    announce();
  };
  worker.onerror = (event) => {
    event.preventDefault();
    giveUp();
  };
  for (const section of EMOJI_SECTIONS.emoji) {
    emojiSheetParts(section.items).forEach((items, part) =>
      worker?.postMessage({
        id: emojiSheetId(section.id, part),
        pictures: items.map(({ value }) => value),
        columns: EMOJI_SHEET_COLUMNS,
        cell,
        middle: (CELL * scale) / 2,
        font: `${FONT_SIZE * scale}px ${root.getPropertyValue("--font-emoji")}`,
        ink,
      }));
  }
}
