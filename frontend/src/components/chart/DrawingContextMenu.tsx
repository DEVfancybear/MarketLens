"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useAtomValue, useSetAtom } from "jotai";
import { drawingsAtom, drawingTemplatesAtom, saveTemplateAtom } from "@/store/chartStore";
import { useDrawingActions } from "./drawing/useDrawingActions";
import { DrawingActionList } from "./drawing/DrawingActionList";
import { getDrawingSettingsSchema } from "./drawing/settings/drawingSettingsSchema";
import { SaveDrawingTemplateDialog } from "./SaveDrawingTemplateDialog";
import { cn } from "@/utils/cn";
import { useFloatingSurface } from "@/hooks/useFloatingSurface";
import { useTerminalPlatform } from "@/hooks/useTerminalPlatform";
import { ChartPopupSurface } from "./ChartPopupSurface";

export interface DrawingMenuState {
  id: string;
  x: number;
  y: number;
}

interface Props {
  state: DrawingMenuState;
  onClose: () => void;
}

/**
 * Right-click menu for a drawing, structured and styled like tradingview.com
 * (no title row; see `useDrawingActions` for the item list).
 */
export function DrawingContextMenu({ state, onClose }: Props) {
  const drawings = useAtomValue(drawingsAtom);
  const templates = useAtomValue(drawingTemplatesAtom);
  const saveTemplate = useSetAtom(saveTemplateAtom);
  const drawing = drawings.find((d) => d.id === state.id) ?? null;
  // "Template › Save as…" keeps this component mounted for its dialog.
  const [savingTemplate, setSavingTemplate] = useState(false);
  const items = useDrawingActions(drawing, onClose, "context", () => setSavingTemplate(true));
  const mobile = useTerminalPlatform() === "mobile";
  const { surfaceRef, layout } = useFloatingSurface({
    x: state.x,
    y: state.y,
  });

  if (typeof document === "undefined" || !drawing) return null;

  if (savingTemplate) {
    const family = getDrawingSettingsSchema(drawing.tool).templateFamily;
    return (
      <SaveDrawingTemplateDialog
        open
        templates={templates.filter((t) => t.family === family)}
        onCloseAction={onClose}
        onSaveAction={(name) => saveTemplate({ id: drawing.id, name })}
      />
    );
  }

  return createPortal(
    <ChartPopupSurface
      ref={surfaceRef}
      dragLabel="Move drawing actions menu"
      showDragHandle={mobile}
      dragHandleRole={mobile ? "menuitem" : undefined}
      resetKey={`${state.id}:${state.x}:${state.y}`}
      onDismiss={onClose}
      consumeOutsidePointerDown={mobile}
      className={cn(
        "tv-menu tv-action-menu context-menu-pop fixed z-120",
        mobile && "mobile-chart-popup-portal overflow-y-auto",
      )}
      style={{
        left: layout.x,
        top: layout.y,
        maxWidth: layout.maxWidth || undefined,
        maxHeight: layout.maxHeight || undefined,
      }}
      role="menu"
      aria-label="Drawing actions"
    >
      <DrawingActionList items={items} />
    </ChartPopupSurface>,
    document.body,
  );
}

