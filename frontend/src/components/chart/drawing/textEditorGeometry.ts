export interface TextEditorPositionInput {
  left: number;
  top: number;
  editorWidth: number;
  editorHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  padding?: number;
}

export interface CenteredTextEditorPositionInput {
  x: number;
  y: number;
  editorWidth: number;
  editorHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  padding?: number;
}

/** Keep the entire inline editor inside its chart-local containing block. */
export function clampTextEditorPosition({
  left,
  top,
  editorWidth,
  editorHeight,
  viewportWidth,
  viewportHeight,
  padding = 4,
}: TextEditorPositionInput): { left: number; top: number } {
  const safeWidth = Math.max(0, viewportWidth);
  const safeHeight = Math.max(0, viewportHeight);
  const minLeft = Math.min(padding, safeWidth);
  const minTop = Math.min(padding, safeHeight);
  const maxLeft = Math.max(minLeft, safeWidth - Math.max(0, editorWidth) - padding);
  const maxTop = Math.max(minTop, safeHeight - Math.max(0, editorHeight) - padding);
  return {
    left: Math.max(minLeft, Math.min(left, maxLeft)),
    top: Math.max(minTop, Math.min(top, maxTop)),
  };
}

/** Resolve a center-anchored editor inside the viewport: CSS inputs are boxes. */
export function resolveCenteredTextEditorPosition({
  x,
  y,
  editorWidth,
  editorHeight,
  viewportWidth,
  viewportHeight,
  padding,
}: CenteredTextEditorPositionInput): { x: number; y: number } {
  const width = Math.max(0, editorWidth);
  const height = Math.max(0, editorHeight);
  const clamped = clampTextEditorPosition({
    left: x - width / 2,
    top: y - height / 2,
    editorWidth: width,
    editorHeight: height,
    viewportWidth,
    viewportHeight,
    padding,
  });
  return { x: clamped.left + width / 2, y: clamped.top + height / 2 };
}
