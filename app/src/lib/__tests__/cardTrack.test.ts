import { boxRect, CARD_RATIO, CardTracker, findCard, sampleArea, toView, type CardBox } from "../cardTrack";
import type { GuideRect } from "../print";

const guide: GuideRect = { x: 105, y: 240, width: 190, height: 265, viewW: 411, viewH: 827 };
const FW = 1920, FH = 1080; // a phone's landscape buffer, shown upright on a portrait screen

let seed = 5;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** A camera buffer showing a table and, if given, a card: a plain border round art, a text box and lines of text. */
function frame(card: { cx: number; cy: number; width: number; angle: number } | null, table: number, border: number, flip = false) {
  const W = FH, H = FW;
  const scale = Math.max(guide.viewW / W, guide.viewH / H);
  const ox = (guide.viewW - W * scale) / 2, oy = (guide.viewH - H * scale) / 2;
  const buf = new Uint8Array(FW * FH * 4);
  for (let py = 0; py < H; py += 1) {
    for (let px = 0; px < W; px += 1) {
      let v = table;
      if (card) {
        const dx = px * scale + ox - card.cx, dy = py * scale + oy - card.cy;
        const cos = Math.cos(card.angle), sin = Math.sin(card.angle);
        const a = (dx * cos + dy * sin) / card.width + 0.5;
        const b = (-dx * sin + dy * cos) / (card.width * CARD_RATIO) + 0.5;
        if (a >= 0 && a < 1 && b >= 0 && b < 1) {
          const inner = a > 0.06 && a < 0.94 && b > 0.04 && b < 0.93;
          v = !inner ? border : b < 0.55 ? 90 + ((Math.floor(a * 6) * 37 + Math.floor(b * 9) * 53) % 120) : Math.floor(b * 60) % 2 ? 190 : 150;
        }
      }
      v = Math.max(0, Math.min(255, v + (rnd() - 0.5) * 6));
      // Upright to buffer: a quarter turn, either way
      const [bx, by] = flip ? [H - 1 - py, px] : [py, W - 1 - px];
      const i = (by * FW + bx) * 4;
      buf[i] = buf[i + 1] = buf[i + 2] = v;
      buf[i + 3] = 255;
    }
  }
  return buf;
}
const look = (buf: Uint8Array, orientation: "up" | "left" | "right" = "left") => {
  const f = findCard(sampleArea(buf, FW, FH, FW * 4, orientation, false, guide));
  return f && toView(f, guide);
};
const near = (found: CardBox | null, card: { cx: number; cy: number; width: number; angle: number }) => {
  expect(found).not.toBeNull();
  expect(Math.abs(found!.cx - card.cx)).toBeLessThan(10);
  expect(Math.abs(found!.cy - card.cy)).toBeLessThan(12);
  expect(Math.abs(found!.width / card.width - 1)).toBeLessThan(0.1);
  expect(Math.abs(found!.angle - card.angle)).toBeLessThan(0.07);
};

describe("card outline", () => {
  const card = { cx: 185, cy: 390, width: 160, angle: 0 };

  it("finds a card that is off-centre and smaller than the guide", () => near(look(frame(card, 60, 235)), card));
  it("finds a black-bordered card on a dark table", () => near(look(frame(card, 48, 16)), card));
  it("finds a tilted card", () => {
    const tilted = { ...card, angle: 0.15 };
    near(look(frame(tilted, 60, 235)), tilted);
  });
  it("still works when a sideways frame says it is upright (phone held flat over a table)", () => near(look(frame(card, 60, 235), "up"), card));
  it("handles a buffer turned the other way", () => near(look(frame(card, 60, 235, true), "right"), card));
  it("finds nothing on an empty table", () => expect(look(frame(null, 60, 0))).toBeNull());

  it("gives the card's rectangle in the guide's form", () => {
    const r = boxRect({ ...card, score: 1 }, guide);
    expect([r.x, r.width, r.viewW]).toEqual([105, 160, 411]);
    expect(r.y + r.height / 2).toBeCloseTo(390);
  });
});

describe("following a card", () => {
  const at = (cx: number): CardBox => ({ cx, cy: 300, width: 160, angle: 0, score: 0.8 });

  it("shows after two sightings, stays through a missed frame, then goes", () => {
    const t = new CardTracker();
    expect(t.push(at(200), 1000)).toBeNull();
    const box = t.push(at(200), 1100);
    expect(box?.cx).toBe(200);
    expect(t.push(null, 1200)).toBe(box);
    expect(t.push(null, 1700)).toBeNull();
    expect(t.push(at(200), 1800)).toBeNull();
  });

  it("ignores jitter, eases small moves and jumps to a new card", () => {
    const t = new CardTracker();
    t.push(at(200), 1000);
    const box = t.push(at(200), 1100);
    expect(t.push(at(201), 1200)).toBe(box);
    expect(t.push(at(210), 1300)?.cx).toBe(205);
    expect(t.push(at(280), 1400)?.cx).toBe(280);
  });
});
