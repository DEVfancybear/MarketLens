import type { ReactElement } from "react";
import type { EmojiSectionId } from "@/types/emojiCatalog";
import { LineIcon } from "./RailIcons";

const FACE = (
  <>
    <circle cx="14.5" cy="14.5" r="9" />
    <circle cx="12" cy="13" r="1" fill="currentColor" stroke="none" />
    <circle cx="17" cy="13" r="1" fill="currentColor" stroke="none" />
    <path d="M10 17a5.2 5.2 0 0 0 9 0" />
  </>
);
const FLAG = <path d="M7.5 24V6.6c3-1.9 5-1.4 7.2-.2 2.3 1.2 4.5 1.2 7.3.2v12.8c-2.8 1-5 1-7.3-.2-2.2-1.2-4.2-1.7-7.2.2M7.5 13.1c3-1.9 5-1.4 7.2-.2 2.3 1.2 4.5 1.2 7.3.2" />;
const BULB = (
  <path d="M9.5 17.3a7.1 7.1 0 1 1 8 0v4h-8zM9.5 19.3h8M11.5 21.3h4v2h-4zM11.5 11.6h4M13.5 11.6v5.7" />
);

/** One drawing for each group of the emoji picker; layout of TradingView's (measured 2026-12-23). */
const PICKER_ICONS: Record<EmojiSectionId | "recent", ReactElement> = {
  recent: <path d="M14.5 5.5a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.5 9v6.5H19" />,
  smileys: FACE,
  animals: (
    <>
      <path d="M9 11 5 3l7.5 5.5M9 11a3.3 3.3 0 0 0 3.5-2.5l2.2-.8 2-2.2c1 1.5 1 3.2.2 4.8 2 .8 4.6.5 6.8-1.6 0 2.8-1 4.8-3.1 5.4 1 3.5.8 6.6.5 10.4H11.5l-1-1 2-4.2h-3" />
      <path d="M9 11c-2.2 1-3.5 2.6-3.5 5s1.4 4 3.2 4c2 0 3.3-1.4 3.3-3.3S10 13 7.3 12.8M11.5 13c1.3 0 2.2-.3 3-1" />
      <circle cx="8" cy="16.5" r=".7" fill="currentColor" stroke="none" />
    </>
  ),
  food: (
    <>
      <path d="M13.5 4.5 14.5 8.5M12.5 8.5h10a1 1 0 0 1 0 2h-10a1 1 0 0 1 0-2zM12.5 10.5l.4 4.5M22.5 10.5l-1 14H17" />
      <path d="M4.5 20.5c0-3 2.6-5 6-5s6 2 6 5M4.5 20.5h12a1 1 0 0 1 0 2h-12a1 1 0 0 1 0-2zM4.5 22.5c0 1.3.8 2 2 2h8c1.2 0 2-.7 2-2" />
      <path d="M8 18.3h1M10 17.2h1M12 18.3h1" />
    </>
  ),
  activities: (
    <path d="M14.5 5.5a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.2 8.2l12.6 12.6M20.8 8.2 8.2 20.8M11.7 5.9c.4 4.6-1.7 7.1-6.1 7.3M23.5 15.5c-5.3-.2-8.9 2.8-9 8" />
  ),
  travel: (
    <>
      <path d="M23.5 4.5c-6.5-.5-12.8 3.2-15.5 10.8l4.7 4.7c7.6-2.7 11.3-9 10.8-15.5zM9.2 12l6.8 6.8M9.5 9.8C6.5 9.5 5 11 4 13.6l.5 1h3.7M18.2 18.5c.3 3-1.2 4.5-3.8 5.5l-1-.5v-3.7" />
      <circle cx="17.5" cy="10.5" r="2" />
      <path d="m4.5 20 2-2M4.5 23.5l4-4M8 23.5l2-2" />
    </>
  ),
  objects: BULB,
  symbols: <path d="M14 23 5.6 14.6a5.5 5.5 0 0 1 8.4-7 5.5 5.5 0 0 1 8.4 7z" />,
  flags: FLAG,
  stickers: (
    <path d="M23.5 14.5a9 9 0 1 0-9 9M23.5 14.5l-9 9v-5a4 4 0 0 1 4-4z" />
  ),
  gestures: FACE,
  signs: FLAG,
  nature: <path d="M13.5 4C11 11.5 15.5 19.2 24 19a10.2 10.2 0 0 1-9.5 5.5C8.8 24.5 4.5 20 4.5 14.7 4.5 9.3 8.3 5 13.5 4z" />,
  currency: <path d="m5 5 4.9 18L14 5l4.1 18L23 5M2.5 10.5h23M2.5 14.5h23" />,
  things: BULB,
  arrows: <path d="M3.5 14 13 4.4c1.8-1.5 4.5.8 2.8 2.7L11 11.5h11.5c2 0 2.2 1 2.2 2.5s-.2 2.5-2.2 2.5H11l4.8 4.4c1.7 1.9-1 4.2-2.8 2.7z" />,
};

export function PickerIcon({ id }: { id: EmojiSectionId | "recent" }) {
  return <LineIcon name={`picker-${id}`}>{PICKER_ICONS[id]}</LineIcon>;
}
