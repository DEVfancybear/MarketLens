/**
 * Multi-chart layouts show inactive charts as read-only previews; only the
 * selected chart is interactive. TradingView selects a chart and runs the
 * gesture with the same press (drag pans, a drawing tool places its first
 * point, right-click opens the menu). The preview's press is recorded here and
 * replayed on the interactive chart once it is mounted under the pointer.
 */

export interface PanePoint {
  clientX: number;
  clientY: number;
  screenX: number;
  screenY: number;
}

export interface PaneGesture extends PanePoint {
  button: number;
  pointerId: number;
  pointerType: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  /** The button went up before the press was replayed. */
  released: boolean;
  /** Where the pointer went while the chart was mounting (null: it did not move). */
  moveTo: PanePoint | null;
}

type PointerLike = PanePoint &
  Pick<
    PointerEvent,
    "button" | "pointerId" | "pointerType" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"
  >;

export function capturePaneGesture(event: PointerLike): PaneGesture {
  return {
    clientX: event.clientX,
    clientY: event.clientY,
    screenX: event.screenX,
    screenY: event.screenY,
    button: event.button,
    pointerId: event.pointerId,
    pointerType: event.pointerType || "mouse",
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    released: false,
    moveTo: null,
  };
}

/** Bit of `MouseEvent.buttons` for `MouseEvent.button`. */
export function buttonsMask(button: number): number {
  if (button === 1) return 4;
  if (button === 2) return 2;
  if (button === 3) return 8;
  if (button === 4) return 16;
  return 1;
}

/**
 * lightweight-charts pans in three pressed moves: the first one at least 5 px
 * (Manhattan) from the press records the start, the next different one starts
 * the scroll there, and only later moves scroll. A drag replayed as one jump
 * therefore does not pan. These are the moves for a drag from `from` to
 * `to`: 5 px and 6 px along the drag's main axis, then `to` shifted by
 * those 6 px so the chart moves by the whole drag.
 */
export function panReplayPoints(from: PanePoint, to: PanePoint): PanePoint[] {
  const dx = to.clientX - from.clientX;
  const dy = to.clientY - from.clientY;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const sign = Math.sign(horizontal ? dx : dy) || 1;
  const offset = (px: number): PanePoint => ({
    clientX: from.clientX + (horizontal ? sign * px : 0),
    clientY: from.clientY + (horizontal ? 0 : sign * px),
    screenX: from.screenX + (horizontal ? sign * px : 0),
    screenY: from.screenY + (horizontal ? 0 : sign * px),
  });
  const shift = 6 * sign;
  return [
    offset(5),
    offset(6),
    {
      clientX: to.clientX + (horizontal ? shift : 0),
      clientY: to.clientY + (horizontal ? 0 : shift),
      screenX: to.screenX + (horizontal ? shift : 0),
      screenY: to.screenY + (horizontal ? 0 : shift),
    },
  ];
}

export interface PaneGestureEvent {
  kind: "pointer" | "mouse";
  type: string;
  buttons: number;
  at: PanePoint;
}

/**
 * The events a browser sends for the recorded press, one group per animation
 * frame: press, (drag start, drag end), and release when the button already
 * went up.
 */
export function paneGestureSteps(gesture: PaneGesture): PaneGestureEvent[][] {
  const down = buttonsMask(gesture.button);
  const press: PanePoint = gesture;
  const steps: PaneGestureEvent[][] = [[
    { kind: "pointer", type: "pointerdown", buttons: down, at: press },
    { kind: "mouse", type: "mousedown", buttons: down, at: press },
  ]];
  // Windows opens the context menu on release, other systems on press.
  if (gesture.button === 2 && !gesture.released) {
    steps[0]!.push({ kind: "mouse", type: "contextmenu", buttons: down, at: press });
  }
  const moveTo = gesture.moveTo;
  if (moveTo) {
    for (const at of panReplayPoints(press, moveTo)) {
      steps.push([
        { kind: "pointer", type: "pointermove", buttons: down, at },
        { kind: "mouse", type: "mousemove", buttons: down, at },
      ]);
    }
  }
  if (gesture.released) {
    const at = moveTo ? panReplayPoints(press, moveTo)[2]! : press;
    const release: PaneGestureEvent[] = [
      { kind: "pointer", type: "pointerup", buttons: 0, at },
      { kind: "mouse", type: "mouseup", buttons: 0, at },
    ];
    // A browser sends no click for a drag.
    if (gesture.button === 2) {
      release.push({ kind: "mouse", type: "contextmenu", buttons: 0, at });
    } else if (!moveTo) {
      release.push({ kind: "mouse", type: "click", buttons: 0, at });
    }
    steps.push(release);
  }
  return steps;
}

function dispatchPaneEvent(
  target: Element,
  gesture: PaneGesture,
  event: PaneGestureEvent,
): void {
  const init: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    detail: event.type === "click" ? 1 : 0,
    clientX: event.at.clientX,
    clientY: event.at.clientY,
    screenX: event.at.screenX,
    screenY: event.at.screenY,
    // A move changes no button; lightweight-charts reads `button === 0`.
    button: event.type.endsWith("move") ? 0 : gesture.button,
    buttons: event.buttons,
    altKey: gesture.altKey,
    ctrlKey: gesture.ctrlKey,
    metaKey: gesture.metaKey,
    shiftKey: gesture.shiftKey,
  };
  target.dispatchEvent(
    event.kind === "pointer"
      ? new PointerEvent(event.type, {
          ...init,
          pointerId: gesture.pointerId,
          pointerType: gesture.pointerType,
          isPrimary: true,
        })
      : new MouseEvent(event.type, init),
  );
}

/** Frames the interactive chart gets to mount before the press is dropped. */
const MAX_HANDOFF_FRAMES = 90;
/** Frames after its canvas has a size, so the series data is in place. */
const SETTLE_FRAMES = 2;

/**
 * Wait for the interactive chart of `slot` to be mounted and painted, then
 * replay the press on the element under it. Returns a cancel function.
 */
export function handOffPaneGesture(slot: number, gesture: PaneGesture): () => void {
  let frame: number | null = null;
  let frames = 0;
  let settled = 0;
  let replaying = false;
  let releasedDuringReplay = false;
  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== gesture.pointerId || !event.isTrusted) return;
    if (replaying) {
      releasedDuringReplay = true;
      return;
    }
    // The release point ends the drag even when no move was reported.
    trackMove(event);
    gesture.released = true;
  };
  const trackMove = (event: PointerEvent) => {
    // Hand jitter on a click is not a drag (lightweight-charts uses 5 px too).
    const distance = Math.abs(event.clientX - gesture.clientX) +
      Math.abs(event.clientY - gesture.clientY);
    if (distance < 5 && gesture.moveTo === null) return;
    gesture.moveTo = {
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
    };
  };
  // A cancelled pointer reports no usable position (often 0,0): drop the
  // press instead of replaying a drag to the corner.
  const onCancel = (event: PointerEvent) => {
    if (event.pointerId !== gesture.pointerId || !event.isTrusted) return;
    if (replaying) releasedDuringReplay = true;
    else stop();
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== gesture.pointerId || !event.isTrusted) return;
    if (replaying || gesture.released) return;
    trackMove(event);
  };
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  window.addEventListener("pointermove", onMove, true);
  const stop = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("pointermove", onMove, true);
  };
  const replay = (target: Element) => {
    replaying = true;
    const steps = paneGestureSteps(gesture);
    let index = 0;
    const next = () => {
      frame = null;
      // The real button went up after the replayed press: the chart got that
      // release itself, so the rest of the recorded drag is stale.
      if (index > 0 && releasedDuringReplay) {
        stop();
        return;
      }
      for (const event of steps[index]!) dispatchPaneEvent(target, gesture, event);
      index += 1;
      if (index >= steps.length) {
        stop();
        return;
      }
      frame = requestAnimationFrame(next);
    };
    next();
  };
  const tick = () => {
    frame = null;
    frames += 1;
    const surface = document.querySelector(
      `[data-chart-slot="${slot}"] [data-active-chart-surface]`,
    );
    const canvas = surface?.querySelector("canvas");
    if (canvas && canvas.clientWidth > 0 && canvas.clientHeight > 0) settled += 1;
    if (surface && settled > SETTLE_FRAMES) {
      const target = document.elementFromPoint(gesture.clientX, gesture.clientY);
      if (target && surface.contains(target)) replay(target);
      else stop();
      return;
    }
    if (frames >= MAX_HANDOFF_FRAMES) {
      stop();
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return stop;
}
