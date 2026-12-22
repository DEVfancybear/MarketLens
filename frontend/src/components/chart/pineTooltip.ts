/** The tooltip of a label or a table cell, and where that is in px. */
export interface PineTooltip {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface TooltipSource {
  hasTooltips(): boolean;
  tooltipAt(clientX: number, clientY: number): PineTooltip | null;
}

/** tradingview.com, measured 2026-12-22. */
const SHOW_DELAY_MS = 200;
const GAP = 8;

function sameTooltip(a: PineTooltip | null, b: PineTooltip | null): boolean {
  return a === b || (!!a && !!b && a.text === b.text &&
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

/**
 * Shows the tooltip of the label or cell under the pointer. It listens only
 * while a script on the chart has tooltips, and renders nothing in React: the
 * pointer moves on every frame.
 */
export class PineTooltipCard {
  private sources: readonly TooltipSource[] = [];
  private listening = false;
  private pointer: { x: number; y: number } | null = null;
  private frame = 0;
  private timer = 0;
  private shown: PineTooltip | null = null;
  private card: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement) {}

  /** The layers over which it looks, the topmost last. */
  setSources(sources: readonly TooltipSource[]): void {
    this.sources = sources.filter((source) => source.hasTooltips());
    const listening = this.sources.length > 0;
    if (listening === this.listening) return;
    this.listening = listening;
    if (listening) {
      this.root.addEventListener("pointermove", this.move, { passive: true });
      this.root.addEventListener("pointerleave", this.leave, { passive: true });
      this.root.addEventListener("pointerdown", this.leave, { passive: true });
    } else {
      this.root.removeEventListener("pointermove", this.move);
      this.root.removeEventListener("pointerleave", this.leave);
      this.root.removeEventListener("pointerdown", this.leave);
      this.leave();
    }
  }

  dispose(): void {
    this.setSources([]);
  }

  private readonly move = (event: PointerEvent) => {
    // Over a button or a legend the pointer is not on the chart.
    const onChart = event.buttons === 0 && event.target instanceof HTMLCanvasElement;
    this.pointer = onChart ? { x: event.clientX, y: event.clientY } : null;
    this.frame ||= requestAnimationFrame(this.look);
  };

  private readonly leave = () => {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pointer = null;
    this.hide();
  };

  private readonly look = () => {
    this.frame = 0;
    let next: PineTooltip | null = null;
    for (let index = this.sources.length - 1; this.pointer && !next && index >= 0; index -= 1) {
      next = this.sources[index].tooltipAt(this.pointer.x, this.pointer.y);
    }
    if (sameTooltip(next, this.shown)) return;
    this.hide();
    this.shown = next;
    if (next) this.timer = window.setTimeout(this.show, SHOW_DELAY_MS);
  };

  private hide(): void {
    window.clearTimeout(this.timer);
    this.card?.remove();
    this.card = null;
    this.shown = null;
  }

  /** Under what it belongs to, or above it where there is no room. */
  private readonly show = () => {
    const target = this.shown;
    if (!target) return;
    const card = document.createElement("div");
    card.className = "chart-pine-tooltip";
    card.setAttribute("role", "tooltip");
    card.textContent = target.text;
    this.root.append(card);
    this.card = card;
    const frame = this.root.getBoundingClientRect();
    const { width, height } = card.getBoundingClientRect();
    const left = target.x + target.width / 2 - width / 2 - frame.left;
    const below = target.y + target.height + GAP - frame.top;
    const top = below + height <= frame.height ? below : target.y - GAP - height - frame.top;
    card.style.left = `${Math.max(0, Math.min(left, frame.width - width))}px`;
    card.style.top = `${Math.max(0, top)}px`;
  };
}
