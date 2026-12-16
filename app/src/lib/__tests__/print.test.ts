import { cameraFingerprints, fingerprint, needsPrint, normalizeFp, pickPrint, sampleThumbs, type GuideRect } from "../print";

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** A made-up card picture: random coloured blocks, RGBA. */
function fakeArt(w = 72, h = 100) {
  const blocks = Array.from({ length: 5 * 7 }, () => [rnd() * 255, rnd() * 255, rnd() * 255]);
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const b = blocks[Math.floor((y / h) * 7) * 5 + Math.floor((x / w) * 5)];
      data.set([b[0], b[1], b[2], 255], (y * w + x) * 4);
    }
  return { data, w, h };
}

const viewW = 400, viewH = 900;
const guide: GuideRect = { x: 50, y: 150, width: 300, height: 419, viewW, viewH };

/**
 * A camera buffer (1920 x 1080, turned a quarter turn as on a portrait phone)
 * showing `art` inside the guide, slightly off-centre, dimmer and tinted.
 */
function cameraFrame(art: ReturnType<typeof fakeArt>, turn: 1 | 3, upsideDown = false) {
  const W = 1080, H = 1920, fw = 1920, fh = 1080;
  const scale = Math.max(viewW / W, viewH / H), ox = (viewW - W * scale) / 2, oy = (viewH - H * scale) / 2;
  const cw = (guide.width / scale) * 0.97, ch = (guide.height / scale) * 0.97;
  const cx = (guide.x + guide.width / 2 - ox) / scale + 12, cy = (guide.y + guide.height / 2 - oy) / scale - 10;
  const buf = new Uint8Array(fw * fh * 4).fill(40);
  for (let py = 0; py < H; py += 1)
    for (let px = 0; px < W; px += 1) {
      let u = (px - cx) / cw + 0.5, v = (py - cy) / ch + 0.5;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      if (upsideDown) { u = 1 - u; v = 1 - v; }
      const i = (Math.floor(v * art.h) * art.w + Math.floor(u * art.w)) * 4;
      const [bx, by] = turn === 1 ? [H - 1 - py, px] : [py, W - 1 - px];
      const j = (by * fw + bx) * 4;
      buf[j] = art.data[i] * 0.7 + 10;
      buf[j + 1] = art.data[i + 1] * 0.8;
      buf[j + 2] = art.data[i + 2] * 0.6 + 20;
    }
  return { buf, fw, fh, bpr: fw * 4 };
}

describe("print matching", () => {
  const arts = Array.from({ length: 5 }, () => fakeArt());
  const refs = arts.map((a, i) => ({ item: i, fp: normalizeFp(fingerprint(a.data, a.w, a.h)) }));

  it.each([
    ["right", 1],
    ["left", 3],
  ] as const)("finds the right art with the frame turned %s", (orientation, turn) => {
    for (let k = 0; k < arts.length; k++) {
      const f = cameraFrame(arts[k], turn);
      // Either quarter-turn direction is covered, so both orientation labels work
      const thumbs = sampleThumbs(f.buf, f.fw, f.fh, f.bpr, orientation, false, guide);
      const pick = pickPrint(cameraFingerprints(thumbs), refs);
      expect(pick.best).toBe(k);
      expect(pick.confident).toBe(true);
    }
  });

  it("finds a card held upside down", () => {
    const f = cameraFrame(arts[2], 1, true);
    const pick = pickPrint(cameraFingerprints(sampleThumbs(f.buf, f.fw, f.fh, f.bpr, "right", false, guide)), refs);
    expect(pick.best).toBe(2);
  });

  it("groups reprints with the same art and is not sure between them", () => {
    const withReprint = [...refs, { item: 9, fp: refs[1].fp }];
    const f = cameraFrame(arts[1], 1);
    const pick = pickPrint(cameraFingerprints(sampleThumbs(f.buf, f.fw, f.fh, f.bpr, "right", false, guide)), withReprint);
    expect(pick.sameArt.sort()).toEqual([1, 9]);
    expect(pick.confident).toBe(true); // clearly this art; which set is a separate question
  });

  it("only applies to Riftbound runes", () => {
    expect(needsPrint("riftbound", "Fury Rune")).toBe(true);
    expect(needsPrint("riftbound", "Runeblade of Ages")).toBe(false);
    expect(needsPrint("mtg", "Rune of Speed")).toBe(false);
  });
});

describe("low light", () => {
  const { frameLuma, lowLightNext } = require("../print");
  const frame = (v: number) => new Uint8Array(64 * 48 * 4).fill(v);

  it("measures frame brightness", () => {
    expect(frameLuma(frame(30), 64, 48, 64 * 4)).toBeCloseTo(30, 5);
    expect(frameLuma(frame(200), 64, 48, 64 * 4)).toBeCloseTo(200, 5);
  });

  it("turns on when dark and off only once clearly brighter", () => {
    expect(lowLightNext(false, [30, 35, 40])).toBe(true);
    expect(lowLightNext(true, [55, 58, 60])).toBe(true); // between thresholds: stays on
    expect(lowLightNext(true, [80, 90, 85])).toBe(false);
    expect(lowLightNext(false, [55, 58, 60])).toBe(false);
    expect(lowLightNext(false, [10])).toBe(false); // too few readings
  });
});
