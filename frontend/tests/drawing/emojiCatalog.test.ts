import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_EMOJI_SELECTION,
  defaultEmojiValue,
  EMOJI_KINDS,
  EMOJI_SECTIONS,
  type EmojiCatalogItem,
  emojiKindOf,
  getEmojiCatalogItem,
  MAX_EMOJI_RECENTS,
  normalizeEmojiRecents,
  pushEmojiRecent,
} from "../../src/types/emojiCatalog";

const allItems = EMOJI_KINDS.flatMap((kind) =>
  EMOJI_SECTIONS[kind].flatMap(({ items }): readonly EmojiCatalogItem[] => items));

test("the picker has TradingView's tabs, headings and emoji", () => {
  const headings = EMOJI_KINDS.map((kind) => EMOJI_SECTIONS[kind].map(({ label }) => label));
  assert.deepEqual(headings, [
    ["Smiles & people", "Animals & nature", "Food & drink", "Activity", "Travel & places", "Objects", "Symbols", "Flags"],
    ["MarketLens"],
    ["Gestures & smileys", "Symbols & flags", "Nature", "Currency", "Objects", "Arrows"],
  ]);
  // Counted in TradingView's picker, 2026-12-23.
  assert.deepEqual(EMOJI_SECTIONS.emoji.map(({ items }) => items.length), [395, 183, 114, 111, 125, 247, 288, 257]);
  assert.equal(new Set(allItems.map(({ kind, value }) => `${kind}:${value}`)).size, allItems.length);
});

test("every tab has a picture to start with, and a picture knows its tab", () => {
  for (const kind of EMOJI_KINDS) {
    assert.ok(getEmojiCatalogItem({ kind, value: defaultEmojiValue(kind) }), kind);
    assert.equal(emojiKindOf(defaultEmojiValue(kind)), kind);
  }
  assert.equal(emojiKindOf("🫠"), "emoji", "an emoji the picker no longer offers");
});

test("recent picker history is validated, deduplicated, ordered, and bounded", () => {
  const normalized = normalizeEmojiRecents([
    { kind: "emoji", value: "😊" },
    { kind: "emoji", value: "😊" },
    { kind: "sticker", value: "🐂📈" },
    { kind: "icon", value: "unknown" },
    null,
    "bad",
  ]);
  assert.deepEqual(normalized, [
    { kind: "emoji", value: "😊" },
    { kind: "sticker", value: "🐂📈" },
  ]);

  let recents = normalized;
  for (const { kind, value } of allItems) recents = pushEmojiRecent(recents, { kind, value });
  assert.equal(recents.length, MAX_EMOJI_RECENTS);

  recents = pushEmojiRecent(recents, DEFAULT_EMOJI_SELECTION);
  recents = pushEmojiRecent(recents, DEFAULT_EMOJI_SELECTION);
  assert.deepEqual(recents[0], DEFAULT_EMOJI_SELECTION);
  assert.equal(recents.filter(({ value }) => value === DEFAULT_EMOJI_SELECTION.value).length, 1);
});
