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
