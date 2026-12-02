"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "@/components/ui/icons";
import type { DrawingTemplate } from "@/types";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { cn } from "@/utils/cn";

interface SaveDrawingTemplateDialogProps {
  open: boolean;
  templates: DrawingTemplate[];
  onCloseAction: () => void;
  onSaveAction: (name: string) => void;
}

export function SaveDrawingTemplateDialog({
  open,
  templates,
  onCloseAction,
  onSaveAction,
}: SaveDrawingTemplateDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const { dialogRef, dialogStyle, dragHandleProps, dragHandleClassName } =
    useDraggableDialog();

  const templateNames = useMemo(
    () =>
      [...new Set(templates.map((template) => template.name))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
    [templates],
  );
  const trimmed = name.trim();

  useEffect(() => {
    if (!open) return;
    setName("");
    setListOpen(false);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseAction();
      }
      if (event.key === "Enter" && trimmed) {
        event.preventDefault();
        onSaveAction(trimmed);
        onCloseAction();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCloseAction, onSaveAction, open, trimmed]);

  if (!open || typeof document === "undefined") return null;

  const save = () => {
    if (!trimmed) return;
    onSaveAction(trimmed);
    onCloseAction();
  };

  return createPortal(
    <div
      data-chart-ui
      className="platform-dialog-overlay fixed inset-0 z-1300 flex items-end justify-center bg-(--scrim) p-3 sm:items-center"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCloseAction();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-drawing-template-title"
        ref={dialogRef}
        style={dialogStyle}
        className="tv-dialog platform-dialog relative w-[480px] max-w-[calc(100vw-24px)] px-8 pb-8 pt-9"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close"
          title="Close"
          onClick={onCloseAction}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-[4px] text-ink-muted hover:bg-(--menu-hover) hover:text-ink"
        >
          <X size={22} strokeWidth={1.7} />
        </button>

        <h2
          id="save-drawing-template-title"
          {...dragHandleProps}
          className={cn(
            "tv-dialog-title mb-5",
            dragHandleClassName,
          )}
        >
          Save drawing template
        </h2>

        <label
          htmlFor="save-drawing-template-name"
          className="mb-1.5 block text-[14px] text-ink-muted"
        >
          New template name
        </label>
        <div className="relative">
          <input
            id="save-drawing-template-name"
            ref={inputRef}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="tv-input w-full pr-10 placeholder:text-ink-faint"
            spellCheck={false}
          />
          <button
            type="button"
            aria-label="Show saved templates"
            title="Show saved templates"
            onClick={() => setListOpen((value) => !value)}
            className="absolute right-0 top-0 flex h-[34px] w-9 items-center justify-center text-ink-muted hover:text-ink"
          >
            <ChevronDown
              size={16}
              className={cn(
                "transition-transform",
                listOpen && "rotate-180",
              )}
            />
          </button>

          {listOpen && (
            <div className="tv-menu mobile-popover absolute left-0 right-0 top-full z-10 mt-1 max-h-44 overflow-y-auto">
              {templateNames.length === 0 ? (
                <div className="tv-menu-section">
                  No saved templates
                </div>
              ) : (
                templateNames.map((templateName) => (
                  <button
                    key={templateName}
                    type="button"
                    onClick={() => {
                      setName(templateName);
                      setListOpen(false);
                      inputRef.current?.focus();
                    }}
                    className="tv-menu-item"
                    data-active={templateName === trimmed}
                  >
                    <span className="truncate">{templateName}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCloseAction}
            className="tv-button tv-button-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!trimmed}
            onClick={save}
            className="tv-button tv-button-primary"
          >
            Save
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
