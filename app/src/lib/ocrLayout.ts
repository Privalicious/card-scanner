import type { OcrLine } from "./match";

/** A recognized line with its box in camera-frame pixels. */
export interface RawLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The text's corners, clockwise from its top-left (when the recognizer gives them) */
  corners?: { x: number; y: number }[];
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
export function insideGuide(lines: RawLine[], frameW: number, frameH: number, orientation: string, guide: ViewGuide | null, slack = 1.08): RawLine[] {
  if (!guide || !lines.length || !frameW || !frameH) return lines;
  const { mask } = guideMask(lines, frameW, frameH, orientation, guide, slack);
  // Text only outside the frame (a keyboard, a box behind the card) is never the card's
  return lines.filter((_, i) => mask[i]);
}

export interface ViewBox { text: string; x: number; y: number; width: number; height: number; kept: boolean }

/**
 * Where each line lands on screen and whether it counts as inside the guide. Also used to
 * draw the boxes when "Show text read" is on, to check the mapping on a real phone.
 */
export function guideMask(lines: RawLine[], frameW: number, frameH: number, orientation: string, guide: ViewGuide, slack = 1.08): { mask: boolean[]; boxes: ViewBox[]; mode: string } {
  // Keep a line only when most of its box is inside the guide: in a binder the neighbouring
  // cards' text sits right at the guide's edges, so a line that straddles an edge is theirs.
  const gx0 = guide.x - (guide.width * (slack - 1)) / 2, gx1 = guide.x + guide.width + (guide.width * (slack - 1)) / 2;
  const gy0 = guide.y - (guide.height * (slack - 1)) / 2, gy1 = guide.y + guide.height + (guide.height * (slack - 1)) / 2;
  const place = (boxes: RawLine[], W: number, H: number) => {
    const scale = Math.max(guide.viewW / W, guide.viewH / H);
    const ox = (guide.viewW - W * scale) / 2;
    const oy = (guide.viewH - H * scale) / 2;
    return boxes.map((l) => {
      const x0 = l.x * scale + ox, x1 = (l.x + l.width) * scale + ox;
      const y0 = l.y * scale + oy, y1 = (l.y + l.height) * scale + oy;
      const w = Math.max(0, Math.min(x1, gx1) - Math.max(x0, gx0));
      const h = Math.max(0, Math.min(y1, gy1) - Math.max(y0, gy0));
      return { text: l.text, x: x0, y: y0, width: x1 - x0, height: y1 - y0, kept: w * h >= 0.75 * (x1 - x0) * (y1 - y0) };
    });
  };

  const tall = lines.filter((l) => l.height > l.width * 1.2).length;
  if (tall > lines.length / 2) {
    // Text boxes taller than wide: the recognizer gave the camera's own (unturned) coordinates.
    // Turn them a quarter turn each way and keep whichever puts more text inside the frame
    // (the card being scanned is in the frame); the frame's orientation breaks a tie.
    const cw = lines.map((l) => ({ ...l, x: frameH - (l.y + l.height), y: l.x, width: l.height, height: l.width }));
    const ccw = lines.map((l) => ({ ...l, x: l.y, y: frameW - (l.x + l.width), width: l.height, height: l.width }));
    const tries = (orientation === "left" ? [["cw", cw], ["ccw", ccw]] as const : [["ccw", ccw], ["cw", cw]] as const).map(([name, b]) => {
      const boxes = place(b as RawLine[], frameH, frameW);
      return { name, boxes, score: boxes.reduce((sum, v) => sum + (v.kept ? v.width * v.height : 0), 0) };
    });
    const best = tries[1].score > tries[0].score ? tries[1] : tries[0];
    return { mask: best.boxes.map((b) => b.kept), boxes: best.boxes, mode: `turned ${best.name}` };
  }
  const sideways = orientation === "left" || orientation === "right";
  const W = sideways ? frameH : frameW;
  const H = sideways ? frameW : frameH;
  const boxes = place(lines, W, H);
  return { mask: boxes.map((b) => b.kept), boxes, mode: "upright" };
}
