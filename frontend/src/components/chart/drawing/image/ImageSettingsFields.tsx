"use client";
import { useRef, useState } from "react";
import { cn } from "@/utils/cn";
import {
  IMAGE_ACCEPT,
  ImageFileRejected,
  imageFileErrorMessage,
  imageFileFromTransfer,
  prepareImageFile,
  type PreparedImage,
} from "./imageFile";

interface ImagePickerProps {
  /** Current picture (data URL); empty shows TradingView's drop zone. */
  source?: string;
  onPickAction: (image: PreparedImage) => void;
  /** Preview box height: 268 px in the creation dialog, 188 px in settings. */
  height: number;
  /** Image dialog drop zone vs Style tab preview (which has a label). */
  variant: "upload" | "settings";
}

/**
 * TradingView's Image picker: a "Choose image / JPG, PNG or WEBP / Max size
 * 2MB" drop zone, replaced by an object-fit: contain preview once a picture
 * is chosen; clicking (or dropping a file on) the preview replaces it.
 */
export function ImagePicker({ source, onPickAction, height, variant }: ImagePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const accept = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const prepared = await prepareImageFile(file);
      setError(null);
      onPickAction(prepared);
    } catch (reason) {
      setError(imageFileErrorMessage(reason instanceof ImageFileRejected ? reason.reason : "decode"));
    }
  };

  return (
    <div>
      <button
        type="button"
        data-image-picker
        aria-label={source ? "Replace image" : "Choose image"}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void accept(imageFileFromTransfer(event.dataTransfer));
        }}
        className={cn(
          "flex w-full flex-col items-center justify-center overflow-hidden rounded-[8px] text-center transition-colors",
          source
            ? "border border-transparent hover:border-terminal-border-strong"
            : "border border-dashed border-terminal-border-strong hover:border-brand",
          dragging && "border-brand bg-(--menu-hover)",
        )}
        style={{ height }}
      >
        {source ? (
          // A user-chosen data URL; next/image cannot optimise inline data.
          <img
            src={source}
            alt=""
            className="h-full w-full object-contain"
            draggable={false}
          />
        ) : (
          <>
            <span className="text-[16px] font-semibold text-brand">Choose image</span>
            <span className="mt-2 text-[14px] text-ink-muted">JPG, PNG or WEBP</span>
            <span className="text-[14px] text-ink-muted">Max size 2MB</span>
          </>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          void accept(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className={cn("mt-2 text-[13px] text-bear", variant === "settings" && "mt-1")}>
          {error}
        </p>
      )}
    </div>
  );
}

interface TransparencySliderProps {
  /** Drawing opacity 0..1 (TradingView transparency = 1 - opacity). */
  opacity: number;
  onChangeAction: (opacity: number) => void;
}

/**
 * TradingView's Transparency slider: a transparent-to-colour gradient whose
 * thumb sits at the right (100 %) for an opaque picture.
 */
export function TransparencySlider({ opacity, onChangeAction }: TransparencySliderProps) {
  const percent = Math.round(Math.max(0, Math.min(1, opacity)) * 100);
  return (
    <div className="flex items-center gap-4">
      <span className="min-w-[96px] text-[14px] text-ink-muted">Transparency</span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent}
        aria-label="Transparency"
        aria-valuetext={`${100 - percent}% transparent`}
        onChange={(event) => onChangeAction(Number(event.target.value) / 100)}
        className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full accent-brand"
        style={{
          background:
            "linear-gradient(to right, rgba(41, 98, 255, 0) 0%, rgb(41, 98, 255) 100%)",
        }}
      />
    </div>
  );
}
