"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "@/components/ui/icons";
import { useDraggableDialog } from "@/hooks/useDraggableDialog";
import { cn } from "@/utils/cn";
import { ImagePicker, TransparencySlider } from "./ImageSettingsFields";
import type { PreparedImage } from "./imageFile";

interface ImageUploadDialogProps {
  open: boolean;
  onCancelAction: () => void;
  onOkAction: (image: PreparedImage, opacity: number) => void;
}

/**
 * TradingView's "Image" dialog (380 px wide, measured 2026-12-04): opens as
 * soon as the Image tool is selected; drop zone, then a preview, the
 * Transparency slider, Cancel / Ok. Ok places the picture at the pane centre.
 */
export function ImageUploadDialog({ open, onCancelAction, onOkAction }: ImageUploadDialogProps) {
  const [image, setImage] = useState<PreparedImage | null>(null);
  const [opacity, setOpacity] = useState(1);
  const { dialogRef, dialogStyle, dragHandleProps, dragHandleClassName } = useDraggableDialog();

  useEffect(() => {
    if (!open) return;
    setImage(null);
    setOpacity(1);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancelAction();
      } else if (event.key === "Enter" && image) {
        event.preventDefault();
        event.stopPropagation();
        onOkAction(image, opacity);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [image, onCancelAction, onOkAction, opacity, open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      data-chart-ui
      className="platform-dialog-overlay fixed inset-0 z-110 flex items-center justify-center p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancelAction();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Image"
        data-image-upload-dialog
        style={dialogStyle}
        className="tv-dialog platform-dialog max-h-[calc(100dvh-40px)] w-[min(calc(100vw-32px),380px)]"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div data-dialog-header {...dragHandleProps} className={cn("tv-dialog-header", dragHandleClassName)}>
          <span className="tv-dialog-title">Image</span>
          <button
            type="button"
            onClick={onCancelAction}
            aria-label="Close"
            className="rounded-[4px] p-1 text-ink-muted hover:bg-(--menu-hover) hover:text-ink"
          >
            <X size={24} strokeWidth={1.5} />
          </button>
        </div>
        <div data-dialog-body className="space-y-5 px-5 py-5">
          <ImagePicker
            source={image?.dataUrl}
            onPickAction={setImage}
            height={268}
            variant="upload"
          />
          {image && <TransparencySlider opacity={opacity} onChangeAction={setOpacity} />}
        </div>
        <div data-dialog-footer className="tv-dialog-footer justify-end">
          <div className="flex items-center gap-2">
            <button type="button" onClick={onCancelAction} className="tv-button tv-button-secondary">
              Cancel
            </button>
            <button
              type="button"
              disabled={!image}
              onClick={() => image && onOkAction(image, opacity)}
              className="tv-button tv-button-primary disabled:cursor-default disabled:opacity-50"
            >
              Ok
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
