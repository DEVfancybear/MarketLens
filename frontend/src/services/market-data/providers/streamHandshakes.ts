/**
 * Browsers open at most one WebSocket handshake per host at a time (RFC 6455
 * §4.1): every feed stream lives on the same API host, so on page load the
 * second feed's socket waits for the first one's handshake (~150 ms on
 * production) before its own starts. A feed that finds another handshake in
 * flight reads its cached quotes over REST meanwhile, through the HTTP/2
 * connection the page already holds, so its watchlist rows do not paint a
 * round trip later than the first feed's.
 */
export class StreamHandshakes<Socket> {
  private readonly pending = new Set<Socket>();

  /**
   * Records a socket whose handshake just started. Returns true when another
   * handshake to the API host was already in flight, so this one is queued.
   */
  begin(socket: Socket): boolean {
    const queued = this.pending.size > 0;
    this.pending.add(socket);
    return queued;
  }

  /** The socket opened, failed or was closed: its handshake is over. */
  end(socket: Socket): void {
    this.pending.delete(socket);
  }

  get size(): number {
    return this.pending.size;
  }
}
