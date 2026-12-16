import { splitPockets } from "../binder";
import type { RawLine } from "../ocrLayout";

const line = (text: string, x: number, y: number, w = 120, h = 16): RawLine => ({ text, x, y, width: w, height: h });

test("splits a 3 x 3 page into pockets in reading order", () => {
  const lines: RawLine[] = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) {
      const x = 40 + c * 640, y = 60 + r * 900;
      lines.push(line(`Name ${r}${c}`, x + 20, y + 30), line("rules text", x + 30, y + 500), line(`00${r * 3 + c}/100`, x + 10, y + 820, 60));
    }
  const cells = splitPockets(lines, { cols: 3, rows: 3 });
  expect(cells.map((c) => c.length)).toEqual([3, 3, 3, 3, 3, 3, 3, 3, 3]);
  expect(cells[5].map((l) => l.text)).toContain("Name 12");
});

test("handles a sideways photo and empty pockets", () => {
  const lines: RawLine[] = [];
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 2; c++) {
      if (r === 1 && c === 1) continue; // empty pocket
      // Rotated: page rows run along x, columns along y; text boxes are tall
      lines.push(line(`Card ${r}${c}`, 100 + r * 900, 100 + c * 700, 16, 140), line("more", 300 + r * 900, 150 + c * 700, 16, 100));
    }
  const cells = splitPockets(lines, { cols: 2, rows: 2 });
  expect(cells.filter((c) => c.length).length).toBe(3);
  expect(cells[1].map((l) => l.text)).toContain("Card 01");
});

import { splitPage, uprightLines } from "../binder";

// A 12-pocket page (3 across, 4 down) photographed with the pixels turned a quarter turn:
// the file is 4000 x 3000 and the text runs down the image (+y).
function turnedPage() {
  const lines: RawLine[] = [];
  const put = (text: string, u: number, v: number, w = 300, h = 40) => {
    // upright (u, v) -> image (4000 - v, u)
    lines.push({
      text, x: 4000 - (v + h), y: u, width: h, height: w,
      corners: [{ x: 4000 - v, y: u }, { x: 4000 - v, y: u + w }, { x: 4000 - v - h, y: u + w }, { x: 4000 - v - h, y: u }],
    });
  };
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 3; c++) {
      const u = 700 + c * 533, v = 600 + r * 750;
      put(`Name ${r}${c}`, u + 40, v + 30);
      put(`0${r}${c}/100`, u + 40, v + 690, 120, 30);
    }
  put("next page text", 100, 300); // outside the guide
  return lines;
}
const guide = { x: 40, y: 120, width: 320, height: 600, viewW: 400, viewH: 800 };

test("turns a quarter-turned photo upright", () => {
  const up = uprightLines(turnedPage(), 4000, 3000)!;
  expect(up.width).toBe(3000);
  expect(up.height).toBe(4000);
  const name = up.lines.find((l) => l.text === "Name 00")!;
  expect(name.x).toBeCloseTo(740);
  expect(name.y).toBeCloseTo(630);
  expect(name.width).toBeGreaterThan(name.height);
});

test("puts each line of a 12-pocket page in its pocket using the on-screen guide", () => {
  const cells = splitPage(turnedPage(), { cols: 3, rows: 4 }, 4000, 3000, guide);
  expect(cells).toHaveLength(12);
  expect(cells.every((c) => c.length === 2)).toBe(true);
  expect(cells[5].map((l) => l.text)).toEqual(["Name 12", "012/100"]);
  expect(cells.flat().some((l) => l.text === "next page text")).toBe(false);
});

test("trusts where the text is when the photo size is reported already turned", () => {
  const cells = splitPage(turnedPage(), { cols: 3, rows: 4 }, 3000, 4000, guide);
  expect(cells[11].map((l) => l.text)).toEqual(["Name 32", "032/100"]);
});
