"use client";
import { Fragment, memo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  Lock,
  Unlock,
  Anchor,
  Trash2,
  Pencil,
  PaintBucket,
  Type,
  Settings,
  LayoutTemplate,
  MoreHorizontal,
  AlarmClockPlus,
  LimitOrderPlus,
  Plus,
  X,
} from "@/components/ui/icons";
import { useAtomValue, useSetAtom } from "jotai";
import {
  drawingsAtom,
  selectedDrawingIdAtom,
  updateDrawingAtom,
  setEditingDrawingAtom,
  drawingTemplatesAtom,
  saveTemplateAtom,
  applyDrawingDefaultsAtom,
  applyTemplateAtom,
  deleteTemplateAtom,
  prefillOrderFromPositionAtom,
  saveDrawingToolDefaultsAtom,
} from "@/store/chartStore";
import { setDesktopWorkspaceAtom } from "@/store/uiStore";
import { useDrawingActions, useDrawingAlertAvailable } from "./drawing/useDrawingActions";
import { DrawingActionList } from "./drawing/DrawingActionList";
import { setDrawingAlertDrawingIdAtom } from "./drawing/alerts/drawingAlertUiState";
import { SaveDrawingTemplateDialog } from "./SaveDrawingTemplateDialog";
import {
  toolbarStrokeColor,
  toolbarStrokeColorPatch,
  toolbarStrokeStyle,
  toolbarStrokeStylePatch,
  toolbarStrokeWidth,
  toolbarStrokeWidthPatch,
} from "./drawing/settings/toolbarStroke";
import { type Drawing, type LineStyle } from "@/types";
import { DRAWING_FONT_SIZES, getDrawingSettingsSchema } from "./drawing/settings/drawingSettingsSchema";
import { getDrawingToolManifestEntry, resolveDrawingProperty } from "@/types/drawingToolManifest";
import { cn } from "@/utils/cn";
import { useDrawingBulkActions } from "./drawing/bulk/useDrawingBulkActions";
import {
  buildDrawingBulkPatchChanges,
  type DrawingBulkPatch,
} from "./drawing/bulk/drawingBulkOperations";
import { ChartPopupSurface } from "./ChartPopupSurface";
import { useTerminalPlatform } from "@/hooks/useTerminalPlatform";
import { ColorPickerPopover } from "@/components/ui/ColorPicker";
import { shapeBackground } from "./drawing/tools/plugins/shared";

/** tradingview.com style menu: labels and 28px icons copied from the toolbar. */
const STYLES: {
  value: LineStyle;
  label: string;
  dash: string;
  icon: React.SVGProps<SVGPathElement>;
}[] = [
  { value: "solid", label: "Line", dash: "", icon: { stroke: "currentColor", d: "M4 13.5h20" } },
  { value: "dashed", label: "Dashed line", dash: "6 4", icon: { fill: "currentColor", d: "M4 13h5v1H4v-1zM12 13h5v1h-5v-1zM20 13h5v1h-5v-1z" } },
  { value: "dotted", label: "Dotted line", dash: "2 4", icon: { fill: "currentColor", d: "M3 13h2v2H3v-2Zm5 0h2v2H8v-2Zm7 0h-2v2h2v-2Zm3 0h2v2h-2v-2Zm7 0h-2v2h2v-2Z" } },
];

type Menu =
  | `toolbar-color:${string}`
  | "text-color"
  | "color"
  | "fill"
  | "width"
  | "style"
  | "fontSize"
  | "templates"
  | "more"
  | null;

/**
 * TradingView-style floating toolbar that appears above the selected drawing,
 * letting the user change its colour, line width, line style, fill, and run
 * clone / lock / delete — without opening a separate dialog.
 */
function DrawingSettingsToolbarView({
  onToggleScreenAnchor,
}: {
  /** "Anchor drawing" toggle; DrawingLayer owns the chart projection it needs. */
  onToggleScreenAnchor?: (drawing: Drawing) => void;
} = {}) {
  const drawings = useAtomValue(drawingsAtom);
  const selectedId = useAtomValue(selectedDrawingIdAtom);
  const updateDrawing = useSetAtom(updateDrawingAtom);
  const bulk = useDrawingBulkActions();
  const setEditingDrawing = useSetAtom(setEditingDrawingAtom);
  const prefillOrderFromPosition = useSetAtom(prefillOrderFromPositionAtom);
  const setDesktopWorkspace = useSetAtom(setDesktopWorkspaceAtom);
  const mobileToolbar = useTerminalPlatform() === "mobile";
  const templates = useAtomValue(drawingTemplatesAtom);
  const saveTemplate = useSetAtom(saveTemplateAtom);
  const applyTemplate = useSetAtom(applyTemplateAtom);
  const applyDefaults = useSetAtom(applyDrawingDefaultsAtom);
  const deleteTemplate = useSetAtom(deleteTemplateAtom);
  const saveToolDefaults = useSetAtom(saveDrawingToolDefaultsAtom);

  const [menu, setMenu] = useState<Menu>(null);
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);

  const selectedDrawings = drawings.filter((item) => bulk.selectedIds.has(item.id));
  const drawing = drawings.find((item) => item.id === selectedId)
    ?? selectedDrawings[0]
    ?? null;
  const multipleSelected = selectedDrawings.length > 1;
  const selectionKey = [...bulk.selectedIds].sort().join("|");

  // Close any open popover when the selection changes / clears.
  useEffect(() => {
    setMenu(null);
    setTemplateDialogOpen(false);
  }, [selectedId, selectionKey]);

  // TradingView closes an open toolbar menu on any press outside it, including
  // another toolbar button (Add alert, Lock...). The press on the open menu's own
  // button is left to its click, which closes it: React re-renders on pointerdown,
  // so closing here too would let that click open the menu again.
  useEffect(() => {
    if (menu === null) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.("[data-drawing-toolbar-popover]")) return;
      if (target?.closest?.("[data-drawing-toolbar] button[aria-expanded='true']")) return;
      setMenu(null);
    };
    // tradingview.com: Escape closes only the open menu; the drawing stays
    // selected (the window-level hotkeys would otherwise deselect it).
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setMenu(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const moreItems = useDrawingActions(drawing, () => setMenu(null), "toolbar");
  const setDrawingAlert = useSetAtom(setDrawingAlertDrawingIdAtom);
  const alertAvailable = useDrawingAlertAvailable(drawing);

  if (!drawing) return null;

  // TradingView: a style picked on this toolbar becomes the tool's style for the
  // next drawing (measured 2026-12-11: line colour and a 75% fill carried over).
  const rememberStyle = (items: readonly Drawing[], change: DrawingBulkPatch) => {
    for (const { id, newProps } of buildDrawingBulkPatchChanges(items, change)) {
      const item = items.find((candidate) => candidate.id === id);
      if (item) saveToolDefaults({ ...item, ...newProps });
    }
  };
  const patch = (p: Partial<Drawing>) => {
    rememberStyle([drawing], p);
    updateDrawing({ id: drawing.id, patch: p });
  };

  const settings = getDrawingSettingsSchema(drawing.tool);
  const actionScope = multipleSelected
    ? { kind: "selected" } as const
    : { kind: "object", drawingId: drawing.id } as const;
  const actionTargets = multipleSelected ? selectedDrawings : [drawing];
  const targetSettings = actionTargets.map((item) =>
    getDrawingSettingsSchema(item.tool));
  // Manifest toolbarColors (Long/Short, Sector) replace the stroke, fill and text buttons;
  // `toolbarLineWidth` keeps the width button beside them (Sector).
  // A pattern without "Background" has no background button (TradingView).
  const toolbarColors = multipleSelected ? undefined : settings.toolbarColors?.filter((item) =>
    item.field !== "fillColor" || !settings.hasField("channelBackground") || hasDrawingBackground(drawing));
  const showLine = !multipleSelected && settings.toolbarWidth &&
    (!toolbarColors || settings.toolbarLineWidth);
  // TradingView's "T" button: colour of text attached to a line or shape.
  const showTextColor = !multipleSelected && !toolbarColors &&
    settings.hasFeature("text") && settings.profile !== "text";
  // TradingView hides the fill button while "Background" is off (fillBackground).
  const fillTargets = actionTargets.filter((item) =>
    getDrawingSettingsSchema(item.tool).hasField("fillColor") &&
    hasDrawingBackground(item));
  // TradingView's brushes keep Background in the dialog only (manifest toolbarFill).
  const showFill = !toolbarColors && fillTargets.length > 0 &&
    targetSettings.some((item) => item.toolbarFill);
  // Highlighter: the stroke colour carries its opacity, like TradingView's picker.
  const strokeOpacity = !multipleSelected && settings.strokeOpacity;
  const isTextTool = targetSettings.every((item) => item.profile === "text");
  const sharedColor = commonValue(actionTargets.map(toolbarStrokeColor));
  const lineWidth = toolbarStrokeWidth(drawing);
  const lineStyle = toolbarStrokeStyle(drawing);
  const fillColors = fillTargets.map((item) => item.fillColor);
  const sharedFillColor = commonValue(fillColors);
  const mixedFillColors = fillColors.some((value) =>
    !Object.is(value, fillColors[0]));
  const fillOpacities = fillTargets.map((item) => item.opacity ?? 0.3);
  const sharedFillOpacity = commonValue(fillOpacities);
  const allLocked = actionTargets.every((item) => item.locked === true);
  const applyStyle = (change: DrawingBulkPatch, label: string) => {
    rememberStyle(actionTargets, change);
    bulk.applyPatch(actionScope, change, label);
  };
  const applyPrimaryColor = (color: string) => applyStyle(
    (item) => toolbarStrokeColorPatch(item, color),
    actionTargets.length > 1 ? "Change Drawing Colors" : "Change Drawing Color",
  );
  const fillTargetIds = new Set(fillTargets.map((item) => item.id));
  const applyFillColor = (color: string) => applyStyle(
    (item) => fillTargetIds.has(item.id) ? { fillColor: color } : null,
    fillTargets.length > 1 ? "Change Fill Colors" : "Change Fill Color",
  );
  const applyFillOpacity = (opacity: number) => applyStyle(
    (item) => fillTargetIds.has(item.id) ? { opacity } : null,
    fillTargets.length > 1 ? "Change Fill Opacities" : "Change Fill Opacity",
  );
  // Templates are scoped to the selected object's style family (TradingView
  // won't offer a text preset for a trendline).
  const family = settings.templateFamily;
  const familyTemplates = templates.filter((t) => t.family === family);
  const onSaveTemplate = () => {
    setMenu(null);
    setTemplateDialogOpen(true);
  };

  return (
    <>
      <ChartPopupSurface
        dragLabel="Move drawing toolbar"
        handleClassName="drawing-toolbar-drag-handle"
        data-drawing-toolbar
        data-popover-open={menu !== null || undefined}
        className="tv-floating-toolbar absolute z-20 flex h-[38px] items-center shadow-none outline-1 -outline-offset-1 outline-terminal-border-strong"
        style={{
          left: "50%",
          top: 8,
          transform: "translateX(-50%)",
          pointerEvents: "auto",
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
      {!multipleSelected && (
        <>
      {/* Templates — save / apply a reusable style preset for this family. */}
      <span className="relative flex">
      <ToolbarButton
        label="Templates"
        active={menu === "templates"}
        expanded={menu === "templates"}
        onClick={() => setMenu(menu === "templates" ? null : "templates")}
      >
        <LayoutTemplate size={15} />
      </ToolbarButton>
      {menu === "templates" && (
        <Popover>
          <button
            onClick={onSaveTemplate}
            className="tv-menu-item"
          >
            <Plus size={13} className="text-ink-muted" />
            Save as template…
          </button>
          <button
            onClick={() => {
              applyDefaults(drawing.id);
              setMenu(null);
            }}
            className="tv-menu-item"
          >
            Apply Defaults
          </button>
          {familyTemplates.length > 0 && (
            <div className="tv-menu-separator" role="separator" />
          )}
          {familyTemplates.map((t) => (
            <div
              key={t.name}
              className="tv-menu-item group"
            >
              <button
                onClick={() => {
                  applyTemplate({ id: drawing.id, template: t });
                  setMenu(null);
                }}
                className="flex flex-1 items-center gap-2 text-left"
              >
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-terminal-border"
                  style={{ background: t.color }}
                />
                <span className="truncate">{t.name}</span>
              </button>
              <button
                aria-label={`Delete ${t.name}`}
                title="Delete template"
                onClick={() =>
                  deleteTemplate({ name: t.name, family: t.family })
                }
                className="rounded-sm p-0.5 text-ink-faint opacity-0 hover:text-bear group-hover:opacity-100"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {familyTemplates.length === 0 && (
            <div className="tv-menu-section">
              No saved templates
            </div>
          )}
        </Popover>
      )}
      </span>
        </>
      )}

      {/* Stroke / text colour — pencil for line & shape tools, "T" for text */}
      {multipleSelected && (
        <span
          data-drawing-selection-count
          className="mx-1 whitespace-nowrap rounded-md bg-brand/15 px-2 py-1 text-[11px] font-semibold text-brand"
        >
          {selectedDrawings.length} selected
        </span>
      )}
      {toolbarColors?.map((item) => {
        const key = `toolbar-color:${item.field}` as const;
        const value = resolveDrawingProperty(drawing, item.field);
        return (
          <Fragment key={item.field}>
            <ToolbarButton
              label={item.label}
              active={menu === key}
              expanded={menu === key}
              onClick={() => setMenu(menu === key ? null : key)}
            >
              <span className="relative flex h-4 w-4 items-center justify-center text-[14px] font-medium text-ink">
                {item.icon === "text" ? "T" : item.icon === "line" ? <Pencil size={15} /> : <PaintBucket size={15} />}
                <span
                  className="absolute -bottom-1 left-1/2 h-1 w-3.5 -translate-x-1/2 rounded-full"
                  style={{ background: value ?? "transparent" }}
                />
              </span>
            </ToolbarButton>
            {menu === key && (
              <ColorPickerPopover
                value={value}
                opacity={item.opacity ? resolveDrawingProperty(drawing, "opacity") ?? 1 : undefined}
                onChange={(color) => color && patch({ [item.field]: color })}
                onOpacityChange={item.opacity ? (opacity) => patch({ opacity }) : undefined}
                onClose={() => setMenu(null)}
                dataDrawingToolbarPopover
              />
            )}
          </Fragment>
        );
      })}
      {!toolbarColors && (
      <ToolbarButton
        label={multipleSelected ? "Selected drawing color" : isTextTool ? "Text color" : "Line tool colors"}
        active={menu === "color"}
        expanded={menu === "color"}
        onClick={() => setMenu(menu === "color" ? null : "color")}
      >
        <span className="relative flex h-4 w-4 items-center justify-center">
          {isTextTool ? <Type size={15} /> : <Pencil size={15} />}
          <span
            className="absolute -bottom-1 left-1/2 h-1 w-3.5 -translate-x-1/2 rounded-full"
            style={{
              background: sharedColor
                ?? "linear-gradient(90deg, #2962ff 0 50%, #ab47bc 50%)",
            }}
          />
        </span>
      </ToolbarButton>
      )}
      {menu === "color" && (
        <ColorPickerPopover
          value={sharedColor}
          opacity={strokeOpacity ? resolveDrawingProperty(drawing, "opacity") ?? 1 : undefined}
          onChange={applyPrimaryColor}
          onOpacityChange={strokeOpacity ? (opacity) => patch({ opacity }) : undefined}
          onClose={() => setMenu(null)}
          dataDrawingToolbarPopover
        />
      )}

      {/* Font size (text / emoji) */}
      {isTextTool && !multipleSelected && (
        <span className="relative flex">
          <ToolbarButton
            label="Font size"
            active={menu === "fontSize"}
            expanded={menu === "fontSize"}
            onClick={() => setMenu(menu === "fontSize" ? null : "fontSize")}
          >
            <span className="text-[12px] tabular-nums text-ink">
              {resolveDrawingProperty(drawing, "fontSize") ?? 14}
            </span>
          </ToolbarButton>
          {menu === "fontSize" && (
            <Popover className="tv-menu tv-menu-glass tv-line-menu tv-size-menu mobile-popover absolute left-0 top-full z-30 mt-[2px]">
              {DRAWING_FONT_SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="menuitemradio"
                  aria-checked={(resolveDrawingProperty(drawing, "fontSize") ?? 14) === s}
                  onClick={() => {
                    patch({ fontSize: s });
                    setMenu(null);
                  }}
                  className="tv-menu-item"
                >
                  {s}
                </button>
              ))}
            </Popover>
          )}
        </span>
      )}

      {/* Fill colour (shapes only) */}
      {showFill && (
        <>
          <ToolbarButton
            label="Line tool backgrounds"
            active={menu === "fill"}
            expanded={menu === "fill"}
            onClick={() => setMenu(menu === "fill" ? null : "fill")}
          >
            <span className="relative flex h-4 w-4 items-center justify-center">
              <PaintBucket size={15} />
              <span
                className="absolute -bottom-1 left-1/2 h-1 w-3.5 -translate-x-1/2 rounded-full"
                style={{
                  background: mixedFillColors
                    ? "linear-gradient(90deg, #2962ff 0 50%, #ab47bc 50%)"
                    : sharedFillColor ?? "transparent",
                }}
              />
            </span>
          </ToolbarButton>
          {menu === "fill" && (
            <ColorPickerPopover
              value={sharedFillColor}
              opacity={sharedFillOpacity}
              onChange={applyFillColor}
              onOpacityChange={applyFillOpacity}
              onClose={() => setMenu(null)}
              dataDrawingToolbarPopover
            />
          )}
        </>
      )}

      {showTextColor && (
        <>
          <ToolbarButton
            label="Line tool text colors"
            active={menu === "text-color"}
            expanded={menu === "text-color"}
            onClick={() => setMenu(menu === "text-color" ? null : "text-color")}
          >
            <span className="relative flex h-4 w-4 items-center justify-center text-[14px] font-medium text-ink">
              T
              <span
                className="absolute -bottom-1 left-1/2 h-1 w-3.5 -translate-x-1/2 rounded-full"
                style={{ background: drawing.textColor ?? drawing.color }}
              />
            </span>
          </ToolbarButton>
          {menu === "text-color" && (
            <ColorPickerPopover
              value={drawing.textColor ?? drawing.color}
              onChange={(textColor) => textColor && patch({ textColor })}
              onClose={() => setMenu(null)}
              dataDrawingToolbarPopover
            />
          )}
        </>
      )}

      {showLine && (
        <>
          {/* Line width — tradingview.com (2026-12-11): glass menu 2px under the
              button, full-width 32px rows, 18px sample of the width, the
              current row on the light "selected" background, no check mark. */}
          <span className="relative flex">
            <ToolbarButton
              label="Line tool width"
              active={menu === "width"}
              expanded={menu === "width"}
              onClick={() => setMenu(menu === "width" ? null : "width")}
            >
              <span className="flex items-center gap-1.5 text-[11px] text-ink">
                {lineWidth === undefined ? (
                  // Lines of different widths.
                  <svg width="28" height="28" fill="currentColor" aria-hidden="true">
                    {[3, 2, 1].map((height, index) => (
                      <rect key={height} x="5" y={[7, 14, 20][index]} width="18" height={height} rx={height / 2} />
                    ))}
                  </svg>
                ) : (
                  <>
                    <svg width="20" height="12" className="text-ink">
                      <line
                        x1="1"
                        y1="6"
                        x2="19"
                        y2="6"
                        stroke="currentColor"
                        strokeWidth={Math.min(lineWidth, 6)}
                        strokeLinecap="round"
                      />
                    </svg>
                    {lineWidth}px
                  </>
                )}
              </span>
            </ToolbarButton>
            {menu === "width" && (
              <Popover className="tv-menu tv-menu-glass tv-line-menu tv-width-menu mobile-popover absolute left-0 top-full z-30 mt-[2px]">
                {settings.lineWidths.map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="menuitemradio"
                    aria-checked={lineWidth === w}
                    onClick={() => {
                      patch(toolbarStrokeWidthPatch(drawing, w));
                      setMenu(null);
                    }}
                    className="tv-menu-item"
                  >
                    <span
                      aria-hidden="true"
                      className="tv-width-sample"
                      style={{ height: Math.min(w, 8), borderRadius: Math.min(w, 8) / 2 }}
                    />
                    <span>{w}px</span>
                  </button>
                ))}
              </Popover>
            )}
          </span>

          {/* Line style (not offered by TradingView's brushes): glass menu with
              TradingView's 28px icons, 6px-inset r6 rows. */}
          {settings.toolbarStyle && (
          <span className="relative flex">
            <ToolbarButton
              label="Style"
              active={menu === "style"}
              expanded={menu === "style"}
              onClick={() => setMenu(menu === "style" ? null : "style")}
            >
              <svg width="22" height="10" className="text-ink">
                <line
                  x1="1"
                  y1="5"
                  x2="21"
                  y2="5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray={
                    STYLES.find((s) => s.value === lineStyle)
                      ?.dash || undefined
                  }
                />
              </svg>
            </ToolbarButton>
            {menu === "style" && (
              <Popover className="tv-menu tv-menu-glass tv-line-menu mobile-popover absolute left-0 top-full z-30 mt-[2px]">
                {STYLES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={lineStyle === s.value}
                    onClick={() => {
                      patch(toolbarStrokeStylePatch(drawing, s.value));
                      setMenu(null);
                    }}
                    className="tv-menu-item"
                  >
                    <span className="tv-menu-icon" aria-hidden="true">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28">
                        <path {...s.icon} />
                      </svg>
                    </span>
                    <span className="tv-menu-label">{s.label}</span>
                  </button>
                ))}
              </Popover>
            )}
          </span>
          )}
        </>
      )}

      {!multipleSelected && (
        <>
      {/* Position tools (manifest `positionSide`): TradingView's "Create limit order"
          sits before Settings. It only fills the order ticket and shows it. */}
      {getDrawingToolManifestEntry(drawing.tool).positionSide && (
        <ToolbarButton
          label="Create limit order"
          onClick={() => {
            if (prefillOrderFromPosition(drawing.id) && !mobileToolbar) setDesktopWorkspace("trade");
          }}
        >
          <LimitOrderPlus size={18} strokeWidth={1.5} />
        </ToolbarButton>
      )}
      {/* Settings — opens the object's full settings dialog (every tool). */}
      <ToolbarButton
        label="Settings"
        onClick={() => setEditingDrawing(drawing.id)}
      >
        <Settings size={18} strokeWidth={1.5} />
      </ToolbarButton>
      {/* TradingView puts "Add alert" between Settings and Lock for tools with alert targets. */}
      {alertAvailable && (
        <ToolbarButton label="Add Alert" onClick={() => setDrawingAlert(drawing.id)}>
          <AlarmClockPlus size={18} strokeWidth={1.5} />
        </ToolbarButton>
      )}

        </>
      )}
      {/* Lock */}
      <ToolbarButton
        label={allLocked ? multipleSelected ? "Unlock selected" : "Unlock" : multipleSelected ? "Lock selected" : "Lock"}
        active={allLocked}
        onClick={() => bulk.toggleLock(actionScope)}
      >
        {allLocked ? <Unlock size={15} /> : <Lock size={15} />}
      </ToolbarButton>
      {/* TradingView Text: pin the drawing to its screen position. */}
      {!multipleSelected && onToggleScreenAnchor && getDrawingToolManifestEntry(drawing.tool).screenAnchorable && (
        <ToolbarButton
          label="Anchor drawing"
          active={drawing.anchored === true}
          onClick={() => onToggleScreenAnchor(drawing)}
        >
          <Anchor size={15} />
        </ToolbarButton>
      )}
      {/* Delete */}
      <ToolbarButton
        label={multipleSelected ? "Delete selected" : "Remove"}
        danger
        onClick={() => bulk.remove(actionScope)}
      >
        <Trash2 size={15} />
      </ToolbarButton>

      {/* More — overflow menu (same actions as right-click) */}
      {!multipleSelected && (
        <span className="relative flex">
          <ToolbarButton
            label="More"
            active={menu === "more"}
            expanded={menu === "more"}
            onClick={() => setMenu(menu === "more" ? null : "more")}
          >
            <MoreHorizontal size={15} />
          </ToolbarButton>
          {menu === "more" && (
            // TradingView opens it from the button's centre (2026-12-22).
            <Popover className="tv-menu mobile-popover absolute left-1/2 top-1/2 z-30 min-w-[180px]">
              <DrawingActionList items={moreItems} />
            </Popover>
          )}
        </span>
      )}
      </ChartPopupSurface>
      <SaveDrawingTemplateDialog
        open={templateDialogOpen}
        templates={familyTemplates}
        onCloseAction={() => setTemplateDialogOpen(false)}
        onSaveAction={(name) => saveTemplate({ id: drawing.id, name })}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Small presentational helpers (kept local to this toolbar)
// ---------------------------------------------------------------------------

function ToolbarButton({
  children,
  label,
  active,
  expanded,
  danger,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  active?: boolean;
  /** Set on buttons that open a toolbar menu. */
  expanded?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      title={label}
      aria-label={label}
      aria-expanded={expanded}
      onClick={onClick}
      className={cn(
        "flex h-[38px] min-w-[38px] items-center justify-center px-2 text-ink-muted transition-colors hover:bg-(--menu-hover) hover:text-ink",
        active && "bg-(--menu-hover) text-ink",
        danger && "hover:text-bear",
      )}
    >
      {children}
    </button>
  );
}

/** A menu 2px under the left edge of its button; the button and the menu share a `relative` box. */
function Popover({
  children,
  className = "tv-menu mobile-popover absolute left-0 top-full z-30 mt-[2px] min-w-[180px]",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const mobile = useTerminalPlatform() === "mobile";
  const surface = (
    <ChartPopupSurface
      dragLabel="Move drawing options"
      showDragHandle={mobile}
      data-drawing-toolbar-popover
      className={className}
    >
      {children}
    </ChartPopupSurface>
  );
  // Mobile popovers use fixed viewport positioning. Portalling them prevents
  // the translated drawing toolbar from becoming their fixed containing block,
  // which otherwise pulls the palette back over the toolbar itself.
  return mobile && typeof document !== "undefined"
    ? createPortal(surface, document.body)
    : surface;
}

/** "Background" on: shapes use their fill colour, line tools the checkbox alone. */
function hasDrawingBackground(item: Drawing): boolean {
  return ["shape", "pattern"].includes(getDrawingSettingsSchema(item.tool).profile)
    ? shapeBackground(item) !== null
    : resolveDrawingProperty(item, "channelBackground") !== false;
}

function commonValue<T>(values: readonly T[]): T | undefined {
  if (values.length === 0) return undefined;
  return values.every((value) => Object.is(value, values[0])) ? values[0] : undefined;
}

/** Reads its state from atoms; a chart tick or pan must not re-render it. */
export const DrawingSettingsToolbar = memo(DrawingSettingsToolbarView);
