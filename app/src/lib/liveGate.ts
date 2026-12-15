/**
 * Decides when a live camera read becomes a scanned card, like a handheld
 * scanner: a card is added once the same card reads confidently in two
 * frames in a row, and the same card is not added again until it has left
 * the frame (nothing readable for a moment) so you can scan a duplicate.
 */
export class LiveScanGate {
  private streakKey: string | null = null;
  private streak = 0;
  private lastAdded: string | null = null;
  private lastSeenAt = 0;

  constructor(private readonly needed = 2, private readonly clearAfterMs = 900) {}

  /**
   * key: what the frame shows (a card id, or a name when the printing is unclear), null for nothing.
   * Returns true when this read should be added as a new scan.
   */
  push(key: string | number | null, confident: boolean, now = Date.now(), needed = this.needed): boolean {
    if (key == null) {
      if (now - this.lastSeenAt > this.clearAfterMs) {
        this.lastAdded = null;
        this.streakKey = null;
        this.streak = 0;
      }
      return false;
    }
    this.lastSeenAt = now;
    if (!confident) return false;
    const k = String(key);
    if (k === this.streakKey) this.streak++;
    else {
      this.streakKey = k;
      this.streak = 1;
    }
    if (this.streak >= needed && k !== this.lastAdded) {
      this.lastAdded = k;
      return true;
    }
    return false;
  }

  /** Forget the last added card, e.g. after the user removes it from the tray. */
  reset() {
    this.streakKey = null;
    this.streak = 0;
    this.lastAdded = null;
  }
}
