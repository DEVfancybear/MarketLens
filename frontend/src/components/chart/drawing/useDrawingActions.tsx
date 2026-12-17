"use client";
/**
 * useDrawingActions — single source of truth for the per-drawing action menus,
 * laid out like tradingview.com (measured on a Rectangle, 2026-12-03):
 *
 * Right-click menu ("context"):
 *   Add alert on <tool>… (Alt + A)
 *   ───
 *   Template ›  Visual order ›  Visibility on intervals ›  Object tree
 *   ───
 *   Clone (Ctrl + Drag)  Copy (Ctrl + C)
 *   ───
 *   Lock  Hide  Remove (Del)
 *   ───
 *   Settings…
 *
 * Floating-toolbar "More" menu ("toolbar"):
 *   Visual order ›  Visibility on intervals ›  ───  Clone  Copy  ───  Hide
 *
 * Both surfaces render from this list so they never drift apart.
 */
import { useMemo, type ReactNode } from "react";
import {
  Bell,
  Copy,
  Clipboard,
  Eye,
  EyeOff,
  Layers,
  ListTree,
  Lock,
  Unlock,
  Settings,
  Trash2,
} from "@/components/ui/icons";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { marketQuoteAtom } from "@/store/marketDataStore";
import {
  applyDrawingDefaultsAtom,
  applyTemplateAtom,
  bringForwardAtom,
  bringToFrontAtom,
  drawingTemplatesAtom,
  duplicateDrawingAtom,
  sendBackwardAtom,
  sendToBackAtom,
  setEditingDrawingAtom,
  symbolAtom,
  timeframeAtom,
  updateDrawingAtom,
} from "@/store/chartStore";
import { rightOpenAtom, rightPanelTabAtom } from "@/store/uiStore";
import type { Drawing } from "@/types";
import { getDrawingToolManifestEntry } from "@/types/drawingToolManifest";
import {
  DRAWING_INTERVAL_VISIBILITY_PRESETS,
  intervalVisibilityForPreset,
} from "./visibility/drawingIntervalVisibility";
import { useDrawingBulkActions } from "./bulk/useDrawingBulkActions";
import type { DrawingBulkScope } from "./bulk/drawingBulkOperations";
import { drawingAlertTargets } from "./alerts/drawingAlertCapabilities";
import { setDrawingAlertDrawingIdAtom } from "./alerts/drawingAlertUiState";
import { copyDrawingToClipboard } from "./history/drawingClipboard";
import { getDrawingSettingsSchema } from "./settings/drawingSettingsSchema";

export type DrawingAction =
  | { divider: true }
  | {
      divider?: false;
      icon?: ReactNode;
      label: string;
      shortcut?: string;
      onClick?: () => void;
      danger?: boolean;
      /** Sub-menu rows (TradingView "›" items). */
      children?: DrawingAction[];
    };

export type DrawingActionSurface = "context" | "toolbar";

const icon = (node: ReactNode) => node;

/**
 * True when `drawing` has a target a price alert can watch (the "Add alert"
 * rows). A time target expires with market time, so this reads the chart
 * symbol's quote clock like DrawingAlertDialog, never a render-time Date.now()
 * the React Compiler would cache per drawing. The derived atom re-renders the
 * caller only when the answer changes, not on every tick.
 */
export function useDrawingAlertAvailable(drawing: Drawing | null): boolean {
  const symbol = useAtomValue(symbolAtom);
  const availableAtom = useMemo(
    () =>
      atom((get) => {
        if (!drawing) return false;
        const quote = get(marketQuoteAtom(symbol));
        // Same quote filter as useQuote, which DrawingAlertDialog reads.
        const timestamp = quote && Number.isFinite(quote.last) && quote.last > 0
          ? quote.timestamp
          : undefined;
        return drawingAlertTargets(drawing, timestamp ?? Date.now()).length > 0;
      }),
    [drawing, symbol],
  );
  return useAtomValue(availableAtom);
}

/**
 * @param drawing  the drawing the menu acts on (or null)
 * @param onAfter  invoked after any action runs (e.g. close the menu/popover)
 * @param surface  which TradingView menu to build
 * @param onSaveTemplate  opens the "Save drawing template" dialog (context menu)
 */
export function useDrawingActions(
  drawing: Drawing | null,
  onAfter?: () => void,
  surface: DrawingActionSurface = "context",
  onSaveTemplate?: () => void,
): DrawingAction[] {
  const duplicate = useSetAtom(duplicateDrawingAtom);
  const toFront = useSetAtom(bringToFrontAtom);
  const toBack = useSetAtom(sendToBackAtom);
  const forward = useSetAtom(bringForwardAtom);
  const backward = useSetAtom(sendBackwardAtom);
  const setEditing = useSetAtom(setEditingDrawingAtom);
  const updateDrawing = useSetAtom(updateDrawingAtom);
  const applyTemplate = useSetAtom(applyTemplateAtom);
  const applyDefaults = useSetAtom(applyDrawingDefaultsAtom);
  const templates = useAtomValue(drawingTemplatesAtom);
  const timeframe = useAtomValue(timeframeAtom);
  const setRightOpen = useSetAtom(rightOpenAtom);
  const setRightPanelTab = useSetAtom(rightPanelTabAtom);
  const bulk = useDrawingBulkActions();
  const setDrawingAlert = useSetAtom(setDrawingAlertDrawingIdAtom);
  // Only the context menu lists "Add alert"; the toolbar shows its own button.
  const alertAvailable = useDrawingAlertAvailable(surface === "context" ? drawing : null);

  if (!drawing) return [];

  const actionScope: DrawingBulkScope =
    bulk.selectedIds.size > 1 && bulk.selectedIds.has(drawing.id)
      ? { kind: "selected" }
      : { kind: "object", drawingId: drawing.id };
  const actionTargets = bulk.targets(actionScope);
  const many = actionTargets.length > 1;
  const allLocked = actionTargets.length > 0 && actionTargets.every((item) => item.locked);
  const allHidden = actionTargets.length > 0 && actionTargets.every((item) => item.visible === false);
  const done = (fn: () => void) => () => {
    fn();
    onAfter?.();
  };

  const visualOrder: DrawingAction = {
    icon: icon(<Layers size={18} />),
    label: "Visual order",
    children: [
      { label: "Bring to front", onClick: done(() => toFront(drawing.id)) },
      { label: "Send to back", onClick: done(() => toBack(drawing.id)) },
      { label: "Bring forward", onClick: done(() => forward(drawing.id)) },
      { label: "Send backward", onClick: done(() => backward(drawing.id)) },
    ],
  };
  const visibilityOnIntervals: DrawingAction = {
    label: "Visibility on intervals",
    children: DRAWING_INTERVAL_VISIBILITY_PRESETS.map((preset) => ({
      label: preset.label,
      onClick: done(() =>
        updateDrawing({
          id: drawing.id,
          patch: { intervalVisibility: intervalVisibilityForPreset(preset.id, timeframe) },
        }),
      ),
    })),
  };
  const clone: DrawingAction = {
    icon: icon(<Copy size={18} />),
    label: "Clone",
    shortcut: "Ctrl + Drag",
    onClick: done(() => duplicate(drawing.id)),
  };
  const copy: DrawingAction = {
    icon: icon(<Clipboard size={18} />),
    label: "Copy",
    shortcut: "Ctrl + C",
    onClick: done(() => copyDrawingToClipboard(drawing)),
  };
  const hide: DrawingAction = allHidden
    ? { icon: icon(<Eye size={18} />), label: many ? "Show selected" : "Show", onClick: done(() => bulk.toggleVisibility(actionScope)) }
    : { icon: icon(<EyeOff size={18} />), label: many ? "Hide selected" : "Hide", onClick: done(() => bulk.toggleVisibility(actionScope)) };

  if (surface === "toolbar") {
    return [visualOrder, visibilityOnIntervals, { divider: true }, clone, copy, { divider: true }, hide];
  }

  const displayName = getDrawingToolManifestEntry(drawing.tool).displayName.toLowerCase();
  const family = getDrawingSettingsSchema(drawing.tool).templateFamily;
  const familyTemplates = templates.filter((template) => template.family === family);
  const alertRows: DrawingAction[] = alertAvailable
    ? [
        {
          icon: icon(<Bell size={18} />),
          label: `Add alert on ${displayName}…`,
          shortcut: "Alt + A",
          onClick: done(() => setDrawingAlert(drawing.id)),
        },
        { divider: true },
      ]
    : [];
  const template: DrawingAction = {
    label: "Template",
    children: [
      // Not wrapped in done(): the caller keeps its surface for the save dialog.
      ...(onSaveTemplate ? [{ label: "Save as…", onClick: onSaveTemplate }] : []),
      // TradingView: "Apply Defaults" resets the style to the tool defaults.
      { label: "Apply Defaults", onClick: done(() => applyDefaults(drawing.id)) },
      ...(familyTemplates.length > 0 ? [{ divider: true } as const] : []),
      ...familyTemplates.map((item) => ({
        label: item.name,
        onClick: done(() => applyTemplate({ id: drawing.id, template: item })),
      })),
    ],
  };

  return [
    ...alertRows,
    template,
    visualOrder,
    visibilityOnIntervals,
    {
      icon: icon(<ListTree size={18} />),
      label: "Object tree",
      onClick: done(() => {
        setRightPanelTab("objects");
        setRightOpen(true);
      }),
    },
    { divider: true },
    clone,
    copy,
    { divider: true },
    allLocked
      ? { icon: icon(<Unlock size={18} />), label: many ? "Unlock selected" : "Unlock", onClick: done(() => bulk.toggleLock(actionScope)) }
      : { icon: icon(<Lock size={18} />), label: many ? "Lock selected" : "Lock", onClick: done(() => bulk.toggleLock(actionScope)) },
    hide,
    {
      icon: icon(<Trash2 size={18} />),
      label: many ? "Remove selected" : "Remove",
      shortcut: "Del",
      onClick: done(() => bulk.remove(actionScope)),
    },
    { divider: true },
    {
      icon: icon(<Settings size={18} />),
      label: "Settings…",
      onClick: done(() => setEditing(drawing.id)),
    },
  ];
}
