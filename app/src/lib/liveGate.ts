/**
 * Decides when a live camera read becomes a scanned card, like a handheld
 * scanner: a card is added once the same card reads confidently in two
 * frames in a row, and the same card is not added again until it has left
 * the frame (nothing readable for a moment) so you can scan a duplicate.
 */
export class LiveScanGate {
  private streakPid: number | null = null;
  private streak = 0;
  private lastAdded: number | null = null;
  private lastSeenAt = 0;

  constructor(private readonly needed = 2, private readonly clearAfterMs = 900) {}

  /** Returns true when this read should be added as a new scan. */
  push(pid: number | null, confident: boolean, now = Date.now()): boolean {
    if (pid == null) {
      if (now - this.lastSeenAt > this.clearAfterMs) {
        this.lastAdded = null;
        this.streakPid = null;
        this.streak = 0;
      }
      return false;
    }
    this.lastSeenAt = now;
    if (!confident) return false;
    if (pid === this.streakPid) this.streak++;
    else {
      this.streakPid = pid;
      this.streak = 1;
    }
    if (this.streak >= this.needed && pid !== this.lastAdded) {
      this.lastAdded = pid;
      return true;
    }
    return false;
  }

  /** Forget the last added card, e.g. after the user removes it from the tray. */
  reset() {
    this.streakPid = null;
    this.streak = 0;
    this.lastAdded = null;
  }
}
