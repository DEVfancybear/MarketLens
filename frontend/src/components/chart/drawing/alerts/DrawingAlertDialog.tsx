"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAtomValue, useSetAtom } from "jotai";
import { X } from "@/components/ui/icons";
import { drawingsAtom, symbolAtom } from "@/store/chartStore";
import {
  CONDITION_LABEL,
  CONDITION_SYMBOL,
  useAlertStore,
  type AlertCondition,
} from "@/store/alertStore";
import { setAlertCenterAtom } from "@/store/uiStore";
import { useQuote } from "@/hooks/useQuote";
import { inferCondition } from "@/services/alertEngine";
import { cn } from "@/utils/cn";
import {
  drawingAlertSnapshot,
  drawingAlertTargets,
} from "./drawingAlertCapabilities";
import { reportFrontendError } from "@/services/feedback/errorReporter";
import {
  drawingAlertDrawingIdAtom,
  setDrawingAlertDrawingIdAtom,
} from "./drawingAlertUiState";

const CONDITIONS: AlertCondition[] = ["above", "below", "crossUp", "crossDown"];

export function DrawingAlertDialog() {
  const drawingId = useAtomValue(drawingAlertDrawingIdAtom);
  const drawings = useAtomValue(drawingsAtom);
  const symbol = useAtomValue(symbolAtom);
  const drawing = drawings.find((candidate) => candidate.id === drawingId) ?? null;
  const quote = useQuote(symbol);
  const targets = useMemo(
    () => drawing ? drawingAlertTargets(drawing, quote?.timestamp ?? Date.now()) : [],
    [drawing, quote?.timestamp],
  );
  const createAlert = useAlertStore((state) => state.createAlert);
  const close = useSetAtom(setDrawingAlertDrawingIdAtom);
  const showAlerts = useSetAtom(setAlertCenterAtom);
  const [targetId, setTargetId] = useState("");
  const [condition, setCondition] = useState<AlertCondition>("crossUp");
  const [recurring, setRecurring] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    const target = targets[0];
    setTargetId(target?.id ?? "");
    setCondition(target ? inferCondition(target.price, quote?.last) : "crossUp");
    setRecurring(false);
    setNote("");
  }, [drawingId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!drawingId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, drawingId]);

  if (typeof document === "undefined" || !drawingId || !drawing || targets.length === 0) {
    return null;
  }
  const target = targets.find((candidate) => candidate.id === targetId) ?? targets[0];
  const submit = () => {
    if (!Number.isFinite(target.price) || target.price <= 0) {
      reportFrontendError(
        new Error("The drawing target does not have a valid price."),
        {
          title: "Alert not created",
          logPrefix: "Drawing alert has invalid target price",
        },
      );
      return;
    }
    try {
      createAlert({
        symbol,
        condition,
        price: target.price,
        recurring,
        note: note.trim() || `${drawing.name ?? drawing.tool} · ${target.label}`,
        source: drawingAlertSnapshot(drawing, target),
        ...(target.technicalTarget ? { technicalTarget: target.technicalTarget } : {}),
      });
    } catch (error) {
      reportFrontendError(error, {
        title: "Alert not created",
        logPrefix: "Drawing alert validation failed",
      });
      return;
    }
    close(null);
    showAlerts(true);
  };

  return createPortal(
    <div data-chart-ui className="platform-dialog-overlay fixed inset-0 z-1350 flex items-end justify-center bg-(--scrim) p-3 sm:items-center" onClick={() => close(null)}>
      <div role="dialog" aria-modal="true" aria-label="Create drawing alert" className="tv-dialog platform-dialog w-full max-w-[460px]" onClick={(event) => event.stopPropagation()}>
        <div data-dialog-header className="tv-dialog-header shrink-0">
          <span className="tv-dialog-title min-w-0 flex-1 truncate">Alert on {drawing.name ?? drawing.tool}</span>
          <button type="button" aria-label="Close drawing alert" onClick={() => close(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-ink-muted hover:bg-terminal-hover hover:text-ink"><X size={22} strokeWidth={1.7} /></button>
        </div>
        <div data-dialog-body className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-1">
          <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-x-3 gap-y-3 text-[14px] text-ink-muted">
            <label htmlFor="drawing-alert-target">Drawing target</label>
            <select id="drawing-alert-target" aria-label="Drawing alert target" value={target.id} onChange={(event) => { const next = targets.find((candidate) => candidate.id === event.target.value); setTargetId(event.target.value); if (next) setCondition(inferCondition(next.price, quote?.last)); }} className="tv-input bg-terminal-panel">
              {targets.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label} · {candidate.price}</option>)}
            </select>
            <span className="self-start pt-[7px]">Condition</span>
            {target.technicalTarget?.kind === "dynamic-channel" ? (
              <div className="flex min-h-[34px] items-center">
                <span>Channel operator: <span className="text-ink">{target.label}</span></span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {CONDITIONS.map((candidate) => (
                  <button key={candidate} type="button" aria-pressed={condition === candidate} onClick={() => setCondition(candidate)} className={cn("tv-button justify-start gap-1.5 px-2.5", condition === candidate && "border-terminal-border-strong bg-terminal-hover text-ink")}>
                    {CONDITION_SYMBOL[candidate]} {CONDITION_LABEL[candidate]}
                  </button>
                ))}
              </div>
            )}
            <span>Trigger</span>
            <button type="button" aria-pressed={recurring} onClick={() => setRecurring((value) => !value)} className={cn("tv-button justify-start", recurring && "border-terminal-border-strong bg-terminal-hover text-ink")}>{recurring ? "Every time" : "Only once"}</button>
            <label htmlFor="drawing-alert-message">Message (optional)</label>
            <input id="drawing-alert-message" aria-label="Drawing alert message" value={note} onChange={(event) => setNote(event.target.value)} className="tv-input" />
          </div>
          <p className="mt-3 text-[12px] leading-4 text-ink-faint">{target.technicalTarget?.kind === "dynamic-line" || target.technicalTarget?.kind === "dynamic-channel" ? "The drawing geometry is snapshotted now and evaluated at each market timestamp." : "The target price is snapshotted now. Moving or deleting the drawing will not change this alert."}</p>
        </div>
        <div data-dialog-footer className="tv-dialog-footer justify-end">
          <button type="button" onClick={() => close(null)} className="tv-button tv-button-secondary">Cancel</button>
          <button type="button" onClick={submit} className="tv-button tv-button-primary">Create alert</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
