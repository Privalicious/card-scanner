// Finds the card's outline in a camera frame, so the on-screen box can follow the card
// and text and art are read from the card itself rather than from wherever the guide is.
//
// A coarse colour picture of the area around the guide is searched for the card-shaped
// rectangle (63 x 88) whose four sides best line up with edges in the picture. Everything
// marked "worklet" runs on the camera thread, without a JIT: keep it cheap.
import { bufferTurn, samplePatch, type GuideRect, type Orientation } from "./print";

/** The searched area is the guide's width times AREA_W and its height times AREA_H. */
export const AREA_W = 1.5;
export const AREA_H = 1.3;
/** Picture cells across the guide's width. */
export const CELLS = 28;
export const TRACK_COLS = 42; // CELLS * AREA_W
export const TRACK_ROWS = 51; // CELLS * AREA_H * 88 / 63

/** Height of a card for a width of 1. */
export const CARD_RATIO = 88 / 63;
/** Smallest score (0 to 1) that counts as a card. Set from screenshots of real scans. */
export const MIN_SCORE = 0.55;

/** A card outline: centre, width, and turn in radians (clockwise). Height follows from the card's shape. */
export interface CardBox { cx: number; cy: number; width: number; angle: number; score: number }

/** The colour picture `findCard` searches. */
export function sampleArea(
  pixels: Uint8Array, frameW: number, frameH: number, bytesPerRow: number,
  orientation: Orientation, mirrored: boolean, guide: GuideRect,
): number[] {
  "worklet";
  const turn = bufferTurn(frameW, frameH, orientation, guide.viewW, guide.viewH);
  return samplePatch(pixels, frameW, frameH, bytesPerRow, turn, mirrored, {
    cx: guide.x + guide.width / 2, cy: guide.y + guide.height / 2,
    width: guide.width * AREA_W, height: guide.height * AREA_H, viewW: guide.viewW, viewH: guide.viewH,
  }, TRACK_COLS, TRACK_ROWS, 2);
}

/** Card outlines standing at one angle, best first: the best score, and a slightly bigger one if it is nearly as good. */
function findAtAngle(rgb: ArrayLike<number>, angle: number): CardBox | null {
  "worklet";
  const C = TRACK_COLS, R = TRACK_ROWS;
  const hx = C / 2, hy = R / 2;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  // The picture turned so that a card at this angle stands straight
  let img = rgb;
  if (angle !== 0) {
    const turned = new Float32Array(C * R * 3);
    for (let y = 0; y < R; y++) {
      for (let x = 0; x < C; x++) {
        const u = x + 0.5 - hx, v = y + 0.5 - hy;
        const fx = Math.min(C - 1.001, Math.max(0, u * cos - v * sin + hx - 0.5));
        const fy = Math.min(R - 1.001, Math.max(0, u * sin + v * cos + hy - 0.5));
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const ax = fx - x0, ay = fy - y0;
        const a = (1 - ax) * (1 - ay), b = ax * (1 - ay), c = (1 - ax) * ay, d = ax * ay;
        const i = (y0 * C + x0) * 3, o = (y * C + x) * 3, j = i + C * 3;
        turned[o] = rgb[i] * a + rgb[i + 3] * b + rgb[j] * c + rgb[j + 3] * d;
        turned[o + 1] = rgb[i + 1] * a + rgb[i + 4] * b + rgb[j + 1] * c + rgb[j + 4] * d;
        turned[o + 2] = rgb[i + 2] * a + rgb[i + 5] * b + rgb[j + 2] * c + rgb[j + 5] * d;
      }
    }
    img = turned;
  }
  // Running sums of edge strength: `down` the columns for upright edges, `along` the rows for level ones.
  // Strength levels off, so a long faint edge (a black card on a dark table) beats a short sharp one.
  const S = C * 3;
  const down = new Float32Array(C * (R + 1));
  const along = new Float32Array((C + 1) * R);
  for (let y = 0; y < R; y++) {
    for (let x = 0; x < C; x++) {
      const o = (y * C + x) * 3;
      const r = img[o], g = img[o + 1], b = img[o + 2];
      const gx = x > 0 ? Math.max(Math.abs(r - img[o - 3]), Math.abs(g - img[o - 2]), Math.abs(b - img[o - 1])) : 0;
      const gy = y > 0 ? Math.max(Math.abs(r - img[o - S]), Math.abs(g - img[o + 1 - S]), Math.abs(b - img[o + 2 - S])) : 0;
      down[(y + 1) * C + x] = down[y * C + x] + gx / (gx + 10);
      along[y * (C + 1) + x + 1] = along[y * (C + 1) + x] + gy / (gy + 10);
    }
  }
  let bx = 0, by = 0, bw = 0, bh = 0, bs = 0;
  let near: number[] = []; // x, y, w, h, score of outlines within reach of the best
  for (let w = Math.round(CELLS * 0.6); w <= CELLS * 1.2; w++) {
    const h = Math.round(w * CARD_RATIO);
    const cut = Math.round(w * 0.08); // the corners are rounded: the ends of each side don't count
    const lh = h - 2 * cut, lw = w - 2 * cut;
    for (let y0 = 1; y0 + h < R; y0++) {
      const y1 = y0 + h;
      const top = (y0 + cut) * C, bottom = (y1 - cut) * C;
      const rowT = y0 * (C + 1), rowB = y1 * (C + 1);
      for (let x0 = 1; x0 + w < C; x0++) {
        const x1 = x0 + w;
        // Skip as soon as one side is too faint to reach the best so far
        const l = (down[bottom + x0] - down[top + x0]) / lh;
        if (l < 0.25) continue;
        const r = (down[bottom + x1] - down[top + x1]) / lh;
        if (r < 0.25) continue;
        const xa = x0 + cut, xb = x1 - cut;
        const t = (along[rowT + xb] - along[rowT + xa]) / lw;
        const b = (along[rowB + xb] - along[rowB + xa]) / lw;
        const s = (l + r + t + b) / 8 + Math.min(l, r, t, b) / 2;
        if (s < MIN_SCORE || s < bs * 0.88) continue;
        if (s > bs) { bx = x0; by = y0; bw = w; bh = h; bs = s; }
        near.push(x0, y0, w, h, s);
      }
    }
  }
  if (!bw) return null;
  // The printed frame inside the border can be sharper than the card's own edge:
  // a slightly bigger outline around it that is nearly as good is the card
  let px = bx, py = by, pw = bw, ph = bh;
  for (let i = 0; i < near.length; i += 5) {
    const x = near[i], y = near[i + 1], w = near[i + 2], h = near[i + 3];
    if (near[i + 4] >= bs * 0.88 && w > pw && w <= bw * 1.12
      && Math.abs(x + w / 2 - bx - bw / 2) < w * 0.05 && Math.abs(y + h / 2 - by - bh / 2) < h * 0.05) {
      px = x; py = y; pw = w; ph = h;
    }
  }
  const u = px + pw / 2 - hx, v = py + ph / 2 - hy;
  return { cx: u * cos - v * sin, cy: u * sin + v * cos, width: pw, angle, score: bs };
}

/**
 * The card in a picture from `sampleArea`, in cells from the picture's centre; null if
 * nothing card-shaped stands out. `lastAngle`: how the card stood in the last frame, which
 * narrows the search; null searches every angle up to about 12 degrees either way.
 */
export function findCard(rgb: ArrayLike<number>, lastAngle: number | null = null): CardBox | null {
  "worklet";
  const STEP = 0.07; // 4 degrees
  let best: CardBox | null = null;
  for (const k of lastAngle == null ? [0, -1, 1, -2, 2, -3, 3] : [0, -1, 1]) {
    const angle = (lastAngle ?? 0) + k * STEP;
    if (Math.abs(angle) > 0.25) continue;
    const f = findAtAngle(rgb, Math.abs(angle) < 0.01 ? 0 : angle);
    // Another angle has to be clearly better, so the box doesn't rock between two
    if (f && (!best || f.score > best.score + 0.02)) best = f;
  }
  return best;
}

/** A box in picture cells as a box on screen, in view points. */
export function toView(b: CardBox, guide: GuideRect): CardBox {
  "worklet";
  const cell = guide.width / CELLS;
  return { ...b, cx: guide.x + guide.width / 2 + b.cx * cell, cy: guide.y + guide.height / 2 + b.cy * cell, width: b.width * cell };
}

/** The upright rectangle a tracked card fills, in the guide's form; for reading text and art from the card. */
export function boxRect(b: CardBox, guide: GuideRect): GuideRect {
  const height = b.width * CARD_RATIO;
  return { ...guide, x: b.cx - b.width / 2, y: b.cy - height / 2, width: b.width, height };
}

/** How long the box stays after the card was last seen, so one blurred frame doesn't make it blink. */
const HOLD_MS = 450;
/** Moves smaller than this (view points) are noise: the box stays put. */
const STILL = 2.5;

/** Follows the card from frame to frame: steadies the outline and rides out frames where it wasn't found. */
export class CardTracker {
  box: CardBox | null = null;
  private seenAt = 0;
  private hits = 0;

  /** Takes what a frame showed (view points) and returns the outline to draw, or null when there is no card. */
  push(found: CardBox | null, now = Date.now()): CardBox | null {
    if (!found) {
      if (now - this.seenAt > HOLD_MS) this.reset();
      return this.box;
    }
    const fresh = now - this.seenAt > HOLD_MS;
    this.seenAt = now;
    this.hits = fresh ? 1 : this.hits + 1;
    // Two sightings before the box shows: a passing hand or table edge seldom looks like a card twice
    if (this.hits < 2) return this.box;
    const b = this.box;
    if (!b) return (this.box = found);
    const moved = Math.max(Math.abs(found.cx - b.cx), Math.abs(found.cy - b.cy), Math.abs(found.width - b.width));
    if (moved < STILL && Math.abs(found.angle - b.angle) < 0.03) return b;
    // Follow a real move at once; ease small ones in
    const k = moved > b.width * 0.15 ? 1 : 0.5;
    const mix = (from: number, to: number) => from + (to - from) * k;
    return (this.box = {
      cx: mix(b.cx, found.cx), cy: mix(b.cy, found.cy), width: mix(b.width, found.width),
      angle: mix(b.angle, found.angle), score: found.score,
    });
  }

  reset() {
    this.box = null;
    this.hits = 0;
  }
}
