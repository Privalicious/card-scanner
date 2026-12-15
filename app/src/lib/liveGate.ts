export interface GateOptions {
  /** Matching reads needed in a row before a card is added */
  needed: number;
  /** How long the frame must show no card before the same card can be added again */
  clearAfterMs: number;
  /** Quiet time after any add, so you can swap cards without the old one re-reading */
  cooldownMs: number;
  /** The same read must hold this long (from its first frame) before it is added, so a half-swapped frame showing two cards can't be */
  steadyMs: number;
}

/**
 * Decides when a live camera read becomes a scanned card, like a handheld scanner:
 * - a card is added once it reads the same way enough times in a row;
 * - after any add there is a short cooldown while you swap cards;
 * - duplicate hold: the same card (by name, whatever printing it reads as) is not
 *   added again until the frame has been empty for a moment, so holding one card
 *   never adds copies. To scan a real second copy, take the card out and back in.
 */
export class LiveScanGate {
  private streakKey: string | null = null;
  private streak = 0;
  private streakAt = 0;
  private lastAddedFamily: string | null = null;
  private lastSeenAt = 0;
  private cooldownUntil = 0;
  private readonly o: GateOptions;

  constructor(options: Partial<GateOptions> = {}) {
    this.o = { needed: 2, clearAfterMs: 1200, cooldownMs: 1500, steadyMs: 0, ...options };
  }

  /**
   * key: the exact read (card id, or name when the printing is unclear); null when no card is in view.
   * family: the card's name, used for the duplicate hold (defaults to key).
   * Returns true when this read should be added as a new scan.
   */
  push(
    key: string | number | null,
    confident: boolean,
    now = Date.now(),
    needed = this.o.needed,
    family: string = String(key),
  ): boolean {
    if (key == null) {
      if (now - this.lastSeenAt > this.o.clearAfterMs) {
        this.lastAddedFamily = null; // the card left the frame: a duplicate may be scanned now
        this.streakKey = null;
        this.streak = 0;
      }
      return false;
    }
    this.lastSeenAt = now;
    if (now < this.cooldownUntil) return false;
    if (!confident) {
      this.streakKey = null;
      this.streak = 0;
      return false;
    }
    const k = String(key);
    if (k === this.streakKey) this.streak++;
    else {
      this.streakKey = k;
      this.streak = 1;
      this.streakAt = now;
    }
    if (this.streak >= needed && now - this.streakAt >= this.o.steadyMs && family !== this.lastAddedFamily) {
      this.markAdded(family, now);
      return true;
    }
    return false;
  }

  /** Change the quiet time after each add. */
  setCooldown(ms: number) {
    this.o.cooldownMs = ms;
  }

  /** Record an add made by hand (e.g. picked from the "which card" panel). */
  markAdded(family: string, now = Date.now()) {
    this.lastAddedFamily = family;
    this.cooldownUntil = now + this.o.cooldownMs;
    this.streakKey = null;
    this.streak = 0;
  }

  /** In cooldown or holding a just-added card: callers can skip work. */
  isQuiet(now = Date.now()) {
    return now < this.cooldownUntil;
  }

  /** Forget the last added card, e.g. after the list is cleared. */
  reset() {
    this.streakKey = null;
    this.streak = 0;
    this.lastAddedFamily = null;
    this.cooldownUntil = 0;
  }
}
