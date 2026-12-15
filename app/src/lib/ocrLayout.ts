import type { OcrLine } from "./match";

/** A recognized line with its box in camera-frame pixels. */
export interface RawLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Lays the recognized lines out top-to-bottom on the card. Camera frames can
 * arrive rotated relative to the card, so this returns every plausible
 * reading direction (along y or x, either way round) and the caller keeps
 * whichever gives the best match. Positions are relative to the span of text
 * (first line = 0, last line = 1), since the frame shows more than the card.
 */
export function layouts(raw: RawLine[]): OcrLine[][] {
  const lines = raw.filter((l) => l.text.trim() && l.width > 0 && l.height > 0);
  if (!lines.length) return [];
  // Text lines are wider than tall; if most boxes are taller than wide, the frame is turned 90°.
  const tall = lines.filter((l) => l.height > l.width * 1.2).length;
  const sideways = tall > lines.length / 2;

  const along = (pos: (l: RawLine) => number, size: (l: RawLine) => number, flip: boolean): OcrLine[] => {
    const lo = Math.min(...lines.map(pos));
    const hi = Math.max(...lines.map((l) => pos(l) + size(l)));
    const span = Math.max(1, hi - lo);
    return lines.map((l) => {
      const mid = (pos(l) + size(l) / 2 - lo) / span;
      return { text: l.text, y: flip ? 1 - mid : mid, h: size(l) / span };
    });
  };

  return sideways
    ? [along((l) => l.x, (l) => l.width, false), along((l) => l.x, (l) => l.width, true)]
    : [along((l) => l.y, (l) => l.height, false), along((l) => l.y, (l) => l.height, true)];
}
