/**
 * Image tool file handling. TradingView accepts JPG, PNG or WEBP up to 2 MB
 * (measured 2026-12-04). Pictures are stored inline as a data URL in the
 * drawing, so large ones are re-encoded smaller to keep layouts light; the
 * codec rejects anything over its own data-URL bound.
 */
export const IMAGE_ACCEPT = "image/jpg,image/jpeg,image/png,image/webp";
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpg", "image/jpeg", "image/png", "image/webp"]);
/** Longest stored side; larger pictures are scaled down before storing. */
const MAX_STORED_SIDE_PX = 1600;
/** Data URLs above this length are re-encoded (codec bound is 2.8M chars). */
const MAX_INLINE_DATA_URL_CHARS = 1_400_000;

export interface PreparedImage {
  dataUrl: string;
  /** Natural size in CSS px of the stored picture. */
  width: number;
  height: number;
}

export type ImageFileError = "type" | "size" | "decode";

export class ImageFileRejected extends Error {
  constructor(readonly reason: ImageFileError) {
    super(reason);
  }
}

export function imageFileErrorMessage(reason: ImageFileError): string {
  if (reason === "type") return "Choose a JPG, PNG or WEBP image";
  if (reason === "size") return "The image is larger than 2MB";
  return "The image could not be read";
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new ImageFileRejected("decode"));
    reader.readAsDataURL(file);
  });
}

function decode(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new ImageFileRejected("decode"));
    image.src = source;
  });
}

function reencode(image: HTMLImageElement, width: number, height: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d");
  if (!g) throw new ImageFileRejected("decode");
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(image, 0, 0, width, height);
  const webp = canvas.toDataURL("image/webp", 0.9);
  // Browsers without a WebP encoder fall back to PNG; JPEG is smaller then.
  return webp.startsWith("data:image/webp")
    ? webp
    : canvas.toDataURL("image/jpeg", 0.9);
}

/** Validate a chosen/pasted/dropped file and turn it into a storable picture. */
export async function prepareImageFile(file: File): Promise<PreparedImage> {
  if (!ACCEPTED_TYPES.has(file.type)) throw new ImageFileRejected("type");
  if (file.size > IMAGE_MAX_BYTES) throw new ImageFileRejected("size");
  const original = await readAsDataUrl(file);
  const image = await decode(original);
  const naturalWidth = image.naturalWidth;
  const naturalHeight = image.naturalHeight;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) throw new ImageFileRejected("decode");
  const scale = Math.min(1, MAX_STORED_SIDE_PX / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const normalized = original.replace(/^data:image\/jpg;/, "data:image/jpeg;");
  const keepOriginal = scale === 1 && normalized.length <= MAX_INLINE_DATA_URL_CHARS &&
    /^data:image\/(?:png|jpeg|webp);base64,/.test(normalized);
  return {
    dataUrl: keepOriginal ? normalized : reencode(image, width, height),
    width,
    height,
  };
}

/** First picture file of a clipboard/drop data transfer, if any. */
export function imageFileFromTransfer(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return Array.from(data.files ?? []).find((file) => file.type.startsWith("image/")) ?? null;
}
