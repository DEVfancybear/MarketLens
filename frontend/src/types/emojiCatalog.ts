import { EMOJI_LIST } from "./emojiList";

/** The tabs of the picker. Each places a drawing tool of the same name. */
export const EMOJI_KINDS = ["emoji", "sticker", "icon"] as const;
export type EmojiPickerKind = (typeof EMOJI_KINDS)[number];

export interface EmojiCatalogItem {
  readonly kind: EmojiPickerKind;
  readonly value: string;
  readonly label: string;
}

export interface EmojiPickerSelection {
  readonly kind: EmojiPickerKind;
  readonly value: string;
}

export const MAX_EMOJI_RECENTS = 24;

const labelled = (kind: EmojiPickerKind, items: readonly (readonly [value: string, label: string])[]) =>
  items.map(([value, label]) => ({ kind, value, label }));

const STICKERS = labelled("sticker", [
  ["🐂📈", "Bull market"],
  ["🐻📉", "Bear market"],
  ["🚀🌕", "To the moon"],
  ["💎🙌", "Diamond hands"],
  ["🔥🔥", "On fire"],
  ["🎯✅", "Target hit"],
  ["⚡📈", "Momentum up"],
  ["⚡📉", "Momentum down"],
  ["🧲💰", "Money magnet"],
  ["🧠💡", "Trading idea"],
  ["🤖📊", "Algo trading"],
  ["👑🏆", "Winning trade"],
  ["🦄🚀", "Unicorn launch"],
  ["🌊🏄", "Ride the wave"],
  ["💸💸", "Money flying"],
  ["🧨💥", "Breakout"],
  ["🛡️⚔️", "Defend level"],
  ["🔔👀", "Watch alert"],
  ["🧱🧱", "Strong wall"],
  ["🪜📈", "Step higher"],
  ["🪜📉", "Step lower"],
  ["🦈💰", "Market shark"],
  ["🐋📊", "Whale activity"],
  ["🦅🎯", "Eagle eye"],
  ["🍀💰", "Lucky trade"],
  ["🧊🥶", "Frozen market"],
  ["🌋🔥", "Volatility"],
  ["🌪️📊", "Market turbulence"],
  ["☕📈", "Morning setup"],
  ["🌙📉", "Night session"],
  ["☀️📈", "Day session"],
  ["🧭🗺️", "Market direction"],
  ["🔍💎", "Hidden gem"],
  ["🚨📉", "Risk warning"],
  ["🎉💰", "Take profit"],
  ["😭📉", "Stop loss"],
  ["😎✅", "Trade confirmed"],
  ["🤔❓", "Wait and see"],
  ["✋⛔", "Do not trade"],
  ["🙏🍀", "Good luck"],
  ["🏎️💨", "Fast market"],
  ["🐌⏳", "Slow market"],
  ["🎢📊", "Choppy market"],
  ["🧪📈", "Test strategy"],
  ["📌🎯", "Key level"],
  ["💡⚡", "Strong signal"],
  ["❤️‍🔥📈", "Love this setup"],
  ["🏁🏆", "Trade complete"],
]);

/** Signs in the colour of the drawing: \uFE0E keeps them out of the colour font. */
const signs = (items: readonly (readonly [value: string, label: string])[]) =>
  labelled("icon", items.map(([value, label]) => [`${value}\uFE0E`, label] as const));

const ICONS = {
  gestures: signs([
    ["☺", "Smile"], ["☻", "Filled smile"], ["☹", "Frown"], ["☝", "Point up"], ["☟", "Point down"], ["☜", "Point left"], ["☞", "Point right"], ["✌", "Victory"], ["✍", "Writing"],
  ]),
  signs: signs([
    ["⚐", "Flag"], ["⚑", "Filled flag"], ["♥", "Heart"], ["♡", "Heart outline"], ["★", "Filled star"], ["☆", "Star"], ["☑", "Checked box"], ["✓", "Check"], ["✔", "Heavy check"],
    ["✕", "Close"], ["✖", "Cross"], ["✚", "Plus"], ["●", "Filled circle"], ["○", "Circle"], ["■", "Filled square"], ["□", "Square"], ["◆", "Diamond"], ["◇", "Diamond outline"],
    ["▲", "Triangle up"], ["△", "Triangle up outline"], ["▼", "Triangle down"], ["▽", "Triangle down outline"], ["⬟", "Pentagon"], ["⬢", "Hexagon"], ["⚠", "Warning"], ["!", "Exclamation"], ["?", "Question"],
    ["+", "Plus"], ["−", "Minus"], ["×", "Multiply"], ["÷", "Divide"], ["≈", "Approximately"], ["≠", "Not equal"], ["≤", "Less or equal"], ["≥", "Greater or equal"], ["∞", "Infinity"],
    ["%", "Percent"], ["#", "Hash"], ["@", "At"], ["&", "Ampersand"], ["♠", "Spade"], ["♣", "Club"], ["♦", "Diamond suit"], ["♫", "Music"], ["☯", "Yin yang"],
    ["⌘", "Command"], ["⌁", "Wave"],
  ]),
  nature: signs([["☀", "Sun"], ["☁", "Cloud"], ["☂", "Umbrella"], ["☃", "Snowman"], ["❄", "Snowflake"], ["☾", "Moon"], ["⚡", "Lightning"], ["✿", "Flower"]]),
  currency: signs([["€", "Euro"], ["£", "Pound"], ["$", "Dollar"], ["₹", "Rupee"], ["¥", "Yen"], ["₽", "Ruble"], ["₩", "Won"], ["₺", "Lira"], ["₿", "Bitcoin"]]),
  things: signs([["⌂", "Home"], ["⚙", "Gear"], ["✉", "Envelope"], ["☎", "Phone"], ["⌛", "Hourglass"], ["✂", "Scissors"], ["✎", "Pencil"], ["⚓", "Anchor"], ["⚖", "Scales"]]),
  arrows: signs([
    ["↑", "Arrow up"], ["↓", "Arrow down"], ["←", "Arrow left"], ["→", "Arrow right"], ["↗", "Arrow up right"], ["↘", "Arrow down right"], ["↖", "Arrow up left"], ["↙", "Arrow down left"], ["↔", "Horizontal arrows"],
    ["↕", "Vertical arrows"], ["➜", "Arrow"], ["➤", "Arrow head"], ["⇧", "Wide arrow up"], ["⇩", "Wide arrow down"], ["⇦", "Wide arrow left"], ["⇨", "Wide arrow right"], ["↺", "Turn left"], ["↻", "Turn right"],
  ]),
};

const emoji = (section: keyof typeof EMOJI_LIST) =>
  EMOJI_LIST[section].trim().split(/\s+/).map((value): EmojiCatalogItem => ({ kind: "emoji", value, label: value }));

/** Tabs and headings of the picker, in TradingView's order (2026-12-23). */
export const EMOJI_SECTIONS = {
  emoji: [
    { id: "smileys", label: "Smiles & people", items: emoji("smileys") },
    { id: "animals", label: "Animals & nature", items: emoji("animals") },
    { id: "food", label: "Food & drink", items: emoji("food") },
    { id: "activities", label: "Activity", items: emoji("activities") },
    { id: "travel", label: "Travel & places", items: emoji("travel") },
    { id: "objects", label: "Objects", items: emoji("objects") },
    { id: "symbols", label: "Symbols", items: emoji("symbols") },
    { id: "flags", label: "Flags", items: emoji("flags") },
  ],
  sticker: [{ id: "stickers", label: "MarketLens", items: STICKERS }],
  icon: [
    { id: "gestures", label: "Gestures & smileys", items: ICONS.gestures },
    { id: "signs", label: "Symbols & flags", items: ICONS.signs },
    { id: "nature", label: "Nature", items: ICONS.nature },
    { id: "currency", label: "Currency", items: ICONS.currency },
    { id: "things", label: "Objects", items: ICONS.things },
    { id: "arrows", label: "Arrows", items: ICONS.arrows },
  ],
} as const satisfies Record<EmojiPickerKind, readonly EmojiCatalogSection[]>;

export interface EmojiCatalogSection {
  readonly id: string;
  readonly label: string;
  readonly items: readonly EmojiCatalogItem[];
}

export type EmojiSectionId = (typeof EMOJI_SECTIONS)[EmojiPickerKind][number]["id"];

const catalog = new Map<string, EmojiCatalogItem>(EMOJI_KINDS.flatMap((kind) =>
  EMOJI_SECTIONS[kind].flatMap(({ items }) => items.map((item) => [`${kind}:${item.value}`, item] as const))));

const DEFAULT_VALUES: Record<EmojiPickerKind, string> = { emoji: "😀", sticker: "🐂📈", icon: "☺\uFE0E" };

/** The picture of a tool nothing was picked for. */
export const defaultEmojiValue = (kind: EmojiPickerKind): string => DEFAULT_VALUES[kind];

export const DEFAULT_EMOJI_SELECTION: EmojiPickerSelection = { kind: "emoji", value: DEFAULT_VALUES.emoji };

export function isEmojiKind(value: unknown): value is EmojiPickerKind {
  return (EMOJI_KINDS as readonly unknown[]).includes(value);
}

export function getEmojiCatalogItem(selection: EmojiPickerSelection): EmojiCatalogItem | undefined {
  return catalog.get(`${selection.kind}:${selection.value}`);
}

/** The tab a picture is from; a saved emoji the picker no longer has is still an emoji. */
export function emojiKindOf(value: string): EmojiPickerKind {
  return EMOJI_KINDS.find((kind) => getEmojiCatalogItem({ kind, value })) ?? "emoji";
}

export function normalizeEmojiRecents(value: unknown): EmojiPickerSelection[] {
  if (!Array.isArray(value)) return [];
  const result = new Map<string, EmojiPickerSelection>();
  for (const candidate of value as unknown[]) {
    if (typeof candidate !== "object" || candidate === null) continue;
    const { kind, value: picked } = candidate as Partial<EmojiPickerSelection>;
    if (!isEmojiKind(kind) || typeof picked !== "string") continue;
    const selection = { kind, value: picked };
    if (!getEmojiCatalogItem(selection)) continue;
    const key = `${kind}:${picked}`;
    if (!result.has(key)) result.set(key, selection);
    if (result.size >= MAX_EMOJI_RECENTS) break;
  }
  return [...result.values()];
}

export function pushEmojiRecent(
  recents: readonly EmojiPickerSelection[],
  selection: EmojiPickerSelection,
): EmojiPickerSelection[] {
  return normalizeEmojiRecents([selection, ...recents]);
}
