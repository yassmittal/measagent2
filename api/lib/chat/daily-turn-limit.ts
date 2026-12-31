/**
 * Turns per key (an address) per UTC day, counted in memory.
 *
 * Not `@fastify/rate-limit`: that plugin applies only the first limiter a
 * request meets, so a second window on the same route is silently skipped,
 * and the per-minute burst limit already holds that place.
 *
 * In memory rather than in MongoDB so visitors' addresses are never stored. The
 * price is that a restart starts the day's counts over, which the per-account
 * and service-wide budgets (both in MongoDB) do not.
 */
export class DailyTurnLimit {
  private day = '';
  private readonly turnsToday = new Map<string, number>();

  constructor(private readonly maxPerKey: number) {}

  /** Count one turn for the key; false once it already has its maximum today. */
  tryCount(key: string, now: Date): boolean {
    const today = now.toISOString().slice(0, 10);
    if (today !== this.day) {
      // A new day: yesterday's counts are no use, and dropping them keeps the
      // map from growing with every address ever seen.
      this.day = today;
      this.turnsToday.clear();
    }

    const turns = this.turnsToday.get(key) ?? 0;
    if (turns >= this.maxPerKey) return false;
    this.turnsToday.set(key, turns + 1);
    return true;
  }
}
