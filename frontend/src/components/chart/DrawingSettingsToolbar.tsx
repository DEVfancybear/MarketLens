"use client";
import { Fragment, memo, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "@/components/ui/icons";
import {
  AddAlertIcon,
  AnchorIcon,
  ColorTargetIcon,
  DragDots,
  FreehandIcon,
  LimitOrderIcon,
  MixedWidthIcon,
  MoreIcon,
  PadlockIcon,
  SettingsIcon,
  TemplatesIcon,
  type ColorTarget,
} from "@/components/toolbar/FloatingToolbarIcons";
import { RemoveIcon } from "@/components/toolbar/RailIcons";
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
import { useElementAnchor, useFloatingSurface, type AnchorSide } from "@/hooks/useFloatingSurface";
import { ChartPopupSurface } from "./ChartPopupSurface";
import { useTerminalPlatform } from "@/hooks/useTerminalPlatform";
import { ColorPickerPopover } from "@/components/ui/ColorPicker";
import { shapeBackground } from "./drawing/tools/plugins/shared";

/** tradingview.com style menu: labels and 28px icons copied from the toolbar. */
const STYLES: {
  value: LineStyle;
  label: string;
  icon: React.SVGProps<SVGPathElement>;
}[] = [
  { value: "solid", label: "Line", icon: { stroke: "currentColor", d: "M4 13.5h20" } },
  { value: "dashed", label: "Dashed line", icon: { fill: "currentColor", d: "M4 13h5v1H4v-1zM12 13h5v1h-5v-1zM20 13h5v1h-5v-1z" } },
  { value: "dotted", label: "Dotted line", icon: { fill: "currentColor", d: "M3 13h2v2H3v-2Zm5 0h2v2H8v-2Zm7 0h-2v2h2v-2Zm3 0h2v2h-2v-2Zm7 0h-2v2h2v-2Z" } },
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
  // Highlighter: a squiggle and bare numbers, its widths are too wide for a sample.
  const freehandWidth = settings.presetLineWidths;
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
      <div className="drawing-toolbar-anchor">
      <ChartPopupSurface
        dragLabel="Move drawing toolbar"
        handleClassName="drawing-toolbar-drag-handle"
        handleIcon={<DragDots />}
        data-drawing-toolbar
        data-popover-open={menu !== null || undefined}
        className="tv-floating-toolbar drawing-toolbar relative z-20 flex h-[38px] items-center"
        onPointerDown={(event) => event.stopPropagation()}
      >
      {!multipleSelected && (
        <>
      {/* Templates — save / apply a reusable style preset for this family. */}
      <span className="relative flex">
      <ToolbarButton
        label="Templates"
        expanded={menu === "templates"}
        onClick={() => setMenu(menu === "templates" ? null : "templates")}
      >
        <TemplatesIcon />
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
            <ColorButton
              label={item.label}
              target={item.icon}
              color={value ?? "transparent"}
              opacity={item.opacity ? resolveDrawingProperty(drawing, "opacity") : undefined}
              expanded={menu === key}
              onClick={() => setMenu(menu === key ? null : key)}
            />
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
      <ColorButton
        label={multipleSelected ? "Selected drawing color" : isTextTool ? "Text color" : "Line tool colors"}
        target={isTextTool ? "text" : "line"}
        color={sharedColor}
        opacity={strokeOpacity ? resolveDrawingProperty(drawing, "opacity") : undefined}
        expanded={menu === "color"}
        onClick={() => setMenu(menu === "color" ? null : "color")}
      />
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
            expanded={menu === "fontSize"}
            onClick={() => setMenu(menu === "fontSize" ? null : "fontSize")}
          >
            {resolveDrawingProperty(drawing, "fontSize") ?? 14}
          </ToolbarButton>
          {menu === "fontSize" && (
            <Popover className="tv-menu-glass tv-line-menu tv-size-menu">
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
          <ColorButton
            label="Line tool backgrounds"
            target="fill"
            color={mixedFillColors ? undefined : sharedFillColor ?? "transparent"}
            opacity={sharedFillOpacity}
            expanded={menu === "fill"}
            onClick={() => setMenu(menu === "fill" ? null : "fill")}
          />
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
          <ColorButton
            label="Line tool text colors"
            target="text"
            color={drawing.textColor ?? drawing.color}
            expanded={menu === "text-color"}
            onClick={() => setMenu(menu === "text-color" ? null : "text-color")}
          />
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
              expanded={menu === "width"}
              onClick={() => setMenu(menu === "width" ? null : "width")}
            >
              {lineWidth === undefined ? <MixedWidthIcon /> : (
                <span className={cn("flex items-center", freehandWidth ? "gap-0.5 pr-3 pl-[5px]" : "gap-[7px] pr-[11px] pl-2.5")}>
                  {freehandWidth ? <FreehandIcon /> : <WidthSample width={lineWidth} />}
                  {lineWidth}px
                </span>
              )}
            </ToolbarButton>
            {menu === "width" && (
              <Popover className={cn("tv-menu-glass tv-line-menu", freehandWidth ? "tv-size-menu tv-freehand-menu" : "tv-width-menu")}>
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
                    {!freehandWidth && <WidthSample width={w} />}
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
              expanded={menu === "style"}
              onClick={() => setMenu(menu === "style" ? null : "style")}
            >
              <LineStyleIcon style={lineStyle} />
            </ToolbarButton>
            {menu === "style" && (
              <Popover className="tv-menu-glass tv-line-menu">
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
                    <span className="tv-menu-icon" aria-hidden="true"><LineStyleIcon style={s.value} /></span>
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
          <LimitOrderIcon />
        </ToolbarButton>
      )}
      {/* Settings — opens the object's full settings dialog (every tool). */}
      <ToolbarButton
        label="Settings"
        onClick={() => setEditingDrawing(drawing.id)}
      >
        <SettingsIcon />
      </ToolbarButton>
      {/* TradingView puts "Add alert" between Settings and Lock for tools with alert targets. */}
      {alertAvailable && (
        <ToolbarButton label="Add Alert" onClick={() => setDrawingAlert(drawing.id)}>
          <AddAlertIcon />
        </ToolbarButton>
      )}

        </>
      )}
      {/* Lock */}
      <ToolbarButton
        label={allLocked ? multipleSelected ? "Unlock selected" : "Unlock" : multipleSelected ? "Lock selected" : "Lock"}
        pressed={allLocked}
        onClick={() => bulk.toggleLock(actionScope)}
      >
        <PadlockIcon locked={allLocked} />
      </ToolbarButton>
      {/* TradingView Text: pin the drawing to its screen position. */}
      {!multipleSelected && onToggleScreenAnchor && getDrawingToolManifestEntry(drawing.tool).screenAnchorable && (
        <ToolbarButton
          label="Anchor drawing"
          pressed={drawing.anchored === true}
          onClick={() => onToggleScreenAnchor(drawing)}
        >
          <AnchorIcon />
        </ToolbarButton>
      )}
      {/* Delete */}
      <ToolbarButton
        label={multipleSelected ? "Delete selected" : "Remove"}
        onClick={() => bulk.remove(actionScope)}
      >
        <RemoveIcon />
      </ToolbarButton>

      {/* More — overflow menu (same actions as right-click) */}
      {!multipleSelected && (
        <span className="relative flex">
          <ToolbarButton
            label="More"
            expanded={menu === "more"}
            onClick={() => setMenu(menu === "more" ? null : "more")}
          >
            <MoreIcon />
          </ToolbarButton>
          {menu === "more" && (
            // TradingView opens it from the button's centre (2026-12-22).
            <Popover side="centre" className="tv-action-menu">
              <DrawingActionList items={moreItems} />
            </Popover>
          )}
        </span>
      )}
      </ChartPopupSurface>
      </div>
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

/** One button: its look per state is in globals.css (`.drawing-toolbar-button`). */
function ToolbarButton({
  children,
  label,
  expanded,
  pressed,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  /** Set on buttons that open a toolbar menu. */
  expanded?: boolean;
  /** Set on buttons that switch something on and off. */
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-expanded={expanded}
      aria-pressed={pressed}
      onClick={onClick}
      className="drawing-toolbar-button"
    >
      {children}
    </button>
  );
}

/** Colour button: what it colours over a bar of the colour; a rainbow stands for several colours. */
function ColorButton({
  target,
  color,
  opacity = 1,
  ...button
}: {
  label: string;
  target: ColorTarget;
  /** Undefined: the drawings, or the lines of one, differ. */
  color?: string;
  opacity?: number;
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <ToolbarButton {...button}>
      <ColorTargetIcon target={target} />
      <span className="drawing-toolbar-color tv-opacity-checker" data-mixed={color === undefined || undefined}>
        <span style={{ background: color, opacity }} />
      </span>
    </ToolbarButton>
  );
}

/** An 18px sample of a line width. */
function WidthSample({ width }: { width: number }) {
  const height = Math.min(width, 8);
  return <span aria-hidden="true" className="tv-width-sample" style={{ height, borderRadius: height / 2 }} />;
}

function LineStyleIcon({ style }: { style: LineStyle | undefined }) {
  const { icon } = STYLES.find((item) => item.value === style) ?? STYLES[0];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" aria-hidden="true">
      <path {...icon} />
    </svg>
  );
}

interface PopoverProps {
  children: React.ReactNode;
  /** From where on its button the menu opens. */
  side?: AnchorSide;
  className?: string;
}

/**
 * A menu of the toolbar, 2px under the left edge of its button. It lies over
 * the whole page: inside the chart the edge of the chart would push it away
 * from the button and the price labels would cover it.
 */
function Popover({ children, side = "bottom", className = "min-w-[180px]" }: PopoverProps) {
  const mobile = useTerminalPlatform() === "mobile";
  const [button, setButton] = useState<HTMLElement | null>(null);
  if (mobile) {
    return createPortal(
      <ChartPopupSurface
        dragLabel="Move drawing options"
        data-drawing-toolbar-popover
        className={cn("tv-menu mobile-popover", className)}
      >
        {children}
      </ChartPopupSurface>,
      document.body,
    );
  }
  return (
    <>
      {/* The menu's button is what this mark stands beside. */}
      <span hidden ref={(mark) => { if (mark) setButton(mark.parentElement); }} />
      {button && <PagePopover button={button} side={side} className={className}>{children}</PagePopover>}
    </>
  );
}

/** TradingView keeps these menus inside the window, up to its very edge (2026-12-23). */
function PagePopover({ button, children, side = "bottom", className }: PopoverProps & { button: HTMLElement }) {
  const { surfaceRef, layout } = useFloatingSurface(useElementAnchor(button, side, 2), 0);
  return createPortal(
    <div
      ref={surfaceRef}
      data-chart-ui
      data-drawing-toolbar-popover
      className={cn("tv-menu fixed z-120", className)}
      style={{ left: layout.x, top: layout.y }}
    >
      {children}
    </div>,
    document.body,
  );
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
