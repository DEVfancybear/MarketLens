"use client";

import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useFloatingSurface } from "@/hooks/useFloatingSurface";
import type { LineStyle } from "@/types/drawing";
import { cn } from "@/utils/cn";
import {
  TRADINGVIEW_COLOR_NAMES,
  TRADINGVIEW_COLOR_PALETTE,
  colorOpacity,
  colorWithOpacity,
  hexToHsv,
  hsvToHex,
  normalizeHexColor,
  normalizeOpacity,
  type HsvColor,
} from "./colorPickerModel";

const CUSTOM_COLOR_STORAGE_KEY = "tradingview.customColors.v1";
const CUSTOM_COLOR_LIMIT = 9;
/** TradingView's line thickness choices in the colour picker. */
export const LINE_THICKNESSES = [1, 2, 3, 4] as const;
export const LINE_STYLE_OPTIONS: readonly { value: LineStyle; label: string }[] = [
  { value: "solid", label: "Line" },
  { value: "dashed", label: "Dashed line" },
  { value: "dotted", label: "Dotted line" },
];

/** Thickness / line style shown under the palette (TradingView line colours). */
export interface ColorLineOptions {
  width: number;
  style?: LineStyle;
  onWidth: (width: number) => void;
  onStyle?: (style: LineStyle) => void;
}

export interface ColorPickerPopoverProps {
  value?: string;
  opacity?: number;
  onChange: (color: string) => void;
  onOpacityChange?: (opacity: number) => void;
  onClose: () => void;
  side?: "bottom" | "right";
  /** Open at a viewport point instead of below/right of the focused element
   *  (e.g. from a context menu that closes as the picker opens). */
  anchorPoint?: { x: number; y: number };
  className?: string;
  dataDrawingToolbarPopover?: boolean;
  /** Adds TradingView's Thickness and Line style rows (line colour buttons). */
  line?: ColorLineOptions;
}

function customColorsFromStorage(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(CUSTOM_COLOR_STORAGE_KEY) ?? "[]",
    );
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((color): color is string => typeof color === "string")
      .map((color) => normalizeHexColor(color))
      .slice(0, CUSTOM_COLOR_LIMIT);
  } catch {
    return [];
  }
}

function persistCustomColor(color: string): string[] {
  const normalized = normalizeHexColor(color);
  // TradingView appends: the newest custom colour sits just left of "+".
  const next = [
    ...customColorsFromStorage().filter((item) => item !== normalized),
    normalized,
  ].slice(-CUSTOM_COLOR_LIMIT);
  try {
    window.localStorage.setItem(CUSTOM_COLOR_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private browsing or embedded webviews.
  }
  return next;
}

function removeCustomColor(color: string): string[] {
  const next = customColorsFromStorage().filter((item) => item !== color);
  try {
    window.localStorage.setItem(CUSTOM_COLOR_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private browsing or embedded webviews.
  }
  return next;
}

/** TradingView opens the picker flush under a dialog colour button and 2px
 *  under a floating-toolbar button, left edges aligned. */
function pickerAnchor(
  element: HTMLElement | null,
  side: "bottom" | "right",
  gap: number,
) {
  const bounds = element?.getBoundingClientRect();
  if (!bounds) return { x: 8, y: 8 };
  return side === "right"
    ? { x: bounds.right + 6, y: bounds.top }
    : { x: bounds.left, y: bounds.bottom + gap };
}

export function ColorPickerPopover({
  value,
  opacity,
  onChange,
  onOpacityChange,
  onClose,
  side = "bottom",
  anchorPoint,
  className,
  dataDrawingToolbarPopover,
  line,
}: ColorPickerPopoverProps) {
  // The element focused when the picker opened (its swatch button), read once.
  const [anchorElement] = useState<HTMLElement | null>(() =>
    !anchorPoint &&
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const gap = dataDrawingToolbarPopover ? 2 : 0;
  // Floating toolbar and context-menu pickers use TradingView's glass card;
  // pickers opened from a dialog are solid.
  const glass = dataDrawingToolbarPopover || anchorPoint != null;
  const [anchor, setAnchor] = useState(() =>
    anchorPoint ?? pickerAnchor(anchorElement, side, gap),
  );
  const fixedAnchor = anchorPoint != null;
  const [view, setView] = useState<"palette" | "custom">("palette");
  const [customColors, setCustomColors] = useState<string[]>([]);
  const normalizedValue = normalizeHexColor(value);
  const effectiveOpacity =
    opacity === undefined
      ? colorOpacity(value)
      : normalizeOpacity(opacity);
  const [draftHex, setDraftHex] = useState(normalizedValue);
  const [draftHsv, setDraftHsv] = useState<HsvColor>(() =>
    hexToHsv(normalizedValue),
  );
  const { surfaceRef, layout } = useFloatingSurface(anchor, 8);

  useEffect(() => setCustomColors(customColorsFromStorage()), []);

  useLayoutEffect(() => {
    if (fixedAnchor) return;
    const updateAnchor = () =>
      setAnchor((current) => {
        const next = pickerAnchor(anchorElement, side, gap);
        return current.x === next.x && current.y === next.y ? current : next;
      });
    updateAnchor();
    window.addEventListener("scroll", updateAnchor, true);
    window.addEventListener("resize", updateAnchor);
    window.visualViewport?.addEventListener("scroll", updateAnchor);
    return () => {
      window.removeEventListener("scroll", updateAnchor, true);
      window.removeEventListener("resize", updateAnchor);
      window.visualViewport?.removeEventListener("scroll", updateAnchor);
    };
  }, [anchorElement, fixedAnchor, side, gap]);

  useEffect(() => {
    const closeOnOutsidePointer = (event: globalThis.PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (surfaceRef.current?.contains(target)) return;
      if (anchorElement?.contains(target)) return;
      onClose();
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        // Close only the picker: the settings dialog (window listener) and
        // the drawing hotkeys must not also see this Escape.
        event.preventDefault();
        event.stopPropagation();
        onClose();
        anchorElement?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [anchorElement, onClose, surfaceRef]);

  // tradingview.com: a pick (swatch or Add) closes the floating-toolbar
  // picker, while a settings-dialog picker stays open (Add returns to the
  // palette) so colour, opacity and line can be set in one go.
  const closeOnPick = glass;
  const applyPaletteColor = (color: string) => {
    onChange(
      onOpacityChange ? color : colorWithOpacity(color, effectiveOpacity),
    );
    if (closeOnPick) onClose();
  };

  const applyOpacity = (nextOpacity: number) => {
    if (onOpacityChange) {
      onOpacityChange(nextOpacity);
      return;
    }
    onChange(colorWithOpacity(normalizedValue, nextOpacity));
  };

  const updateDraft = (next: HsvColor) => {
    setDraftHsv(next);
    setDraftHex(hsvToHex(next));
  };

  const addCustomColor = () => {
    // TradingView's Add is never disabled; an unfinished hex does nothing.
    if (!/^#[0-9a-f]{6}$/i.test(draftHex)) return;
    const color = normalizeHexColor(draftHex);
    setCustomColors(persistCustomColor(color));
    onChange(
      onOpacityChange ? color : colorWithOpacity(color, effectiveOpacity),
    );
    if (closeOnPick) onClose();
    else setView("palette");
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={surfaceRef}
      data-chart-ui
      data-color-popover
      data-color-picker-view={view}
      data-drawing-toolbar-popover={
        dataDrawingToolbarPopover ? "true" : undefined
      }
      role="dialog"
      aria-label="Color picker"
      className={cn(
        "tv-menu tv-color-picker mobile-popover fixed z-1500 overflow-y-auto",
        glass && "tv-menu-glass",
        className,
      )}
      style={{
        left: layout.x,
        top: layout.y,
        maxWidth: layout.maxWidth || undefined,
        maxHeight: layout.maxHeight || undefined,
      }}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {view === "palette" ? (
        <>
          <PaletteView
            value={normalizedValue}
            opacity={effectiveOpacity}
            customColors={customColors}
            onPick={applyPaletteColor}
            onRemoveCustom={(color) => setCustomColors(removeCustomColor(color))}
            onOpenCustom={() => {
              setDraftHex(normalizedValue);
              setDraftHsv(hexToHsv(normalizedValue));
              setView("custom");
            }}
            onOpacityChange={applyOpacity}
          />
          {line && <LineOptionsView line={line} />}
        </>
      ) : (
        <CustomColorView
          hex={draftHex}
          hsv={draftHsv}
          onHexChange={(nextHex) => {
            setDraftHex(nextHex);
            if (/^#[0-9a-f]{6}$/i.test(nextHex)) {
              setDraftHsv(hexToHsv(nextHex));
            }
          }}
          onHsvChange={updateDraft}
          onAdd={addCustomColor}
        />
      )}
    </div>,
    document.body,
  );
}

function PaletteView({
  value,
  opacity,
  customColors,
  onPick,
  onRemoveCustom,
  onOpenCustom,
  onOpacityChange,
}: {
  value: string;
  opacity?: number;
  customColors: readonly string[];
  onPick: (color: string) => void;
  onRemoveCustom: (color: string) => void;
  onOpenCustom: () => void;
  onOpacityChange: (opacity: number) => void;
}) {
  const normalizedOpacity = normalizeOpacity(opacity);
  const opacityPercent = Math.round(normalizedOpacity * 100);
  const [removeMenu, setRemoveMenu] = useState<{ color: string; x: number; y: number } | null>(null);
  // TradingView's % box is a plain text field: it keeps what was typed and
  // applies the value (clamped to 0-100) whenever it reads as a number.
  const [opacityText, setOpacityText] = useState<string | null>(null);
  useEffect(() => {
    if (!removeMenu) return;
    const close = () => setRemoveMenu(null);
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("pointerdown", close);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [removeMenu]);
  const rows = TRADINGVIEW_COLOR_PALETTE.map((row, rowIndex) => (
    <div key={rowIndex} className="flex">
      {row.map((color, columnIndex) => (
        <PaletteColor
          key={columnIndex}
          color={color}
          label={TRADINGVIEW_COLOR_NAMES[rowIndex]?.[columnIndex] ?? color}
          selected={value === color}
          onPick={onPick}
        />
      ))}
    </div>
  ));

  return (
    <>
      {/* TradingView: greys + primaries, a 6px gap, then the six tint rows. */}
      <div data-color-grid>
        <div className="tv-color-swatches mb-[6px] flex-col">{rows.slice(0, 2)}</div>
        <div className="tv-color-swatches flex-col">{rows.slice(2)}</div>
      </div>
      <div className="tv-color-separator" />
      <div className="tv-color-swatches">
        {customColors.map((color, index) => (
          <PaletteColor
            key={`custom-${color}`}
            color={color}
            label={`Custom color ${index + 1}, ${color}`}
            selected={value === color}
            onPick={onPick}
            onContextMenu={(event) => {
              event.preventDefault();
              setRemoveMenu({ color, x: event.clientX, y: event.clientY });
            }}
          />
        ))}
        <button
          type="button"
          aria-label="Add custom color"
          title="Add custom color"
          onClick={onOpenCustom}
          className="tv-color-add"
        />
      </div>
      {removeMenu && (
        // TradingView: right-click on a custom colour opens a glass menu at the
        // pointer with one "Remove color" row; the picker stays open.
        <div
          role="menu"
          aria-label="Custom color"
          className="tv-menu tv-menu-glass tv-context-menu fixed z-1600"
          style={{ left: removeMenu.x, top: removeMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            autoFocus
            className="tv-menu-item"
            onClick={() => {
              onRemoveCustom(removeMenu.color);
              setRemoveMenu(null);
            }}
          >
            <span className="tv-menu-icon" aria-hidden="true">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28">
                <path fill="currentColor" d="M18 7h5v1h-2.01l-1.33 14.64a1.5 1.5 0 0 1-1.5 1.36H9.84a1.5 1.5 0 0 1-1.49-1.36L7.01 8H5V7h5V6c0-1.1.9-2 2-2h4a2 2 0 0 1 2 2v1Zm-6-2a1 1 0 0 0-1 1v1h6V6a1 1 0 0 0-1-1h-4ZM8.02 8l1.32 14.54a.5.5 0 0 0 .5.46h8.33a.5.5 0 0 0 .5-.46L19.99 8H8.02Z" />
              </svg>
            </span>
            <span className="tv-menu-label">Remove color</span>
          </button>
        </div>
      )}

      <label htmlFor="common-color-opacity" className="tv-color-title block">
        Opacity
      </label>
      <div className="tv-opacity-row flex h-[26px] items-center">
        <OpacitySlider
          id="common-color-opacity"
          color={value}
          opacity={normalizedOpacity}
          onChange={onOpacityChange}
        />
        <div className="tv-opacity-input-wrap">
          <input
            aria-label="Opacity percent"
            type="text"
            inputMode="numeric"
            value={opacityText ?? String(opacityPercent)}
            onFocus={() => setOpacityText(String(opacityPercent))}
            onBlur={() => setOpacityText(null)}
            onChange={(event) => {
              const text = event.target.value;
              setOpacityText(text);
              const parsed = Number.parseFloat(text);
              if (Number.isFinite(parsed)) {
                onOpacityChange(Math.max(0, Math.min(100, parsed)) / 100);
              }
            }}
            className="tv-opacity-input"
          />
          <span className="tv-opacity-percent">%</span>
        </div>
      </div>
    </>
  );
}

/** TradingView's 10px opacity bar: the colour fades in over a checkerboard, a ring marks the value. */
export function OpacitySlider({ id, label = "Opacity", color, opacity, onChange, className }: {
  id?: string;
  label?: string;
  color: string;
  opacity: number;
  onChange: (opacity: number) => void;
  className?: string;
}) {
  return (
    <div className={cn("tv-opacity-slider tv-opacity-checker", className)}>
      <span
        className="tv-opacity-gradient"
        style={{ borderColor: color, backgroundImage: `linear-gradient(90deg, transparent, ${color})` }}
      />
      <span className="tv-opacity-pointer" style={{ left: `calc((100% - 12px) * ${opacity})` }} />
      <input
        id={id}
        aria-label={label}
        type="range"
        min={0}
        max={100}
        value={Math.round(opacity * 100)}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
        className="absolute inset-x-0 inset-y-[-7px] h-6 w-full cursor-pointer opacity-0"
      />
    </div>
  );
}

function PaletteColor({
  color,
  label,
  selected,
  onPick,
  onContextMenu,
}: {
  color: string;
  label: string;
  selected: boolean;
  onPick: (color: string) => void;
  onContextMenu?: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      data-color-option
      data-color={color}
      data-white={color === "#ffffff" ? "" : undefined}
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={() => onPick(color)}
      onContextMenu={onContextMenu}
      className="tv-color-swatch"
      style={{ backgroundColor: color, borderColor: color }}
    />
  );
}

/** TradingView's Thickness (1-4px) and Line style rows under the palette. */
export function LineOptionsView({ line }: { line: ColorLineOptions }) {
  const id = useId();
  return (
    <>
      <div className="tv-color-title mt-3 first:mt-0" id={`${id}-thickness`}>
        Thickness
      </div>
      <div className="tv-segments" role="radiogroup" aria-labelledby={`${id}-thickness`}>
        {LINE_THICKNESSES.map((width) => (
          <button
            key={width}
            type="button"
            role="radio"
            aria-label={`${width}px`}
            aria-checked={line.width === width}
            onClick={() => line.onWidth(width)}
            className="tv-segment px-3"
          >
            <span className="block w-full bg-current" style={{ height: width }} />
          </button>
        ))}
      </div>
      {line.onStyle && (
        <>
          <div className="tv-color-title mt-3" id={`${id}-line-style`}>
            Line style
          </div>
          <div className="tv-segments" role="radiogroup" aria-labelledby={`${id}-line-style`}>
            {LINE_STYLE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-label={option.label}
                aria-checked={(line.style ?? "solid") === option.value}
                onClick={() => line.onStyle?.(option.value)}
                className="tv-segment"
              >
                <LinePreview color="currentColor" width={1} style={option.value} />
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/**
 * 30px line sample as TradingView draws it: solid bar, 5px dashes with 3px
 * gaps, or square dots (at least 2px) with 3px gaps.
 */
export function LinePreview({
  color,
  width,
  style = "solid",
  length = 30,
}: {
  color: string;
  width: number;
  style?: LineStyle;
  length?: number;
}) {
  const height = Math.max(1, Math.round(width));
  if (style === "solid") {
    return <span className="block" style={{ width: length, height, background: color }} />;
  }
  const segment = style === "dashed" ? 5 : Math.max(2, height);
  const count = Math.floor((length + 3) / (segment + 3));
  return (
    <span className="flex items-center" style={{ width: length }}>
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          className="block shrink-0"
          style={{
            width: segment,
            height: style === "dashed" ? height : segment,
            marginLeft: index === 0 ? 0 : 3,
            background: color,
          }}
        />
      ))}
    </span>
  );
}

function CustomColorView({
  hex,
  hsv,
  onHexChange,
  onHsvChange,
  onAdd,
}: {
  hex: string;
  hsv: HsvColor;
  onHexChange: (hex: string) => void;
  onHsvChange: (hsv: HsvColor) => void;
  onAdd: () => void;
}) {
  const validHex = /^#[0-9a-f]{6}$/i.test(hex);
  const hueColor = hsvToHex({
    hue: hsv.hue,
    saturation: 1,
    value: 1,
  });

  return (
    <>
      {/* TradingView: 26px r4 swatch, "#" + 68px hex field, Add at the right. */}
      <div className="mb-3 flex h-[26px] items-center">
        <span
          aria-hidden="true"
          className="h-[26px] w-[26px] shrink-0 rounded-[4px]"
          style={{ backgroundColor: validHex ? hex : hueColor }}
        />
        <div className="relative ml-2 flex items-center">
          <span className="pointer-events-none absolute left-[5px] text-[14px] text-ink">#</span>
          <input
            aria-label="Custom color hex"
            value={hex.replace(/^#/, "")}
            maxLength={7}
            spellCheck={false}
            autoFocus
            onChange={(event) => {
              const raw = event.target.value.trim();
              onHexChange(raw.startsWith("#") ? raw : `#${raw}`);
            }}
            className="h-[26px] w-[68px] rounded-[4px] border border-(--color-picker-input-border) bg-transparent pl-3 pr-[5px] text-[14px] leading-6 text-ink outline-hidden focus:border-brand"
          />
        </div>
        <button
          type="button"
          onClick={onAdd}
          className="tv-button-primary ml-auto h-7 self-start rounded-[8px] border px-[7px] text-[14px] leading-[18px] focus-ring"
        >
          Add
        </button>
      </div>
      <div className="flex h-[184px]">
        <SaturationValueArea
          hsv={hsv}
          hueColor={hueColor}
          onChange={onHsvChange}
        />
        <HueRail hsv={hsv} onChange={onHsvChange} />
      </div>
    </>
  );
}

function SaturationValueArea({
  hsv,
  hueColor,
  onChange,
}: {
  hsv: HsvColor;
  hueColor: string;
  onChange: (hsv: HsvColor) => void;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = areaRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const saturation = Math.max(
      0,
      Math.min(1, (event.clientX - bounds.left) / bounds.width),
    );
    const value = 1 - Math.max(
      0,
      Math.min(1, (event.clientY - bounds.top) / bounds.height),
    );
    onChange({ ...hsv, saturation, value });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.02;
    let next = hsv;
    if (event.key === "ArrowLeft") {
      next = { ...hsv, saturation: Math.max(0, hsv.saturation - step) };
    } else if (event.key === "ArrowRight") {
      next = { ...hsv, saturation: Math.min(1, hsv.saturation + step) };
    } else if (event.key === "ArrowUp") {
      next = { ...hsv, value: Math.min(1, hsv.value + step) };
    } else if (event.key === "ArrowDown") {
      next = { ...hsv, value: Math.max(0, hsv.value - step) };
    } else {
      return;
    }
    event.preventDefault();
    onChange(next);
  };

  return (
    <div
      ref={areaRef}
      role="slider"
      tabIndex={0}
      aria-label="Color saturation and brightness"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(hsv.saturation * 100)}
      aria-valuetext={`${Math.round(hsv.saturation * 100)}% saturation, ${Math.round(hsv.value * 100)}% brightness`}
      className="relative mr-[7px] min-w-0 flex-1 cursor-crosshair rounded-[2px] focus-ring"
      style={{
        backgroundColor: hueColor,
        backgroundImage:
          "linear-gradient(to bottom, transparent, #000), linear-gradient(to right, #fff, transparent)",
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        updateFromPointer(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          updateFromPointer(event);
        }
      }}
      onKeyDown={onKeyDown}
    >
      {/* TradingView pointer: 14px ring, 2px white border, soft shadow. */}
      <span
        className="pointer-events-none absolute h-[14px] w-[14px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_2px_rgb(0_0_0/.5)]"
        style={{
          left: `${hsv.saturation * 100}%`,
          top: `${(1 - hsv.value) * 100}%`,
        }}
      />
    </div>
  );
}

function HueRail({
  hsv,
  onChange,
}: {
  hsv: HsvColor;
  onChange: (hsv: HsvColor) => void;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = railRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const ratio = Math.max(
      0,
      Math.min(1, (event.clientY - bounds.top) / bounds.height),
    );
    onChange({ ...hsv, hue: ratio * 360 });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 2;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    onChange({
      ...hsv,
      hue:
        (hsv.hue + (event.key === "ArrowUp" ? -step : step) + 360) % 360,
    });
  };

  return (
    <div
      ref={railRef}
      role="slider"
      tabIndex={0}
      aria-label="Color hue"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(hsv.hue)}
      className="relative w-[17px] shrink-0 cursor-ns-resize rounded-[2px] focus-ring"
      style={{
        background:
          "linear-gradient(to bottom,#f00 0%,#ff0 17%,#0f0 33%,#0ff 50%,#00f 67%,#f0f 83%,#f00 100%)",
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        updateFromPointer(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          updateFromPointer(event);
        }
      }}
      onKeyDown={onKeyDown}
    >
      {/* TradingView pointer: 21x9, 2px white r2 frame, travels 3px inside. */}
      <span className="pointer-events-none absolute inset-x-0 inset-y-[3px]">
        <span
          className="absolute left-[-2px] h-[9px] w-[21px] -translate-y-1/2 rounded-[2px] border-2 border-white shadow-[0_1px_2px_rgb(0_0_0/.5)]"
          style={{ top: `${(hsv.hue / 360) * 100}%` }}
        />
      </span>
    </div>
  );
}

/**
 * TradingView colour button (dialogs): 34px r6 frame with 4px padding, a
 * 24px r3 swatch over the checkerboard, and with `line` a 30px line sample
 * (the Border / Line rows). The frame turns blue while its picker is open.
 */
export function ColorSwatchButton({
  color,
  opacity,
  onClick,
  label = "Color",
  className,
  line,
  expanded,
  disabled,
}: {
  color?: string;
  opacity?: number;
  onClick: () => void;
  label?: string;
  className?: string;
  line?: { width: number; style?: LineStyle };
  expanded?: boolean;
  disabled?: boolean;
}) {
  const visible = color && color !== "none" ? color : "transparent";
  const lineColor = visible === "transparent"
    ? visible
    : colorWithOpacity(normalizeHexColor(visible), Math.min(colorOpacity(visible), normalizeOpacity(opacity)));
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        event.currentTarget.focus();
        onClick();
      }}
      className={cn("tv-color-button", className)}
    >
      <span className="tv-color-button-frame">
        <span className="tv-color-button-swatch tv-opacity-checker">
          <span
            className="absolute inset-0"
            style={{ background: visible, opacity: normalizeOpacity(opacity) }}
          />
        </span>
        {line && (
          <span className="tv-color-button-line">
            <LinePreview color={lineColor} width={line.width} style={line.style} />
          </span>
        )}
      </span>
    </button>
  );
}

export function ColorPickerControl({
  value,
  opacity,
  onChange,
  onOpacityChange,
  label,
  side,
  triggerClassName,
  line,
}: Omit<ColorPickerPopoverProps, "onClose"> & {
  label?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Fragment>
      <ColorSwatchButton
        color={value}
        opacity={opacity}
        label={label}
        className={triggerClassName}
        line={line}
        expanded={open}
        onClick={() => setOpen((current) => !current)}
      />
      {open && (
        <ColorPickerPopover
          value={value}
          opacity={opacity}
          onChange={onChange}
          onOpacityChange={onOpacityChange}
          side={side}
          line={line}
          onClose={() => setOpen(false)}
        />
      )}
    </Fragment>
  );
}
