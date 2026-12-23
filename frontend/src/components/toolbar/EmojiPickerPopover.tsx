"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import {
  EMOJI_KINDS,
  EMOJI_SECTIONS,
  getEmojiCatalogItem,
  type EmojiCatalogItem,
  type EmojiCatalogSection,
  type EmojiPickerKind,
  type EmojiSectionId,
} from "@/types/emojiCatalog";
import type { AppLanguage } from "@/i18n/localization";
import { useI18n } from "@/hooks/useI18n";
import {
  drawingToolPreferencesAtom,
  selectEmojiPickerItemAtom,
  setActiveToolAtom,
} from "@/store/chartStore";
import {
  EMOJI_SHEET_COLUMNS,
  emojiSheet,
  emojiSheetId,
  emojiSheetParts,
  prepareEmojiSheets,
  subscribeEmojiSheets,
  type EmojiSheetState,
} from "@/services/emojiSheets";
import { PickerIcon } from "./PickerIcons";

type CategoryId = EmojiSectionId | "recent";

const TAB_NAMES: Record<AppLanguage, Record<EmojiPickerKind, string>> = {
  en: { emoji: "Emojis", sticker: "Stickers", icon: "Icons" },
  vi: { emoji: "Emoji", sticker: "Nhãn dán", icon: "Biểu tượng" },
};
const RECENT_NAME: Record<AppLanguage, string> = { en: "Recently used", vi: "Dùng gần đây" };
const VIETNAMESE_SECTIONS: Record<EmojiSectionId, string> = {
  smileys: "Mặt cười & con người",
  animals: "Động vật & thiên nhiên",
  food: "Đồ ăn & thức uống",
  activities: "Hoạt động",
  travel: "Du lịch & địa điểm",
  objects: "Đồ vật",
  symbols: "Biểu tượng",
  flags: "Cờ",
  stickers: "MarketLens",
  gestures: "Cử chỉ & mặt cười",
  signs: "Ký hiệu & cờ",
  nature: "Thiên nhiên",
  currency: "Tiền tệ",
  things: "Đồ vật",
  arrows: "Mũi tên",
};

const noSheet = (): EmojiSheetState => null;

/** A place in the drawn picture of its part of the list. */
const placeStyle = (index: number) =>
  ({ "--picture-column": index % EMOJI_SHEET_COLUMNS, "--picture-row": Math.floor(index / EMOJI_SHEET_COLUMNS) }) as CSSProperties;

/** Buttons of one part of a group. With a sheet they show their place in its picture, else the character. */
function PickerButtons({ items, sheetId }: { items: readonly EmojiCatalogItem[]; sheetId?: string }) {
  const sheet = useSyncExternalStore(
    subscribeEmojiSheets,
    sheetId === undefined ? noSheet : () => emojiSheet(sheetId),
    noSheet,
  );
  return (
    <div
      data-picker-sheet={sheet === null ? undefined : sheet ? "drawn" : "waiting"}
      className="contents"
      style={sheet ? ({ "--picture": `url(${sheet.url})`, "--picture-cell": `${sheet.cell}px` } as CSSProperties) : undefined}
    >
      {items.map(({ value, label: name }, index) => (
        <button
          key={value}
          type="button"
          data-emoji-item={value}
          title={name === value ? undefined : name}
          aria-label={name}
          style={sheetId === undefined ? undefined : placeStyle(index)}
        >
          {sheet === null ? value : null}
        </button>
      ))}
    </div>
  );
}

/** One of up to 1,700 pictures: the clicks are taken by the list around them. */
function PickerSection({ id, label, items, drawn }: PickerSectionContent) {
  return (
    <section data-picker-section={id} style={{ "--picker-items": items.length } as CSSProperties}>
      <h3>{label}</h3>
      <div>
        {drawn
          ? emojiSheetParts(items).map((part, index) => (
              <PickerButtons key={part[0].value} items={part} sheetId={emojiSheetId(id, index)} />
            ))
          : <PickerButtons items={items} />}
      </div>
    </section>
  );
}

interface PickerSectionContent {
  readonly id: CategoryId;
  readonly label: string;
  readonly items: readonly EmojiCatalogItem[];
  /** Its pictures are drawn ahead (`emojiSheets.ts`). */
  readonly drawn?: boolean;
}

/**
 * What a tab shows. A hook, so that the React Compiler keeps the pictures while
 * the list scrolls: inside the picker they would depend on the scroll position.
 */
function usePickerSections(tab: EmojiPickerKind): readonly PickerSectionContent[] {
  const { language } = useI18n();
  const { emojiRecents } = useAtomValue(drawingToolPreferencesAtom);
  const recentItems = emojiRecents
    .filter(({ kind }) => kind === tab)
    .map(getEmojiCatalogItem)
    .filter((item) => item !== undefined);
  return [
    ...(recentItems.length > 0 ? [{ id: "recent" as const, label: RECENT_NAME[language], items: recentItems }] : []),
    ...EMOJI_SECTIONS[tab].map((section: EmojiCatalogSection & { id: EmojiSectionId }) => ({
      ...section,
      label: language === "vi" ? VIETNAMESE_SECTIONS[section.id] : section.label,
      drawn: tab === "emoji",
    })),
  ];
}

/**
 * TradingView's emoji picker (measured 2026-12-23): a bar with one icon for each
 * group of the open tab, the groups below each other in one list, the three tabs
 * at the bottom. "Recently used" comes first once something was picked. A click
 * on a picture takes the tool of its tab in hand; `onPicked` closes the picker.
 */
export function EmojiPickerPopover({ initialTab, onPicked }: { initialTab?: EmojiPickerKind; onPicked: () => void }) {
  const { language } = useI18n();
  const { emojiSelection } = useAtomValue(drawingToolPreferencesAtom);
  const selectItem = useSetAtom(selectEmojiPickerItemAtom);
  const setActiveTool = useSetAtom(setActiveToolAtom);
  const [tab, setTab] = useState(initialTab ?? emojiSelection.kind);
  const [scrolledTo, setScrolledTo] = useState<CategoryId | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Again for a page zoom or theme changed since the pointer entered the rail.
  useEffect(prepareEmojiSheets, []);

  const sections = usePickerSections(tab);
  const current = sections.find(({ id }) => id === scrolledTo)?.id ?? sections[0].id;

  const sectionElements = () => [
    ...(listRef.current?.querySelectorAll<HTMLElement>("[data-picker-section]") ?? []),
  ];
  const followScroll = () => {
    const top = listRef.current?.scrollTop ?? 0;
    const shown = sectionElements().findLast((element) => element.offsetTop <= top + 1);
    setScrolledTo((shown?.dataset.pickerSection as CategoryId | undefined) ?? null);
  };
  const goTo = (id: CategoryId) => {
    const target = sectionElements().find((element) => element.dataset.pickerSection === id);
    if (target) listRef.current?.scrollTo({ top: target.offsetTop });
  };
  const openTab = (kind: EmojiPickerKind) => {
    setTab(kind);
    setScrolledTo(null);
    listRef.current?.scrollTo({ top: 0 });
  };
  const pick = (event: MouseEvent) => {
    const value = (event.target as Element).closest<HTMLElement>("[data-emoji-item]")?.dataset.emojiItem;
    if (value === undefined) return;
    selectItem({ kind: tab, value });
    setActiveTool(tab);
    onPicked();
  };

  return (
    <div data-emoji-picker className="tv-picker">
      <div className="tv-picker-categories">
        {sections.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={current === id}
            onClick={() => goTo(id)}
          >
            <PickerIcon id={id} />
          </button>
        ))}
      </div>
      <div
        ref={listRef}
        id="emoji-picker-panel"
        role="tabpanel"
        aria-labelledby={`emoji-picker-tab-${tab}`}
        data-picker-tab={tab}
        className="tv-picker-list"
        onScroll={followScroll}
        onClick={pick}
      >
        {sections.map((section) => <PickerSection key={section.id} {...section} />)}
      </div>
      <div role="tablist" aria-label={language === "vi" ? "Loại biểu tượng" : "Icon type"} className="tv-picker-tabs">
        {EMOJI_KINDS.map((kind) => (
          <button
            key={kind}
            id={`emoji-picker-tab-${kind}`}
            type="button"
            role="tab"
            aria-selected={tab === kind}
            aria-controls="emoji-picker-panel"
            tabIndex={tab === kind ? 0 : -1}
            onClick={() => openTab(kind)}
          >
            {TAB_NAMES[language][kind]}
          </button>
        ))}
      </div>
    </div>
  );
}
