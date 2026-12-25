import type { CardRecord } from "./db";
import type { RawLine } from "./ocrLayout";

/**
 * What the scanner saw when it made a guess: every line the text reader returned, with
 * its position, and the frame and guide sizes. Enough to replay the frame filter and the
 * match in a test, so a scan that went wrong on the phone can be fixed and kept fixed.
 */
export interface ScanContext {
  mode: "live" | "binder";
  frameW: number;
  frameH: number;
  orientation: string;
  /** The card guide (live) or page guide (binder) on screen, in view points */
  guide: { x: number; y: number; width: number; height: number; viewW: number; viewH: number } | null;
  /** The tracked outline of the card (upright rectangle), when the text was read from it */
  card?: ScanContext["guide"];
  games: string[];
  pattern?: string;
  grid?: string;
  lines: RawLine[];
}

export interface CardRef {
  pid: number;
  game: string;
  name: string;
  set: string;
  number: string;
}

export interface ScanReport {
  v: 1;
  /** fixed: a scanned card was changed to another; removed: a scanned card was deleted;
   * picked: chosen from the "not sure" list; page: a binder page where pockets were changed */
  kind: "fixed" | "removed" | "picked" | "page";
  at: string;
  guessed?: CardRef | null;
  correct?: CardRef | null;
  /** The other cards it offered, best first */
  options?: CardRef[];
  pockets?: { guessed: CardRef | null; correct: CardRef | null }[];
  ctx: ScanContext | null;
}

export function cardRef(c: CardRecord | null | undefined): CardRef | null {
  if (!c) return null;
  return { pid: c.pid, game: c.game, name: c.name, set: c.setAbbr ?? "", number: c.number ?? "" };
}

/** Rounds positions so a report stays small (whole points are plenty to replay). */
export function compactLines(lines: RawLine[]): RawLine[] {
  const r = (n: number) => Math.round(n);
  return lines.map((l) => ({
    text: l.text,
    x: r(l.x),
    y: r(l.y),
    width: r(l.width),
    height: r(l.height),
    ...(l.corners ? { corners: l.corners.map((p) => ({ x: r(p.x), y: r(p.y) })) } : {}),
  }));
}

/** The file shared from Settings: every report, plus enough about the app to know which build made them. */
export function reportFile(reports: { at: string; data: unknown }[], appVersion: string) {
  return { kind: "card-scanner-scan-reports", appVersion, made: new Date().toISOString(), count: reports.length, reports: reports.map((r) => r.data) };
}
