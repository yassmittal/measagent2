/**
 * How many replies one key (an address) has streaming right now. A reply holds
 * an open connection and a model call for its whole length, so a rate per
 * minute alone would still let a burst pile up dozens of them.
 *
 * In memory, per api process: it guards this process's own connections, which
 * is what it is protecting.
 */
export class ConcurrentTurnLimit {
  private readonly activeTurns = new Map<string, number>();

  constructor(private readonly maxPerKey: number) {}

  /** A function that frees the slot, or null when the key already has its maximum. */
  tryAcquire(key: string): (() => void) | null {
    const active = this.activeTurns.get(key) ?? 0;
    if (active >= this.maxPerKey) return null;
    this.activeTurns.set(key, active + 1);

    let isReleased = false;
    return () => {
      // Safe to call twice, so every exit path can release without tracking
      // whether an earlier one already did.
      if (isReleased) return;
      isReleased = true;
      const remaining = (this.activeTurns.get(key) ?? 1) - 1;
      if (remaining <= 0) this.activeTurns.delete(key);
      else this.activeTurns.set(key, remaining);
    };
  }
}
