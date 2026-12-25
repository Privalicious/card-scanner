// Tells printings with the same text apart by their art (Riftbound runes).
//
// The camera side grabs a small colour thumbnail of the card guide
// (`sampleThumbs`, runs in the frame worklet). The JS side turns it into the
// same 6 x 8 colour grid that data/src/prints.ts stores for every print, under
// a few small shifts and zooms to allow for a card held a little off the
// guide, and picks the closest print. Keep GRID_W, GRID_H and SAMPLES in step
// with data/src/prints.ts.

export const GRID_W = 6;
export const GRID_H = 8;
const SAMPLES = 3;

/** Thumbnail size; it covers the guide plus a margin of (EXPAND - 1) / 2 on each side. */
export const THUMB_W = 24;
export const THUMB_H = 32;
export const EXPAND = 1.2;

/** The card guide on screen, in the camera view's own coordinates. */
export interface GuideRect { x: number; y: number; width: number; height: number; viewW: number; viewH: number }

export type Orientation = "up" | "right" | "down" | "left";

/** A patch of the screen to sample from a camera frame: its centre and size, and how far it is turned (radians, clockwise). */
export interface ViewPatch { cx: number; cy: number; width: number; height: number; angle?: number; viewW: number; viewH: number }

/**
 * Quarter turns clockwise the frame's pixels are from upright on screen. The frame's own
 * orientation flag can be wrong (it says "up" for a landscape buffer when the phone is held
 * flat over a table), so a landscape frame in a portrait view always counts as sideways; and
 * Android back cameras lie the "left" way unless the frame says "right".
 */
export function bufferTurn(frameW: number, frameH: number, orientation: string, viewW: number, viewH: number): number {
  "worklet";
  const sideways = frameW !== frameH && viewW !== viewH ? frameW > frameH !== viewW > viewH : orientation === "left" || orientation === "right";
  if (sideways) return orientation === "right" ? 1 : 3;
  return orientation === "down" ? 2 : 0;
}

/**
 * RGB samples (cols x rows x 3) of a patch of the screen. The view shows the frame scaled to
 * cover it, centred. `turn`: quarter turns clockwise the buffer is from upright. Each sample
 * averages `taps` x `taps` points spread over its cell.
 */
export function samplePatch(
  pixels: Uint8Array, frameW: number, frameH: number, bytesPerRow: number,
  turn: number, mirrored: boolean, patch: ViewPatch, cols: number, rows: number, taps = 3,
): number[] {
  "worklet";
  const sideways = turn === 1 || turn === 3;
  const W = sideways ? frameH : frameW; // upright image size
  const H = sideways ? frameW : frameH;
  const scale = Math.max(patch.viewW / W, patch.viewH / H);
  const ox = (patch.viewW - W * scale) / 2;
  const oy = (patch.viewH - H * scale) / 2;
  const cos = Math.cos(patch.angle ?? 0), sin = Math.sin(patch.angle ?? 0);
  const step = Math.max(1, Math.round((patch.width / cols / scale) / taps));
  const lo = -Math.floor(taps / 2), hi = lo + taps, n = taps * taps;
  const out: number[] = [];
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const du = ((tx + 0.5) / cols - 0.5) * patch.width;
      const dv = ((ty + 0.5) / rows - 0.5) * patch.height;
      let ux = Math.round((patch.cx + du * cos - dv * sin - ox) / scale);
      const uy = Math.round((patch.cy + du * sin + dv * cos - oy) / scale);
      if (mirrored) ux = W - 1 - ux;
      let r = 0, g = 0, b = 0;
      for (let dy = lo; dy < hi; dy++) {
        for (let dx = lo; dx < hi; dx++) {
          const px = Math.min(W - 1, Math.max(0, ux + dx * step));
          const py = Math.min(H - 1, Math.max(0, uy + dy * step));
          // Upright point to buffer point for a buffer turned `turn` quarter turns clockwise
          let bx = px, by = py;
          if (turn === 1) { bx = H - 1 - py; by = px; }
          else if (turn === 2) { bx = W - 1 - px; by = H - 1 - py; }
          else if (turn === 3) { bx = py; by = W - 1 - px; }
          const i = by * bytesPerRow + bx * 4;
          r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2];
        }
      }
      out.push(Math.round(r / n), Math.round(g / n), Math.round(b / n));
    }
  }
  return out;
}

/**
 * An RGB thumbnail (THUMB_W x THUMB_H x 3) of the guide, or of the card when its outline is
 * known (`angle`: how far it is turned).
 */
export function sampleThumbs(
  pixels: Uint8Array,
  frameW: number,
  frameH: number,
  bytesPerRow: number,
  orientation: Orientation,
  mirrored: boolean,
  guide: GuideRect,
  angle = 0,
): number[] {
  "worklet";
  const patch = {
    cx: guide.x + guide.width / 2, cy: guide.y + guide.height / 2,
    width: guide.width * EXPAND, height: guide.height * EXPAND, angle, viewW: guide.viewW, viewH: guide.viewH,
  };
  const turn = bufferTurn(frameW, frameH, orientation, guide.viewW, guide.viewH);
  return samplePatch(pixels, frameW, frameH, bytesPerRow, turn, mirrored, patch, THUMB_W, THUMB_H);
}

/** Grid colours from an RGBA image; the same grid as data/src/prints.ts. */
export function fingerprint(data: ArrayLike<number>, width: number, height: number): number[] {
  return gridFrom((u, v, c) => {
    const x = Math.min(width - 1, Math.floor(u * width));
    const y = Math.min(height - 1, Math.floor(v * height));
    return data[(y * width + x) * 4 + c];
  });
}

function gridFrom(at: (u: number, v: number, c: number) => number): number[] {
  const out: number[] = [];
  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let sy = 0; sy < SAMPLES; sy++) {
          for (let sx = 0; sx < SAMPLES; sx++) {
            sum += at((gx + (sx + 0.5) / SAMPLES) / GRID_W, (gy + (sy + 0.5) / SAMPLES) / GRID_H, c);
          }
        }
        out.push(sum / (SAMPLES * SAMPLES));
      }
    }
  }
  return out;
}

/** Per-channel mean 0, spread 1: ignores lighting and white balance. */
export function normalizeFp(fp: ArrayLike<number>): Float32Array {
  const out = new Float32Array(fp.length);
  for (let c = 0; c < 3; c++) {
    let mean = 0, n = 0;
    for (let i = c; i < fp.length; i += 3) { mean += fp[i]; n++; }
    mean /= n;
    let v = 0;
    for (let i = c; i < fp.length; i += 3) v += (fp[i] - mean) ** 2;
    const sd = Math.sqrt(v / n) || 1;
    for (let i = c; i < fp.length; i += 3) out[i] = (fp[i] - mean) / sd;
  }
  return out;
}

export function distance(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s / a.length);
}

const ZOOMS = [0.78, 1 / EXPAND, 0.89];
const SHIFTS = [-0.035, 0, 0.035];

/**
 * Fingerprints of the camera view: each thumbnail, as is and turned upside
 * down, at a few zooms and shifts inside the margin around the guide.
 */
export function cameraFingerprints(thumbs: ArrayLike<number>): Float32Array[] {
  const per = THUMB_W * THUMB_H * 3;
  const out: Float32Array[] = [];
  for (let t = 0; t * per < thumbs.length; t++) {
    const base = t * per;
    const px = (x: number, y: number, c: number) => {
      const xi = Math.min(THUMB_W - 1, Math.max(0, x));
      const yi = Math.min(THUMB_H - 1, Math.max(0, y));
      return thumbs[base + (yi * THUMB_W + xi) * 3 + c];
    };
    // Bilinear sample at thumbnail coordinates (pixel centres at +0.5)
    const sample = (fx: number, fy: number, c: number) => {
      const x = fx - 0.5, y = fy - 0.5;
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const ax = x - x0, ay = y - y0;
      return (
        px(x0, y0, c) * (1 - ax) * (1 - ay) + px(x0 + 1, y0, c) * ax * (1 - ay) +
        px(x0, y0 + 1, c) * (1 - ax) * ay + px(x0 + 1, y0 + 1, c) * ax * ay
      );
    };
    for (const flip of [false, true]) {
      for (const z of ZOOMS) {
        for (const sx of SHIFTS) {
          for (const sy of SHIFTS) {
            const fp = gridFrom((u, v, c) => {
              if (flip) { u = 1 - u; v = 1 - v; }
              return sample((0.5 + sx + (u - 0.5) * z) * THUMB_W, (0.5 + sy + (v - 0.5) * z) * THUMB_H, c);
            });
            out.push(normalizeFp(fp));
          }
        }
      }
    }
  }
  return out;
}

export interface PrintRef<T> { item: T; fp: Float32Array }
export interface PrintMatch<T> { item: T; distance: number }

/** Every reference print, closest to the camera view first. */
export function rankPrints<T>(camera: Float32Array[], refs: PrintRef<T>[]): PrintMatch<T>[] {
  return refs
    .map((r) => ({ item: r.item, distance: Math.min(...camera.map((c) => distance(c, r.fp))) }))
    .sort((a, b) => a.distance - b.distance);
}

/** Two prints closer than this are the same art (reprints). */
export const SAME_ART = 0.15;
/** The closest print must be at least this close to count at all. */
export const MAX_DISTANCE = 0.75;
/** ...and this much closer than any print with different art to be trusted. */
export const MIN_MARGIN = 0.13;

export interface PrintPick<T> {
  /** Closest print, or null if nothing is close enough */
  best: T | null;
  /** Prints with the same art as the closest (reprints in other sets), closest first */
  sameArt: T[];
  /** The art is clearly the closest one */
  confident: boolean;
  ranked: PrintMatch<T>[];
}

export function pickPrint<T>(camera: Float32Array[], refs: PrintRef<T>[]): PrintPick<T> {
  const ranked = rankPrints(camera, refs);
  if (!ranked.length || ranked[0].distance > MAX_DISTANCE) return { best: null, sameArt: [], confident: false, ranked };
  const bestRef = refs.find((r) => r.item === ranked[0].item)!;
  const sameArt = refs.filter((r) => distance(r.fp, bestRef.fp) < SAME_ART).map((r) => r.item);
  const rival = ranked.find((m) => !sameArt.includes(m.item));
  const confident = !rival || rival.distance - ranked[0].distance >= MIN_MARGIN;
  const order = new Map(ranked.map((m, i) => [m.item, i]));
  sameArt.sort((a, b) => order.get(a)! - order.get(b)!);
  return { best: ranked[0].item, sameArt, confident, ranked };
}

/** How much closer the best print is than the nearest print with different art (Infinity if none). */
export function artMargin<T>(pick: PrintPick<T>): number {
  const rival = pick.ranked.find((m) => !pick.sameArt.includes(m.item));
  return rival && pick.ranked.length ? rival.distance - pick.ranked[0].distance : Infinity;
}

/** Cards whose printings share their text, so only the art tells them apart. */
export function needsPrint(game: string, name: string): boolean {
  return game === "riftbound" && /\brune\b/i.test(name) && !/runeblade/i.test(name);
}

/**
 * Average brightness (0-255) of the middle of a camera frame, from a sparse 24 x 16 grid
 * of RGBA pixels. Auto-exposure brightens dim scenes, so a low value means the camera
 * has run out of exposure and text will read badly.
 */
export function frameLuma(pixels: Uint8Array, frameW: number, frameH: number, bytesPerRow: number): number {
  "worklet";
  let sum = 0;
  let n = 0;
  for (let gy = 0; gy < 16; gy++) {
    const y = Math.floor(frameH * (0.2 + (0.6 * (gy + 0.5)) / 16));
    for (let gx = 0; gx < 24; gx++) {
      const x = Math.floor(frameW * (0.2 + (0.6 * (gx + 0.5)) / 24));
      const i = y * bytesPerRow + x * 4;
      if (i + 2 >= pixels.length) continue;
      sum += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
      n++;
    }
  }
  return n ? sum / n : 255;
}

/** Low light comes on below `on` and goes off above `off`, so the warning doesn't flicker. */
export function lowLightNext(wasLow: boolean, recent: number[], on = 48, off = 64): boolean {
  if (recent.length < 3) return wasLow;
  const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
  return wasLow ? avg < off : avg < on;
}
