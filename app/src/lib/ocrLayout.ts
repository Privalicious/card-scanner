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

/** Where the on-screen guide sits; the camera frame is shown scaled to cover the view, centred. */
export interface ViewGuide { x: number; y: number; width: number; height: number; viewW: number; viewH: number }

/**
 * Keeps the lines that sit inside the on-screen card guide (with some slack), so text
 * around the card (a keyboard, a box, another card) doesn't confuse the reading.
 * Falls back to every line when the frame looks turned or too little is left inside.
 */
export function insideGuide(lines: RawLine[], frameW: number, frameH: number, orientation: string, guide: ViewGuide | null, slack = 1.25): RawLine[] {
  if (!guide || !lines.length || !frameW || !frameH) return lines;
  // Text boxes taller than wide: the coordinates aren't upright, so the mapping below wouldn't hold
  const tall = lines.filter((l) => l.height > l.width * 1.2).length;
  if (tall > lines.length / 2) return lines;
  const sideways = orientation === "left" || orientation === "right";
  const W = sideways ? frameH : frameW;
  const H = sideways ? frameW : frameH;
  const scale = Math.max(guide.viewW / W, guide.viewH / H);
  const ox = (guide.viewW - W * scale) / 2;
  const oy = (guide.viewH - H * scale) / 2;
  const cx = guide.x + guide.width / 2, cy = guide.y + guide.height / 2;
  const hw = (guide.width * slack) / 2, hh = (guide.height * slack) / 2;
  const keep = lines.filter((l) => {
    const vx = (l.x + l.width / 2) * scale + ox;
    const vy = (l.y + l.height / 2) * scale + oy;
    return Math.abs(vx - cx) <= hw && Math.abs(vy - cy) <= hh;
  });
  // Text only outside the frame (a keyboard, a box behind the card) is never the card's
  return keep;
}
