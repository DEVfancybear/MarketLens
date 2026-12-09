"use client";
import { useState, useRef, useEffect, useCallback, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/utils/cn";
import {
  Trash2,
  Star,
  GripVertical,
  Repeat2,
  Magnet,
  ChevronRight,
  Lock,
  LockOpen,
  Eye,
  EyeOff,
  MagnetStrong,
} from "@/components/ui/icons";
import { IconButton } from "@/components/ui/IconButton";

/** 52x38 slot; hover/active paint a 34x34 rounded box inside it (TradingView, measured 2026-12-09). */
const TOOL_BUTTON_CLASS = "tv-inset-tool h-[38px] w-[52px] rounded-none";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { useAtomValue, useSetAtom } from "jotai";
import {
  activeToolAtom,
  setActiveToolAtom,
  keepDrawingModeAtom,
  setKeepDrawingModeAtom,
  drawingToolPreferencesAtom,
  selectEmojiPickerItemAtom,
  setDrawingMagnetEnabledAtom,
  setDrawingMagnetModeAtom,
  setDrawingSnapToIndicatorsAtom,
  setLockDrawingsAtom,
  setChartHideAtom,
} from "@/store/chartStore";
import type { DrawingTool } from "@/types";
import { DRAWING_HIDE_SCOPES } from "@/components/chart/drawing/settings/drawingToolPreferences";
import { useDrawingBulkActions } from "@/components/chart/drawing/bulk/useDrawingBulkActions";
import { DrawingToolIcon } from "@/components/chart/drawing/DrawingToolIcon";
import { useChartCtx } from "@/components/chart/ChartContext";
import { useDrawingToolFavorites } from "@/hooks/useDrawingToolFavorites";
import {
  DRAWING_TOOL_GROUPS,
  DRAWING_TOOL_MANIFEST,
  formatDrawingToolShortcut,
  isDrawingToolListedInPalette,
} from "@/types/drawingToolManifest";
import { useI18n } from "@/hooks/useI18n";
import { EmojiPickerPopover } from "@/components/toolbar/EmojiPickerPopover";

// ---- Tool groups (TradingView pattern) ----

interface ToolItem {
  tool: DrawingTool;
  icon: React.ReactNode;
  label: string;
  hotkey?: string;
  /** Optional section header shown above this item in the flyout. */
  section?: string;
}

interface ToolGroup {
  id: string;
  icon: React.ReactNode;
  label: string;
  defaultTool: DrawingTool;
  tools: ToolItem[];
}

/** TradingView left toolbar order (measure tools get their own section). */
const PRIMARY_GROUP_ORDER = [
  "cursor",
  "lines",
  "fibonacci",
  "patterns",
  "positions",
  "shapes",
  "annotations",
  "icons",
] as const;

const GROUPS: ToolGroup[] = DRAWING_TOOL_GROUPS.map((group) => ({
  ...group,
  icon: <DrawingToolIcon iconKey={group.iconKey} size={28} />,
  tools: DRAWING_TOOL_MANIFEST.filter(
    (entry) => entry.group === group.id && isDrawingToolListedInPalette(entry),
  ).map(
    (entry) => ({
      tool: entry.id,
      icon: <DrawingToolIcon iconKey={entry.iconKey} size={28} />,
      label: entry.displayName,
      hotkey: entry.shortcuts.length > 0
        ? formatDrawingToolShortcut(
            entry.shortcuts.find((shortcut) => shortcut.altKey) ?? entry.shortcuts[0],
          )
        : undefined,
      section: entry.section,
    }),
  ),
})).filter((group) => group.tools.length > 0);

/** Flat tool lookup (first occurrence wins) for the floating favorites toolbar. */
const TOOL_BY_ID = new Map<DrawingTool, ToolItem>();
for (const g of GROUPS)
  for (const t of g.tools) if (!TOOL_BY_ID.has(t.tool)) TOOL_BY_ID.set(t.tool, t);

/** Track which tool is "last used" per group for the visible icon. */
function useLastUsed(): Record<string, DrawingTool> {
  const activeTool = useAtomValue(activeToolAtom);
  const [lastUsed, setLastUsed] = useState<Record<string, DrawingTool>>({});

  // When activeTool changes, update the last-used record for its group.
  // useEffect runs after render, avoiding render-loop or cross-component warnings.
  useEffect(() => {
    for (const g of GROUPS) {
      const inGroup =
        g.tools.some((t) => t.tool === activeTool) ||
        g.defaultTool === activeTool;
      if (inGroup && lastUsed[g.id] !== activeTool) {
        setLastUsed((prev) => ({ ...prev, [g.id]: activeTool }));
        break;
      }
    }
    // We intentionally only depend on activeTool. The group lookup is
    // stable and lastUsed is a stale-closure-safe functional updater.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool]);

  return lastUsed;
}

export function DrawingToolbar() {
  const {
    language,
    t: tr,
    drawingToolName,
    drawingGroupName,
    drawingSectionName,
  } = useI18n();
  const chartCtx = useChartCtx({ viewport: false });
  const activeTool = useAtomValue(activeToolAtom);
  const setActiveTool = useSetAtom(setActiveToolAtom);
  const bulk = useDrawingBulkActions();
  const keepDrawing = useAtomValue(keepDrawingModeAtom);
  const setKeepDrawing = useSetAtom(setKeepDrawingModeAtom);
  const drawingPreferences = useAtomValue(drawingToolPreferencesAtom);
  const selectEmojiItem = useSetAtom(selectEmojiPickerItemAtom);
  const setMagnetEnabled = useSetAtom(setDrawingMagnetEnabledAtom);
  const setMagnetMode = useSetAtom(setDrawingMagnetModeAtom);
  const setSnapToIndicators = useSetAtom(setDrawingSnapToIndicatorsAtom);
  const setLockDrawings = useSetAtom(setLockDrawingsAtom);
  const setChartHide = useSetAtom(setChartHideAtom);
  const hasIndicatorMagnets = (chartCtx?.indicatorPoints?.length ?? 0) > 0;
  const lastUsed = useLastUsed();
  const [favorites, toggleFavorite] = useDrawingToolFavorites();

  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [magnetMenuOpen, setMagnetMenuOpen] = useState(false);
  const [hideMenuOpen, setHideMenuOpen] = useState(false);
  // Flyouts close on any press outside their button group, like TradingView menus.
  useEffect(() => {
    if (!magnetMenuOpen && !hideMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest?.("[data-toolbar-flyout]")) return;
      setMagnetMenuOpen(false);
      setHideMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [hideMenuOpen, magnetMenuOpen]);
  const btnRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const magnetAnchorRef = useRef<HTMLDivElement>(null);
  const hideAnchorRef = useRef<HTMLDivElement>(null);
  const localizedGroups = GROUPS.map((group) => ({
    ...group,
    label: drawingGroupName(group.id as Parameters<typeof drawingGroupName>[0], group.label),
    tools: group.tools.map((item) => ({
      ...item,
      label: drawingToolName(item.tool, item.label),
      section: drawingSectionName(item.section),
    })),
  }));
  const localizedToolById = new Map<DrawingTool, ToolItem>();
  for (const group of localizedGroups) {
    for (const tool of group.tools) localizedToolById.set(tool.tool, tool);
  }

  // Favorited tools (in the order they were starred) for the floating chart
  // toolbar. TradingView does not insert favorited tools into the left rail.
  const favList = [...favorites].filter((t) =>
    TOOL_BY_ID.has(t as DrawingTool),
  ) as DrawingTool[];

  const isActive = (group: ToolGroup) => {
    if (group.tools.length === 0) return activeTool === group.defaultTool;
    return (
      group.tools.some((t) => t.tool === activeTool) ||
      activeTool === group.defaultTool
    );
  };

  const groupById = new Map(localizedGroups.map((group) => [group.id, group]));
  const renderGroup = (group: (typeof localizedGroups)[number]) => {
        const visibleTool = lastUsed[group.id] ?? group.defaultTool;
        const visibleIcon =
          group.tools.find((t) => t.tool === visibleTool)?.icon ?? group.icon;
        const isGroupActive = isActive(group);
        const hasFlyout = group.tools.length > 0;
        const isOpen = openGroup === group.id;

        return (
          <div key={group.id} className="relative">
            {/* Separator between groups */}

            {/* Group button */}
            {/* TradingView pattern: the button activates the group's last-used
                tool; the slim arrow on its right edge opens the flyout. */}
            <div
              className="group/tool relative"
              ref={(el) => {
                btnRefs.current[group.id] = el;
              }}
            >
              <IconButton variant="inset" className={TOOL_BUTTON_CLASS}
                label={group.label}
                title={localizedToolById.get(visibleTool)?.label ?? group.label}
                active={isGroupActive}
                onClick={() => {
                  setActiveTool(hasFlyout ? visibleTool : group.defaultTool);
                  setOpenGroup(null);
                }}
              >
                {visibleIcon}
              </IconButton>
              {hasFlyout && (
                <button
                  type="button"
                  aria-label={`${tr("drawing.moreTools")}: ${group.label}`}
                  aria-haspopup="menu"
                  aria-expanded={isOpen}
                  title={`${tr("drawing.moreTools")}: ${group.label}`}
                  onClick={() => setOpenGroup(isOpen ? null : group.id)}
                  className={cn(
                    "absolute right-0 top-0 flex h-[38px] w-[11px] items-center justify-center text-ink-muted transition-opacity hover:bg-terminal-hover hover:text-ink",
                    isOpen ? "opacity-100" : "opacity-0 group-hover/tool:opacity-100 focus-visible:opacity-100",
                  )}
                >
                  <ChevronRight size={10} strokeWidth={2} />
                </button>
              )}
            </div>

            {/* Flyout menu: portal to body to escape overflow:hidden */}
            {hasFlyout &&
              isOpen &&
              typeof document !== "undefined" &&
              (() => {
                const btn = btnRefs.current[group.id];
                if (!btn) return null;
                const rect = btn.getBoundingClientRect();
                const top = Math.max(
                  8,
                  Math.min(rect.top, window.innerHeight - 248),
                );
                const maxHeight = Math.max(240, window.innerHeight - top - 8);
                const isIconPicker = group.id === "icons";
                const pickerWidth = Math.max(
                  300,
                  Math.min(360, window.innerWidth - rect.right - 12),
                );
                return createPortal(
                  <>
                    <div
                      data-chart-ui
                      className="fixed inset-0 z-40"
                      onClick={() => setOpenGroup(null)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setOpenGroup(null);
                      }}
                    />
                    <div
                      data-chart-ui
                      className={cn(
                        "tv-menu fixed z-50",
                        isIconPicker
                          ? "overflow-hidden p-0"
                          : "min-w-[240px] overflow-y-auto",
                      )}
                      style={{
                        left: rect.right + 4,
                        top,
                        maxHeight,
                        ...(isIconPicker
                          ? {
                              width: pickerWidth,
                              height: Math.min(680, maxHeight),
                            }
                          : {}),
                      }}
                    >
                      {isIconPicker ? (
                        <EmojiPickerPopover
                          language={language}
                          selection={drawingPreferences.emojiSelection}
                          recents={drawingPreferences.emojiRecents}
                          onSelect={(selection) => {
                            selectEmojiItem(selection);
                            setActiveTool("emoji");
                            setOpenGroup(null);
                          }}
                        />
                      ) : group.tools.map((t, ti) => {
                        const showHeader =
                          t.section &&
                          t.section !== group.tools[ti - 1]?.section;
                        const fav = favorites.has(t.tool);
                        return (
                          <div key={t.tool}>
                            {showHeader && (
                              <div className="tv-menu-section uppercase tracking-wide">
                                {t.section}
                              </div>
                            )}
                            <button
                              data-drawing-tool-id={t.tool}
                              onClick={() => {
                                setActiveTool(t.tool);
                                setOpenGroup(null);
                              }}
                              className={cn(
                                 "tv-menu-item group/item pr-3",
                                 activeTool === t.tool && "bg-terminal-hover text-ink",
                              )}
                            >
                              <span className="tv-menu-icon">
                                {t.icon}
                              </span>
                              <span className="flex-1">{t.label}</span>
                              {t.hotkey && (
                                <span className="tv-menu-shortcut pl-4">
                                  {t.hotkey}
                                </span>
                              )}
                              <span
                                role="button"
                                aria-label={
                                  fav
                                    ? tr("drawing.removeFavorite", { tool: t.label })
                                    : tr("drawing.addFavorite", { tool: t.label })
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFavorite(t.tool);
                                }}
                                className={cn(
                                  "ml-2 flex h-6 w-6 shrink-0 items-center justify-center transition-opacity",
                                  fav
                                    ? "text-[#f7c843]"
                                    : "text-ink-faint opacity-0 hover:text-ink group-hover/item:opacity-100",
                                )}
                              >
                                <Star
                                  size={18}
                                  fill={fav ? "currentColor" : "none"}
                                />
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>,
                  document.body,
                );
              })()}
          </div>
        );
  };

  return (
    <div data-drawing-toolbar className="scrollbar-none flex h-full flex-col items-center overflow-y-auto bg-terminal-panel pt-1.5 pb-1">
      <FavoriteToolsPopup
        tools={favList.map((tool) => localizedToolById.get(tool)!)}
        activeTool={activeTool}
        onSelect={(tool) => {
          setActiveTool(tool);
          setOpenGroup(null);
        }}
        onRemove={toggleFavorite}
      />
      {/* TradingView order: drawing groups │ measure │ magnet, keep drawing, lock, hide │ remove. */}
      {PRIMARY_GROUP_ORDER.map((id) => groupById.get(id)).map((group) => group && renderGroup(group))}
      <div className="mx-auto my-1.5 h-px w-[22px] shrink-0 bg-(--menu-separator)" role="separator" />
      {groupById.get("measurements") && renderGroup(groupById.get("measurements")!)}
      <div className="mx-auto my-1.5 h-px w-[22px] shrink-0 bg-(--menu-separator)" role="separator" />
      <div ref={magnetAnchorRef} data-toolbar-flyout className="group/tool relative">
        <IconButton variant="inset" className={TOOL_BUTTON_CLASS}
          label={`${tr("drawing.magnet")}: ${drawingPreferences.magnetEnabled ? `${tr(`drawing.magnet.${drawingPreferences.magnetMode}`)}${drawingPreferences.snapToIndicators ? ` + ${tr("drawing.indicators").toLowerCase()}` : ""}` : tr("drawing.magnet.off")}`}
          // TradingView tooltip: "Magnets" when off, the snapping hint when on.
          title={drawingPreferences.magnetEnabled ? tr("drawing.magnetOnHint") : tr("drawing.magnets")}
          active={drawingPreferences.magnetEnabled}
          onClick={() => setMagnetEnabled(!drawingPreferences.magnetEnabled)}
        >
          {drawingPreferences.magnetMode === "strong"
            ? <MagnetStrong size={28} strokeWidth={1} absoluteStrokeWidth />
            : <Magnet size={28} strokeWidth={1} absoluteStrokeWidth />}
        </IconButton>
        <ToolbarFlyoutArrow
          label={tr("drawing.magnetMode")}
          open={magnetMenuOpen}
          onToggle={() => setMagnetMenuOpen((open) => !open)}
        />
        {magnetMenuOpen && (
          <ToolbarFlyoutMenu anchorRef={magnetAnchorRef}>
            {(["weak", "strong"] as const).map((mode) => {
              const selected = drawingPreferences.magnetEnabled && drawingPreferences.magnetMode === mode;
              const ModeIcon = mode === "strong" ? MagnetStrong : Magnet;
              return (
                <button
                  key={mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setMagnetMode(mode);
                    setMagnetMenuOpen(false);
                  }}
                  className={cn("tv-menu-item", selected && "text-brand")}
                >
                  <ModeIcon size={28} strokeWidth={1} absoluteStrokeWidth />
                  <span>{tr(`drawing.magnet.${mode}`)} {tr("drawing.magnet").toLowerCase()}</span>
                </button>
              );
            })}
            <div className="tv-menu-separator" role="separator" />
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={drawingPreferences.snapToIndicators}
              disabled={!hasIndicatorMagnets}
              onClick={() => setSnapToIndicators(!drawingPreferences.snapToIndicators)}
              className={cn(
                "tv-menu-item justify-between",
                !hasIndicatorMagnets && "cursor-not-allowed opacity-40",
              )}
            >
              <span>{tr("drawing.snapIndicators")}</span>
              <MenuSwitch checked={drawingPreferences.snapToIndicators} />
            </button>
          </ToolbarFlyoutMenu>
        )}
      </div>

      <IconButton variant="inset" className={TOOL_BUTTON_CLASS}
        label={tr("drawing.keepDrawing")}
        active={keepDrawing}
        onClick={() => setKeepDrawing(!keepDrawing)}
      >
        <Repeat2 size={28} strokeWidth={1} absoluteStrokeWidth />
      </IconButton>
      {/* TradingView: a lock mode that is always available, even with no drawings. */}
      <IconButton variant="inset" className={TOOL_BUTTON_CLASS}
        label={tr("drawing.lockAllFull")}
        title={drawingPreferences.lockDrawings ? tr("drawing.unlockAllFull") : tr("drawing.lockAllFull")}
        active={drawingPreferences.lockDrawings}
        onClick={() => setLockDrawings(!drawingPreferences.lockDrawings)}
      >
        {drawingPreferences.lockDrawings
          ? <Lock size={28} strokeWidth={1} absoluteStrokeWidth />
          : <LockOpen size={28} strokeWidth={1} absoluteStrokeWidth />}
      </IconButton>

      <div ref={hideAnchorRef} data-toolbar-flyout className="group/tool relative">
        <IconButton variant="inset" className={TOOL_BUTTON_CLASS}
          label={tr("drawing.hideAllFull")}
          title={tr(`drawing.${drawingPreferences.hideActive ? "showTip" : "hideTip"}.${drawingPreferences.hideScope}`)}
          active={drawingPreferences.hideActive}
          onClick={() => setChartHide({ active: !drawingPreferences.hideActive })}
        >
          {drawingPreferences.hideActive
            ? <EyeOff size={28} strokeWidth={1} absoluteStrokeWidth />
            : <Eye size={28} strokeWidth={1} absoluteStrokeWidth />}
        </IconButton>
        <ToolbarFlyoutArrow
          label={tr("drawing.hideOptions")}
          open={hideMenuOpen}
          onToggle={() => setHideMenuOpen((open) => !open)}
        />
        {hideMenuOpen && (
          <ToolbarFlyoutMenu anchorRef={hideAnchorRef}>
            {DRAWING_HIDE_SCOPES.map((scope) => {
              const selected = drawingPreferences.hideActive && drawingPreferences.hideScope === scope;
              return (
                <button
                  key={scope}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setChartHide({ scope, active: !selected });
                    setHideMenuOpen(false);
                  }}
                  className={cn("tv-menu-item", selected && "text-brand")}
                >
                  <span>{tr(`drawing.hide.${scope}`)}</span>
                </button>
              );
            })}
          </ToolbarFlyoutMenu>
        )}
      </div>

      <div className="mx-auto my-1.5 h-px w-[22px] shrink-0 bg-(--menu-separator)" role="separator" />
      <IconButton variant="inset" className={TOOL_BUTTON_CLASS} label={tr("drawing.removeAllFull")} disabled={bulk.drawings.length === 0} onClick={() => bulk.remove({ kind: "all" })}>
        <Trash2 size={28} strokeWidth={1} absoluteStrokeWidth />
      </IconButton>
    </div>
  );
}

/**
 * A left-toolbar flyout menu. The rail scrolls (overflow-y: auto clips both
 * axes), so the menu is portalled to the body and placed beside its button.
 * It carries `data-toolbar-flyout` so presses inside it do not close it.
 */
function ToolbarFlyoutMenu({
  anchorRef,
  children,
}: {
  anchorRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const anchor = anchorRef.current;
  if (!anchor || typeof document === "undefined") return null;
  const rect = anchor.getBoundingClientRect();
  return createPortal(
    <div
      data-chart-ui
      data-toolbar-flyout
      role="menu"
      className="tv-menu fixed z-50 w-[203px]"
      style={{ left: rect.right + 4, top: Math.max(8, Math.min(rect.top, window.innerHeight - 200)) }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** The small arrow that opens a left-toolbar button's flyout (shown on hover). */
function ToolbarFlyoutArrow({
  label,
  open,
  onToggle,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={onToggle}
      className={cn(
        "absolute right-0 top-0 flex h-[38px] w-[11px] items-center justify-center text-ink-muted transition-opacity hover:bg-terminal-hover hover:text-ink",
        open ? "opacity-100" : "opacity-0 group-hover/tool:opacity-100 focus-visible:opacity-100",
      )}
    >
      <ChevronRight size={10} strokeWidth={2} />
    </button>
  );
}

/** TradingView's menu switch ("Snap to indicators"). */
function MenuSwitch({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative h-[18px] w-[34px] shrink-0 rounded-full border transition-colors",
        checked ? "border-brand bg-brand" : "border-terminal-border-strong bg-terminal-bg",
      )}
    >
      <span
        className={cn(
          "absolute top-px h-[14px] w-[14px] rounded-full bg-(--accent-contrast) shadow-xs transition-transform",
          checked ? "translate-x-[17px]" : "translate-x-px",
        )}
      />
    </span>
  );
}

function FavoriteToolsPopup({
  tools,
  activeTool,
  onSelect,
  onRemove,
}: {
  tools: ToolItem[];
  activeTool: DrawingTool;
  onSelect: (tool: DrawingTool) => void;
  onRemove: (tool: DrawingTool) => void;
}) {
  const { t } = useI18n();
  // Keep this callback stable. `useDraggableDialog` remeasures when
  // `initialPosition` changes; an inline function here causes a render/effect
  // loop as soon as the first favorite makes the portal mount.
  const initialPosition = useCallback(() => ({ left: 64, top: 76 }), []);
  const { dialogRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog({
      initialPosition,
      boundsMargin: 8,
    });

  if (tools.length === 0 || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={dialogRef}
      data-chart-ui
      data-drawing-toolbar
      style={{ left: 64, top: 76, ...dialogStyle }}
      className="tv-floating-toolbar fixed z-45 flex h-[38px] max-w-[calc(100vw-80px)] items-center"
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        {...dragHandleProps}
        className={cn(
          "flex h-[38px] w-6 shrink-0 cursor-grab items-center justify-center text-ink-faint hover:text-ink",
          dragHandleClassName,
        )}
        title={t("drawing.moveFavorites")}
        aria-label={t("drawing.moveFavorites")}
      >
        <GripVertical size={14} />
      </div>
      <div className="scrollbar-none flex min-w-0 items-center overflow-x-auto">
        {tools.map((tool) => (
          <button
            key={`floating-fav-${tool.tool}`}
            type="button"
            title={`${tool.label} (${t("drawing.rightClickRemove")})`}
            aria-label={tool.label}
            onClick={() => onSelect(tool.tool)}
            onContextMenu={(event) => {
              event.preventDefault();
              onRemove(tool.tool);
            }}
            className={cn(
              "flex h-[38px] w-[38px] shrink-0 items-center justify-center text-ink-muted transition-colors hover:bg-(--menu-hover) hover:text-ink",
              activeTool === tool.tool && "text-brand",
            )}
          >
            <span className="[&_svg]:h-[22px] [&_svg]:w-[22px]">
              {tool.icon}
            </span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
