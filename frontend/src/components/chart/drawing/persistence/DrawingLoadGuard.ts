export interface DrawingLoadToken {
  symbol: string;
  generation: number;
}

/**
 * Rejects a response superseded by a newer request for the same symbol. Charts
 * of several symbols load at once, so one symbol never cancels another.
 */
export class DrawingLoadGuard {
  private generation = 0;
  private readonly latest = new Map<string, number>();

  begin(symbol: string): DrawingLoadToken {
    const generation = ++this.generation;
    this.latest.set(symbol, generation);
    return { symbol, generation };
  }

  isCurrent(token: DrawingLoadToken): boolean {
    return this.latest.get(token.symbol) === token.generation;
  }

  /** Drops every request in flight (the account signed out). */
  cancel(): void {
    this.latest.clear();
  }
}
