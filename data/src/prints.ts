// Picture fingerprints for cards whose printings share the same text
// (Riftbound runes), so the app can tell the printings apart by their art.
//
// A fingerprint is the average colour of a 6 x 8 grid over the whole card
// (3 x 3 samples per cell), stored as 144 integers: r,g,b per cell, row by
// row from the top-left. app/src/lib/print.ts computes the same grid from
// the camera; keep the two in step.

import jpeg from "jpeg-js";

export const GRID_W = 6;
export const GRID_H = 8;
const SAMPLES = 3;

/** Grid colours from an RGBA image. */
export function fingerprint(data: Uint8Array, width: number, height: number): number[] {
  const out: number[] = [];
  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const u = (gx + (sx + 0.5) / SAMPLES) / GRID_W;
          const v = (gy + (sy + 0.5) / SAMPLES) / GRID_H;
          const x = Math.min(width - 1, Math.floor(u * width));
          const y = Math.min(height - 1, Math.floor(v * height));
          const i = (y * width + x) * 4;
          r += data[i]; g += data[i + 1]; b += data[i + 2];
        }
      }
      const n = SAMPLES * SAMPLES;
      out.push(Math.round(r / n), Math.round(g / n), Math.round(b / n));
    }
  }
  return out;
}

export function fingerprintJpeg(buf: Uint8Array): number[] {
  const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  return fingerprint(img.data, img.width, img.height);
}

/** Which cards need print fingerprints: Riftbound runes. */
export function needsPrint(game: string, name: string): boolean {
  return game === "riftbound" && /\brune\b/i.test(name) && !/runeblade/i.test(name);
}
